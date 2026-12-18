import { readFileSync } from "node:fs";
import { ApplicationFailure } from "@temporalio/activity";
import { z } from "zod";
import {
  checkSupport,
  jsonIn,
  plain,
  quoteOnPage,
  readClaims,
} from "../../../kit/clerks/quotes.ts";
import type { Fetched } from "../../../kit/files/files.ts";
import type { ModelClient, ModelSize } from "../../../kit/model/model.ts";
import { parseJson, type StepArgs, stepsOn } from "../../../kit/steps/step.ts";
import { pdfPages } from "../../../kit/web/pdf.ts";
import { analysisActivities } from "./analysis.ts";
import {
  type Brief,
  type Draft,
  evidenceFor,
  gapsOf,
  partOf,
  type Routed,
  summarized,
} from "./brief.ts";
import { checklist, inRound, rounds, topicOf } from "./checklist.ts";
import { branchFor } from "./decision.ts";
import type { FileStatus, Ledger } from "./ledger.ts";
import { Policy, type Situation } from "./policy.ts";
import * as prompts from "./prompts.ts";
import {
  BRIEFING,
  type DocumentRef,
  type Purpose,
  READING,
  type Section,
  sectionId,
  sections,
} from "./types.ts";

/** The site, when the page really names it; otherwise none. */
const named = (site: string, page: string) =>
  site && plain(page).includes(plain(site)) ? site : "";

/** A page with fewer characters than this has no text to speak of: a scan or a drawing. */
const LEAST_TEXT = 200;
const MOST_CLAIMS = 10;

/** Plain PDF schedule rows can be shorter than the Reader's preferred
 * quotation. Keep each recognizable row verbatim for the same Checker.
 * Leave qualifications, date ranges and clock times to the Reader. */
function scheduleRows(page: string) {
  const months =
    "january february march april may june july august september october november december".split(
      " ",
    );
  const label =
    /^(?:(?:anticipated |estimated )?(?:contract|services?|work|project|performance) (?:start|commencement|end|completion)(?: date)?|(?:bids?|proposals?|applications?|responses?|questions?) (?:due|deadline)|(?:finalist|vendor|bidder) interviews?|(?:rfp|rfq|ifb) (?:issued|released))$/i;
  const rows = [];
  for (const line of page.split("\n")) {
    const quote = line.trim();
    const hit = quote
      .replace(/\s+/g, " ")
      .match(/^([a-z ]{3,65}?)[ :–-]+([a-z]+)(?: +(\d{1,2}))?,? +(20\d\d)\.?$/i);
    if (!hit || !label.test(hit[1]) || !quoteOnPage(quote, page)) continue;
    const [, event, name, day, year] = hit;
    const month = months.indexOf(name.toLowerCase()) + 1;
    if (!month) continue;
    let when = `${year}-${String(month).padStart(2, "0")}`;
    if (day) {
      const date = new Date(Date.UTC(Number(year), month - 1, Number(day)));
      if (date.getUTCMonth() !== month - 1) continue;
      when = date.toISOString().slice(0, 10);
    }
    rows.push({ text: quote, quote, event, when, site: "" });
    if (rows.length >= MOST_CLAIMS) break;
  }
  return rows;
}

/** How this desk reads and writes: the reading, the checklist's rounds and the briefing. */
const MADE = `r${READING}.s${rounds.length}.b${BRIEFING}`;

const screenReply = z.object({ topics: z.array(z.string()).default([]) });
const situateReply = z.object({
  moved: z.boolean(),
  work: z.enum(prompts.WORK),
  from: z.enum(prompts.PARTY),
  to: z.enum(prompts.PARTY),
  trade: z.string(),
  tradeNamed: z.boolean(),
  unsettled: z.string().nullish(),
});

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
    ...analysisActivities(ledger, model, now),
    /** Fetches one document and records the version found. Nothing is read by a model here. */
    async collect(
      args: StepArgs & { solicitationId: string; document: DocumentRef },
    ): Promise<{ fileId: string; fresh: boolean; status: FileStatus }> {
      const { document, solicitationId } = args;
      return step({ ...args, kind: "collect", label: `Fetching: ${document.title}` }, async () => {
        ledger.addSolicitation(solicitationId, now());
        const fetched = await fetch(document.url);
        const supplied = document.supplied === true;
        const base = { solicitationId, ...document, supplied, fetchedMs: now() };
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
    async screen(
      args: StepArgs & { pageId: string; round: number },
    ): Promise<{ topics: string[] }> {
      const page = pageOf(args.pageId);
      const file = fileOf(page.fileId);
      const label = `Sorting: ${file.title}, page ${page.number}`;
      return step({ ...args, kind: "screen", label }, async (client) => {
        const { trades } = ledger.profile();
        const asked = inRound(args.round);
        const prompt = prompts.screenPrompt(page.text, asked, trades);
        const reply = parseJson(await ask(client, "screen", "small", prompt), screenReply);
        const topics = asked
          .map((topic) => topic.id)
          .filter(
            (id) =>
              reply.topics.includes(id) || (id === "dates" && scheduleRows(page.text).length > 0),
          );
        // Another round's topics stay as they were sorted.
        const others = (ledger.page(page.id)?.topics ?? []).filter(
          (id) => !asked.some((topic) => topic.id === id),
        );
        ledger.setTopics(page.id, [...others, ...topics]);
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
        const { claims: read } = await readClaims(
          client,
          {
            system: prompts.system,
            size: "small",
            prompt: prompts.readPrompt(page.text, topic, trades),
          },
          page.text,
          MOST_CLAIMS,
          (claim, item) => ({ ...claim, site: item.site, event: item.event, when: item.when }),
        );
        const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
        const found = read
          .filter((claim) => claim.onPage)
          .map((claim) => ({
            text: claim.text,
            quote: claim.quote,
            site: named(text(claim.site), page.text),
            event: text(claim.event),
            when: text(claim.when),
          }));
        if (topic.id === "dates") {
          for (const row of scheduleRows(page.text)) {
            if (!found.some((c) => c.when === row.when && quoteOnPage(row.quote, c.quote)))
              found.push(row);
          }
        }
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
        const supported =
          quoteOnPage(claim.quote, page.text) &&
          (await checkSupport(client, {
            system: prompts.system,
            size: "small",
            prompt: prompts.supportPrompt(claim.text, claim.quote),
          }));
        ledger.setClaimStatus(claim.id, supported ? "supported" : "unsupported");
        return { supported };
      });
    },

    /** The topics on which more than one of the solicitation's documents says something. */
    async comparable(args: { solicitationId: string }): Promise<{ topics: string[] }> {
      // Whether the packet is whole is not something one document changes in another.
      const topics = checklist
        .map((topic) => topic.id)
        .filter((id) => id !== "completeness")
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
            const [first, second] = found.older < found.newer ? [older, newer] : [newer, older];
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

    /** Each job saves one section locally. Only completion passes through Temporal. */
    async brief(
      args: StepArgs & { solicitationId: string; asOf: string; section: Section },
    ): Promise<void> {
      const { runId, section, solicitationId } = args;
      await step(
        { ...args, kind: "brief", label: `Writing bid brief: ${section}` },
        async (client) => {
          const profile = ledger.profile();
          const files = ledger.current(solicitationId);
          const { evidence, notes } = evidenceFor(
            section,
            ledger.standing(solicitationId),
            ledger.changes(solicitationId),
            files,
          );
          const draft: Partial<Draft> = {};
          if (section === "open" || section === "recommendation") {
            const prior: readonly Section[] = section === "open" ? sections : [...sections, "open"];
            for (const key of prior) {
              const saved = ledger.step(sectionId(runId, key))?.result as
                | { part: Partial<Draft> }
                | undefined;
              if (!saved?.part?.[key]) throw missing(`section ${key} for ${runId}`);
              Object.assign(draft, saved.part);
              evidence.push(...summarized(saved.part));
            }
          }
          const unreadable = new Map(files.map((file) => [file.id, ledger.unreadable(file.id)]));
          const prompt = prompts.briefPrompt(section, {
            business: profile.business,
            checked: files
              .filter((file) => file.status !== "unavailable")
              .map((file) => `- ${file.title}`)
              .join("\n"),
            asOf: args.asOf,
            priority: profile.priority,
            questions:
              section === "recommendation"
                ? draft.open?.map((q, i) => `${i + 1}. ${q.question}`).join("\n")
                : undefined,
            trades: profile.trades,
            role: profile.role,
            claims: evidence.map((one, i) => `  ${i + 1}. ${one.text}`).join("\n"),
            changes: notes,
            gaps: gapsOf(files, unreadable, 0)
              .gaps.map((gap) => `- ${gap.file}: ${gap.problem}`)
              .join("\n"),
          });
          const purpose = section === "recommendation" ? "brief" : "section";
          const reply = evidence.length
            ? parseJson(
                await ask(client, purpose, "large", prompt),
                z.record(z.string(), z.unknown()),
              )
            : {};
          const part = partOf(section, reply, evidence);
          if (section === "open" && draft.open?.length) {
            const known = new Set(draft.open.map((q) => q.question));
            part.open = [...draft.open, ...(part.open ?? []).filter((q) => !known.has(q.question))];
          }
          if (section !== "recommendation") return { part };
          const drafted = { ...draft, ...part } as Draft;
          const { coverage, gaps } = gapsOf(files, unreadable, drafted.missing.length);
          const brief: Brief = {
            ...drafted,
            coverage,
            made: `${MADE}.${ledger.reading()}`,
            priority: profile.priority,
            tree: branchFor(reply.tree, drafted),
            fileIds: files.map((file) => file.id),
            gaps,
            supplied: files.filter((file) => file.supplied).map((file) => file.title),
            routing: [],
          };
          ledger.saveBrief(args.runId, args.solicitationId, JSON.stringify(brief), now());
          return { part };
        },
      );
    },

    /** Nothing changed since the last check: the last brief stands for this one too. */
    async standBy(args: { runId: string; solicitationId: string }): Promise<{ stood: boolean }> {
      const last = ledger.lastBrief(args.solicitationId);
      if (last === undefined) return { stood: false };
      const prior = JSON.parse(last) as Partial<Brief>;
      const current = ledger.current(args.solicitationId).map((file) => file.id);
      if (
        prior.priority !== ledger.profile().priority ||
        prior.made !== `${MADE}.${ledger.reading()}` ||
        JSON.stringify(prior.fileIds) !== JSON.stringify(current)
      )
        return { stood: false };
      ledger.saveBrief(args.runId, args.solicitationId, last, now());
      return { stood: true };
    },

    /** The changes that may move who is responsible for work: the ones a rule could bear on. */
    async movable(args: { solicitationId: string }): Promise<{ changeIds: string[] }> {
      const changes = ledger
        .changes(args.solicitationId)
        .filter((one) => one.kind === "changed" && ["scope", "responsibility"].includes(one.topic));
      return { changeIds: changes.map((one) => one.id) };
    },

    /**
     * The Situator: puts one change into the fixed words a rule is written in. It says
     * what the change is; it does not decide what to do about it.
     */
    async situate(
      args: StepArgs & { solicitationId: string; changeId: string },
    ): Promise<{ moved: boolean }> {
      const change = ledger.changes(args.solicitationId).find((one) => one.id === args.changeId);
      if (!change) throw missing(`change ${args.changeId}`);
      const label = `Placing a change: ${change.note}`;
      return step({ ...args, kind: "situate", label }, async (client) => {
        const profile = ledger.profile();
        const prompt = prompts.situatePrompt({
          before: ledger.claim(change.older)?.text ?? "",
          after: ledger.claim(change.newer)?.text ?? "",
          note: change.note,
          trades: profile.trades,
        });
        const reply = situateReply.safeParse(jsonIn(await ask(client, "situate", "small", prompt)));
        const found = reply.success ? reply.data : undefined;
        if (!found?.moved || found.from === found.to) return { moved: false };
        const situation: Situation = {
          company: profile.id,
          role: profile.role,
          trade: profile.trades.includes(found.trade) ? found.trade : "",
          type: "responsibility moved",
          facts: {
            work: found.work,
            from: found.from,
            to: found.to,
            "trade named": found.tradeNamed ? "yes" : "no",
          },
          missing: [],
          open: found.unsettled ? [found.unsettled] : [],
        };
        ledger.put("situation", change.id, situation);
        return { moved: true };
      });
    },

    /**
     * Applies the company's rules to the changes placed. Plain code: a rule in force routes
     * the job once and cites itself; otherwise the estimator is asked. Run on every check,
     * since the rules may have changed even when the documents have not.
     */
    async route(args: { runId: string; solicitationId: string }): Promise<{ routed: number }> {
      const saved = ledger.brief(args.runId);
      if (saved === undefined) return { routed: 0 };
      const policy = new Policy(ledger, now);
      const seen = new Set<string>();
      const routing: Routed[] = [];
      for (const change of ledger.changes(args.solicitationId)) {
        const situation = ledger.get<Situation>("situation", change.id);
        if (!situation) continue;
        const { work, from, to } = situation.facts;
        // Several passages can record one move; the job is routed for it once.
        const key = JSON.stringify(situation.facts);
        if (seen.has(key)) continue;
        seen.add(key);
        policy.factsChanged(args.solicitationId, situation);
        routing.push({ work, from, to, routing: policy.arrive(args.solicitationId, situation) });
      }
      const brief = { ...(JSON.parse(saved) as Brief), routing };
      ledger.saveBrief(args.runId, args.solicitationId, JSON.stringify(brief), now());
      return { routed: routing.filter((one) => one.routing.kind === "routed").length };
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
