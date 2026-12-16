import { readFileSync } from "node:fs";
import { ApplicationFailure } from "@temporalio/activity";
import { z } from "zod";
import { claimsIn, jsonIn, plain, quoteOnPage } from "../../../kit/clerks/quotes.ts";
import type { Fetched } from "../../../kit/files/files.ts";
import type { ModelClient, ModelSize } from "../../../kit/model/model.ts";
import { parseJson, type StepArgs, stepsOn } from "../../../kit/steps/step.ts";
import { pdfPages } from "../../../kit/web/pdf.ts";
import { type Brief, briefReply, gapsOf, sourced } from "./brief.ts";
import { checklist, topicOf } from "./checklist.ts";
import type { FileStatus, Ledger } from "./ledger.ts";
import * as prompts from "./prompts.ts";
import type { DocumentRef, Purpose } from "./types.ts";

/** The site, when the page really names it; otherwise none. */
const named = (site: string, page: string) =>
  site && plain(page).includes(plain(site)) ? site : "";

/** A page with fewer characters than this has no text to speak of: a scan or a drawing. */
const LEAST_TEXT = 200;
const MOST_CLAIMS = 10;

const screenReply = z.object({ topics: z.array(z.string()).default([]) });
const compareReply = z.object({
  changes: z
    .array(
      z.object({
        older: z.number(),
        newer: z.number(),
        kind: z.enum(["changed", "conflict"]).default("conflict"),
        note: z.string().default(""),
      }),
    )
    .default([]),
});

export interface DeskDeps {
  ledger: Ledger;
  model: ModelClient;
  /** Fetches a document as anyone signed out could, and keeps it. */
  fetch(url: string): Promise<Fetched>;
  now?: () => number;
}

/**
 * Bid Desk's jobs. Each is one small job, saved under its step ID. A job on a page or a
 * claim is named by the file's contents, so a document seen again unchanged costs nothing.
 */
export function createActivities({ ledger, model, fetch, now = Date.now }: DeskDeps) {
  const step = stepsOn({ store: ledger, model, now });
  const missing = (what: string) => ApplicationFailure.nonRetryable(`No ${what}`, "no-record");
  const ask = async (client: ModelClient, purpose: Purpose, size: ModelSize, prompt: string) =>
    (await client.complete({ purpose, system: prompts.system, prompt, search: false, size })).text;
  const pageOf = (pageId: string) => {
    const page = ledger.page(pageId);
    if (!page) throw missing(`page ${pageId}`);
    return page;
  };
  const fileOf = (fileId: string) => {
    const file = ledger.file(fileId);
    if (!file) throw missing(`file ${fileId}`);
    return file;
  };

  return {
    /** Fetches one document and records the version found. Nothing is read by a model here. */
    async collect(
      args: StepArgs & { solicitationId: string; document: DocumentRef },
    ): Promise<{ fileId: string; fresh: boolean; status: FileStatus }> {
      const { document, solicitationId } = args;
      return step({ ...args, kind: "collect", label: `Fetching: ${document.title}` }, async () => {
        ledger.addSolicitation(solicitationId, now());
        const fetched = await fetch(document.url);
        const base = { solicitationId, ...document, fetchedMs: now() };
        if (!fetched.ok) {
          const { file, fresh } = ledger.addFile({
            ...base,
            sha256: "",
            status: "unavailable",
            problem: fetched.reason,
            pages: [],
          });
          return { fileId: file.id, fresh, status: file.status };
        }
        const pages = (await pdfPages(new Uint8Array(readFileSync(fetched.path)))).map((page) => ({
          ...page,
          readable: page.text.trim().length >= LEAST_TEXT,
        }));
        const readable = pages.filter((page) => page.readable).length;
        const status: FileStatus =
          readable === 0 ? "unreadable" : readable < pages.length ? "partial" : "read";
        const problem = pages.length === 0 ? "not a PDF that could be opened" : "";
        const { file, fresh } = ledger.addFile({
          ...base,
          sha256: fetched.sha256,
          status,
          problem,
          pages,
        });
        return { fileId: file.id, fresh, status: file.status };
      });
    },

    /**
     * Says which versions make up the solicitation now. True when that differs from the
     * last check, so there is something to compare and a brief to write.
     */
    async settle(args: { runId: string; solicitationId: string; fileIds: string[] }): Promise<{
      changed: boolean;
    }> {
      const before = ledger.current(args.solicitationId).map((file) => file.id);
      ledger.setCurrent(args.solicitationId, args.fileIds);
      const after = ledger.current(args.solicitationId).map((file) => file.id);
      return { changed: before.join("|") !== after.join("|") };
    },

    /** The pages of a file that have text to read. */
    async readablePages(args: { fileId: string }): Promise<{ pageIds: string[] }> {
      return {
        pageIds: ledger
          .pages(args.fileId)
          .filter((page) => page.readable)
          .map((page) => page.id),
      };
    },

    /** The Sorter: which of the checklist's topics one page bears on. */
    async screen(args: StepArgs & { pageId: string }): Promise<{ topics: string[] }> {
      const page = pageOf(args.pageId);
      const file = fileOf(page.fileId);
      const label = `Sorting: ${file.title}, page ${page.number}`;
      return step({ ...args, kind: "screen", label }, async (client) => {
        const { trades } = ledger.profile();
        const prompt = prompts.screenPrompt(page.text, checklist, trades);
        const reply = parseJson(await ask(client, "screen", "small", prompt), screenReply);
        const topics = checklist.map((topic) => topic.id).filter((id) => reply.topics.includes(id));
        ledger.setTopics(page.id, topics);
        return { topics };
      });
    },

    /** The Reader: what one page says on one topic, each claim with its exact passage. */
    async read(
      args: StepArgs & { pageId: string; topic: string },
    ): Promise<{ claimIds: string[] }> {
      const page = pageOf(args.pageId);
      const file = fileOf(page.fileId);
      const topic = topicOf(args.topic);
      if (!topic) throw missing(`topic ${args.topic}`);
      const label = `Reading for ${topic.id}: ${file.title}, page ${page.number}`;
      return step({ ...args, kind: "read", label }, async (client) => {
        const { trades } = ledger.profile();
        const reply = await ask(
          client,
          "read",
          "small",
          prompts.readPrompt(page.text, topic, trades),
        );
        // A quote that is not on the page is dropped here, whatever the model says of it.
        const kept = claimsIn(reply, page.text, MOST_CLAIMS).filter((claim) => claim.onPage);
        const more = (
          (jsonIn(reply) as { claims?: Record<string, unknown>[] } | undefined)?.claims ?? []
        ).filter((claim) => typeof claim?.quote === "string");
        const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
        const found = kept.map((claim) => {
          const whole = more.find((one) => one.quote === claim.quote && one.text === claim.text);
          return {
            text: claim.text,
            quote: claim.quote,
            // A site is taken only as the page writes it; one the page does not name is dropped.
            site: named(text(whole?.site), page.text),
            event: text(whole?.event),
            when: text(whole?.when),
          };
        });
        const claims = ledger.addClaims(page, file.solicitationId, topic.id, found);
        return { claimIds: claims.map((claim) => claim.id) };
      });
    },

    /** The Checker: does the passage say what the claim says. */
    async check(args: StepArgs & { claimId: string }): Promise<{ supported: boolean }> {
      const claim = ledger.claim(args.claimId);
      if (!claim) throw missing(`claim ${args.claimId}`);
      return step({ ...args, kind: "check", label: `Checking: ${claim.text}` }, async (client) => {
        const page = pageOf(claim.pageId);
        const reply = await ask(
          client,
          "support",
          "small",
          prompts.supportPrompt(claim.text, claim.quote),
        );
        const supported =
          quoteOnPage(claim.quote, page.text) &&
          (jsonIn(reply) as { supported?: unknown } | undefined)?.supported === true;
        ledger.setClaimStatus(claim.id, supported ? "supported" : "unsupported");
        return { supported };
      });
    },

    /** The topics on which more than one of the solicitation's documents says something. */
    async comparable(args: { solicitationId: string }): Promise<{ topics: string[] }> {
      const topics = checklist
        .map((topic) => topic.id)
        .filter(
          (id) => new Set(ledger.standing(args.solicitationId, id).map((c) => c.fileId)).size > 1,
        );
      return { topics };
    },

    /** The Comparer: where a later document changes or contradicts an earlier one, on one topic. */
    async compare(
      args: StepArgs & { solicitationId: string; topic: string },
    ): Promise<{ changes: number }> {
      const topic = topicOf(args.topic);
      if (!topic) throw missing(`topic ${args.topic}`);
      return step(
        { ...args, kind: "compare", label: `Comparing documents on: ${topic.id}` },
        async (client) => {
          const claims = ledger.standing(args.solicitationId, topic.id);
          const files = ledger.current(args.solicitationId);
          const groups = files
            .map((file) => {
              const lines = claims
                .map((claim, index) => ({ claim, number: index + 1 }))
                .filter(({ claim }) => claim.fileId === file.id)
                .map(
                  ({ claim, number }) =>
                    `  ${number}. ${claim.text}${claim.site ? ` [site: ${claim.site}]` : ""}${claim.when ? ` [when: ${claim.when}]` : ""}`,
                );
              return lines.length ? `${file.title}:\n${lines.join("\n")}` : "";
            })
            .filter(Boolean)
            .join("\n");
          const precedence = ledger
            .standing(args.solicitationId, "precedence")
            .map((claim) => `- ${claim.text}`)
            .join("\n");
          const prompt = prompts.comparePrompt(topic, groups, precedence);
          const reply = parseJson(await ask(client, "compare", "large", prompt), compareReply);
          let changes = 0;
          for (const found of reply.changes) {
            const older = claims[found.older - 1];
            const newer = claims[found.newer - 1];
            // A change is between two documents; a model naming one document twice is ignored.
            if (!older || !newer || older.fileId === newer.fileId) continue;
            const [first, second] =
              fileOf(older.fileId).n <= fileOf(newer.fileId).n ? [older, newer] : [newer, older];
            ledger.addChange({
              solicitationId: args.solicitationId,
              topic: topic.id,
              older: first.id,
              newer: second.id,
              kind: found.kind,
              note: found.note,
            });
            changes += 1;
          }
          return { changes };
        },
      );
    },

    /** The Briefer: the brief an estimator reads, every item held to the claims it names. */
    async brief(
      args: StepArgs & { solicitationId: string; asOf: string },
    ): Promise<{ items: number }> {
      return step({ ...args, kind: "brief", label: "Writing the bid brief" }, async (client) => {
        const profile = ledger.profile();
        const claims = ledger.standing(args.solicitationId);
        const numberOf = new Map(claims.map((claim, index) => [claim.id, index + 1]));
        const files = ledger.current(args.solicitationId);
        const titles = new Map(files.map((file) => [file.id, file.title]));
        const listed = checklist
          .map((topic) => {
            const lines = claims
              .filter((claim) => claim.topic === topic.id)
              .map(
                (claim) =>
                  `  ${numberOf.get(claim.id)}. ${claim.text}${claim.site ? ` [site: ${claim.site}]` : ""}${claim.when ? ` [when: ${claim.when}]` : ""} (${titles.get(claim.fileId)})`,
              );
            return lines.length ? `${topic.id}:\n${lines.join("\n")}` : "";
          })
          .filter(Boolean)
          .join("\n");
        const changes = ledger
          .changes(args.solicitationId)
          .map(
            (change) =>
              `- ${change.kind === "conflict" ? "Unresolved conflict" : "Changed"} (claims ${numberOf.get(change.older)} and ${numberOf.get(change.newer)}): ${change.note}`,
          )
          .join("\n");
        const unreadable = new Map(
          files.map((file) => [
            file.id,
            ledger
              .pages(file.id)
              .filter((page) => !page.readable)
              .map((page) => page.number),
          ]),
        );
        const { coverage, gaps } = gapsOf(files, unreadable);
        const prompt = prompts.briefPrompt({
          asOf: args.asOf,
          trades: profile.trades,
          role: profile.role,
          claims: listed,
          changes,
          gaps: gaps.map((gap) => `- ${gap.file}: ${gap.problem}`).join("\n"),
        });
        const reply = parseJson(await ask(client, "brief", "large", prompt), briefReply);
        const brief: Brief = {
          ...sourced(reply, (number) => claims[number - 1]?.id),
          coverage,
          gaps,
        };
        ledger.saveBrief(args.runId, args.solicitationId, JSON.stringify(brief), now());
        return {
          items:
            brief.sites.length +
            brief.scope.length +
            brief.events.length +
            brief.requirements.length,
        };
      });
    },

    /** Nothing changed since the last check: the last brief stands for this one too. */
    async standBy(args: { runId: string; solicitationId: string }): Promise<{ stood: boolean }> {
      const last = ledger.lastBrief(args.solicitationId);
      if (last === undefined) return { stood: false };
      ledger.saveBrief(args.runId, args.solicitationId, last, now());
      return { stood: true };
    },

    /** Noted in the step log: the run is waiting out the account's usage limit. */
    async rest(args: StepArgs & { minutes: number }): Promise<void> {
      await step(
        {
          ...args,
          kind: "rest",
          label: `ChatGPT's usage limit reached. Resting about ${args.minutes} minutes.`,
        },
        async () => ({}),
      );
    },

    async finish(args: { runId: string; failure?: string }): Promise<void> {
      ledger.setRunStatus(
        args.runId,
        args.failure ? "failed" : "done",
        now(),
        args.failure ?? null,
      );
    },
  };
}

export type Activities = ReturnType<typeof createActivities>;
