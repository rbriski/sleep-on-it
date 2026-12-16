import { ApplicationFailure, Context } from "@temporalio/activity";
import { z } from "zod";
import type { ModelClient, Page, Purpose } from "../../../kit/model/model.ts";
import { ModelError, retryAt } from "../../../kit/model/model.ts";
import type { PageReader } from "../../../kit/web/browser.ts";
import { namesPdf } from "../../../kit/web/pdf.ts";
import type { ReportKind, StepKind, Store, WrittenPassage } from "../store/store.ts";
import { checkClaim, findPages, readPage } from "./clerks.ts";
import { passages as cut, without } from "./passages.ts";
import { type Clerk, policy } from "./policy.ts";
import * as prompts from "./prompts.ts";
import { type Findings, findingsOf, layOut } from "./report.ts";
import type { Branch, ParkedRef, StepCost } from "./types.ts";

const planReply = z.object({ topics: z.array(z.string()).min(1).max(12) });
const mattersReply = z.object({
  matters: z.array(z.string()).default([]),
  asked: z.array(z.string()).default([]),
});
const coverReply = z.object({ coverage: z.enum(["settled", "thin", "missing"]) });
const gapReply = z.object({ searches: z.array(z.string()).default([]) });
const asked = z
  .array(
    z.object({
      question: z.string(),
      options: z.array(z.string()).min(2).max(4),
      assumption: z.string(),
      why: z.string().default(""),
    }),
  )
  .default([]);
const decideReply = z.object({ parked: asked });
const clarifyReply = z.object({ questions: asked });

const siftReply = z.object({ pairs: z.array(z.array(z.number())).default([]) });
const compareReply = z.object({
  verdict: z.string(),
  note: z.string().default(""),
});
const nextReply = z.object({
  parts: z.array(z.object({ text: z.string() })).default([]),
});
const proofReply = z.object({
  verdict: z.enum(["backed", "unbacked", "no-fact"]),
  problem: z.string().default(""),
});
const amendReply = z.object({ finding: z.string().default("") });
const reportReply = z.object({
  answer: z.string(),
  findings: z
    .array(
      z.object({
        topic: z.string().optional(),
        text: z.string(),
        urls: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  assumed: z
    .array(z.object({ assumption: z.string(), otherwise: z.string().default("") }))
    .default([]),
  unconfirmed: z.array(z.string()).default([]),
});

/** How many unsupported claims the report writer is shown; a night gathers hundreds. */
const MOST_UNSUPPORTED_SHOWN = 30;
/** The most checked claims a written passage is held against. */
const MOST_POINTS = 80;
/** How many looks further are sent after one matter before it is left as not settled. */
const MOST_LOOKS = 2;
/** The name under which the findings of one writing of the report are kept for checking. */
const reportScope = (runId: string, cycle: number) => `${runId}:report:c${cycle}`;
/** How many disagreements the report writer is shown; all of them are attached. */
const MOST_DISAGREEMENTS_SHOWN = 20;
/** How many times in a row a step may fail with the very same reason. */
const SAME_FAILURES = 4;
const MOST_NEW_SEARCHES = 3;
const BEAT_MS = 5000;

/** Models wrap JSON in prose or code fences often enough to plan for it. */
function parseJson<T>(text: string, shape: z.ZodType<T>): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not reply with JSON.");
  return shape.parse(JSON.parse(text.slice(start, end + 1)));
}

/** Tells Temporal the step is still alive, so one that died with the computer asleep is noticed. */
function beating(): () => void {
  const beat = () => {
    try {
      Context.current().heartbeat();
    } catch {
      // Not running under Temporal (a test calling the step directly).
    }
  };
  const timer = setInterval(beat, BEAT_MS);
  return () => clearInterval(timer);
}

export interface ActivityDeps {
  store: Store;
  model: ModelClient;
  /** Reads pages through the app's own browser, where there is one. */
  pages?: PageReader;
  /** Fetches a PDF and gives its text, where the address holds one. */
  pdfs?: (url: string) => Promise<Page | null>;
  /** Asks ChatGPT how much of the account's allowance is used, in percent. */
  usedPercent?: () => Promise<number | undefined>;
  now?: () => number;
}

interface StepArgs {
  runId: string;
  stepId: string;
}

/**
 * The research steps. Each is one small job for one model call. Each saves its result
 * under its step ID before returning, so when Temporal runs a step again (a crash, a
 * sleep, a timeout) the saved result comes back and the model is not paid twice. The
 * step ID names the job's input, so the same job is never issued under two IDs.
 */
export function createActivities({
  store,
  model,
  pages,
  pdfs,
  usedPercent,
  now = Date.now,
}: ActivityDeps) {
  async function step<T extends object>(
    args: StepArgs & { kind: StepKind; label: string },
    work: (model: ModelClient) => Promise<T>,
  ): Promise<T & StepCost> {
    const saved = store.step(args.stepId);
    if (saved?.status === "done") return saved.result as T & StepCost;
    store.beginStep(
      { id: args.stepId, runId: args.runId, kind: args.kind, label: args.label },
      now(),
    );
    const counted: ModelClient = {
      async complete(request) {
        try {
          const reply = await model.complete(request);
          store.addStepCost(args.stepId, reply.costUsd, reply.searches);
          return reply;
        } catch (error) {
          if (error instanceof ModelError && error.failure !== "temporary") {
            // A usage limit that says when it lifts lets the run wait exactly that long,
            // or not wait at all when that is after the morning.
            // Not every refusal says when: one job's answer is kept for the others.
            let lifts: number | undefined;
            if (error.failure === "usage-limit") {
              const told = retryAt(error.message, now());
              if (told !== undefined) store.noteLimit(args.runId, told);
              const known = told ?? store.limitUntil(args.runId);
              lifts = known !== undefined && known > now() ? known : undefined;
            }
            throw ApplicationFailure.create({
              message: error.message,
              type: error.failure,
              nonRetryable: true,
              details: [lifts ?? null],
            });
          }
          throw error;
        }
      },
    };
    const stop = beating();
    let result: T;
    try {
      result = await work(counted);
    } catch (error) {
      // Kept on the step, so the owner can see why it is being tried again.
      const message = (error as Error).message;
      const repeats = store.noteStepError(args.stepId, message);
      // The same fault again and again will not clear by itself. A sleeping computer
      // does not come through here (the step times out instead), so it keeps its retries.
      if (repeats >= SAME_FAILURES && !(error instanceof ApplicationFailure)) {
        throw ApplicationFailure.nonRetryable(message, "keeps-failing");
      }
      throw error;
    } finally {
      stop();
    }
    // The cost includes any earlier attempts at this step that were paid for and failed.
    const full = { ...result, costUsd: store.step(args.stepId)?.costUsd ?? 0 };
    store.finishStep(args.stepId, full, now());
    return full;
  }

  const missing = (what: string) => ApplicationFailure.nonRetryable(`No ${what}`, "no-record");
  const question = (runId: string) => {
    const run = store.run(runId);
    if (!run) throw missing(`run ${runId}`);
    return run.question;
  };
  const part = (subId: string) => {
    const sub = store.subquestion(subId);
    if (!sub) throw missing(`part ${subId}`);
    return sub;
  };
  /** A job with no tools, for the model the policy gives this clerk. */
  const ask = async (model: ModelClient, clerk: Clerk, purpose: Purpose, prompt: string) =>
    (
      await model.complete({
        purpose,
        system: prompts.system,
        prompt,
        search: false,
        size: policy[clerk].size,
      })
    ).text;
  const supported = (runId: string, subId?: string) =>
    store
      .claims(runId)
      .filter((claim) => claim.status === "supported" && (!subId || claim.subId === subId));
  const pagesById = (runId: string) => new Map(store.pages(runId).map((page) => [page.id, page]));
  /** Each contradiction found, as a line naming what differs and the two pages. */
  const disagreements = (runId: string, subId?: string) => {
    const pages = pagesById(runId);
    const claims = new Map(store.claims(runId).map((claim) => [claim.id, claim]));
    const link = (claimId: string) => {
      const page = pages.get(claims.get(claimId)?.pageId ?? "");
      return page ? `[${page.title || page.url}](${page.url})` : "a page";
    };
    return store
      .conflicts(runId)
      .filter((conflict) => !subId || conflict.subId === subId)
      .map(
        (conflict) =>
          `${conflict.note} (${link(conflict.claimA)} against ${link(conflict.claimB)})`,
      );
  };

  /** Web addresses are compared loosely: a model may change the case or drop a last slash. */
  const loosely = (url: string) => url.toLowerCase().replace(/\/+$/, "");
  /** What the model gave for one writing of the report, as it now stands. */
  const outlineOf = (runId: string, cycle: number) => {
    const outline = store.outline(runId, cycle);
    if (!outline) throw missing(`report ${cycle} of ${runId}`);
    return JSON.parse(outline) as Findings;
  };
  /** The findings of one writing of the report, without any found unbacked. */
  const standing = (runId: string, cycle: number) => {
    const unbacked = new Set(
      store
        .passagesUnder(runId, reportScope(runId, cycle))
        .filter((passage) => passage.verdict === "unbacked")
        .map((passage) => passage.text),
    );
    const given = outlineOf(runId, cycle);
    // What was made for the owner goes out only if its last version held up.
    const made = store.passagesUnder(runId, `${reportScope(runId, cycle)}:delivered`).at(-1);
    return {
      ...given,
      findings: given.findings.filter((one) => !unbacked.has(one.text)),
      delivered: made?.verdict === "unbacked" ? undefined : given.delivered,
    };
  };
  const askedFor = (runId: string) => store.run(runId)?.askedFor ?? [];
  /**
   * What a written passage is held against: the supported claims of the pages it cites,
   * or of the pages cited around it when it cites none. The short answer, and what the
   * owner asked to be handed, are held against the findings that held up.
   */
  const pointsFor = (passage: WrittenPassage): string[] => {
    const answer = /^(.*:report:c(\d+)):(answer|delivered)(:again)?$/.exec(passage.scope);
    if (answer) {
      const given = standing(passage.runId, Number(answer[2]));
      return [
        ...given.findings.map((finding) => finding.text),
        ...given.assumed.map((item) => `Assumed: ${item.assumption} ${item.otherwise}`),
        ...given.unconfirmed.map((item) => `Not confirmed: ${item}`),
      ];
    }
    const around = store.passages(passage.runId, passage.scope).flatMap((one) => one.urls);
    const urls = new Set((passage.urls.length ? passage.urls : around).map(loosely));
    const pageIds = new Set(
      store
        .pages(passage.runId)
        .filter((page) => urls.has(loosely(page.url)))
        .map((page) => page.id),
    );
    return supported(passage.runId)
      .filter((claim) => pageIds.has(claim.pageId))
      .slice(0, MOST_POINTS)
      .map((claim) => claim.text);
  };

  /** Sets questions aside for the owner, each going ahead on its assumption meanwhile. */
  const park = (args: StepArgs, items: z.infer<typeof asked>): ParkedRef[] =>
    items.map((item, index) => {
      const assumption = item.options.includes(item.assumption) ? item.assumption : item.options[0];
      const id = `${args.stepId}:p${index + 1}`;
      store.addParked({ id, runId: args.runId, ...item, assumption }, now());
      return { id, question: item.question, assumption };
    });

  return {
    /**
     * The Briefer, before any research: what a thorough answer would cover. The list is
     * what the report is later held against, and the owner may change it first.
     */
    async matters(args: StepArgs): Promise<{ matters: number } & StepCost> {
      return step(
        { ...args, kind: "brief", label: "Working out what a full answer should cover" },
        async (model) => {
          const prompt = prompts.mattersPrompt(question(args.runId));
          const reply = parseJson(await ask(model, "briefer", "brief", prompt), mattersReply);
          store.setMatters(args.runId, reply.matters.slice(0, prompts.MOST_MATTERS));
          store.setAskedFor(args.runId, reply.asked.slice(0, prompts.MOST_ASKED_FOR));
          return { matters: store.matters(args.runId).length };
        },
      );
    },

    /** The Briefer again: the few things worth asking the owner before the research starts. */
    async clarify(args: StepArgs & { most: number }): Promise<{ parked: ParkedRef[] } & StepCost> {
      return step(
        { ...args, kind: "brief", label: "Working out what to ask you first" },
        async (model) => {
          const prompt = prompts.clarifyPrompt(question(args.runId), args.most);
          const reply = parseJson(await ask(model, "briefer", "clarify", prompt), clarifyReply);
          return { parked: park(args, reply.questions.slice(0, Math.max(0, args.most))) };
        },
      );
    },

    /** The questions are put to the owner; the run starts on its own at `untilMs`. */
    async ask(args: { runId: string; untilMs: number }): Promise<void> {
      store.setAsking(args.runId, args.untilMs);
    },

    /** The owner said go, or did not come: the research begins. */
    async begin(args: { runId: string }): Promise<void> {
      store.setRunStatus(args.runId, "running", now());
    },

    /** The matters the findings do not settle yet. */
    async unsettled(args: { runId: string }): Promise<{ matterIds: string[] }> {
      return {
        matterIds: store
          .matters(args.runId)
          .filter((matter) => matter.coverage !== "settled")
          .map((matter) => matter.id),
      };
    },

    /** The Coverer: one matter held against the findings as they stand. */
    async cover(args: StepArgs & { matterId: string }): Promise<StepCost> {
      const matter = store.matters(args.runId).find((one) => one.id === args.matterId);
      if (!matter) throw missing(`matter ${args.matterId}`);
      return step(
        { ...args, kind: "cover", label: `Checking the report covers: ${matter.text}` },
        async (model) => {
          const prompt = prompts.coverPrompt(
            question(args.runId),
            matter.text,
            findingsOf(store.report(args.runId, "draft") ?? ""),
          );
          const reply = parseJson(await ask(model, "coverer", "cover", prompt), coverReply);
          store.coverMatter(matter.id, reply.coverage);
          return {};
        },
      );
    },

    /** The Planner: the question, cut into parts that are researched on their own. */
    async plan(args: StepArgs): Promise<{ subIds: string[] } & StepCost> {
      return step(
        { ...args, kind: "plan", label: "Working out how to tackle your question" },
        async (model) => {
          const prompt = prompts.planPrompt(
            question(args.runId),
            store.matters(args.runId).map((matter) => matter.text),
            store.parked(args.runId),
            askedFor(args.runId),
          );
          const reply = parseJson(await ask(model, "planner", "plan", prompt), planReply);
          const subIds = reply.topics.map((text, index) => {
            const id = `${args.runId}:q${index + 1}`;
            store.addSubquestion({ id, runId: args.runId, text });
            return id;
          });
          return { subIds };
        },
      );
    },

    /** Adds a part to the question after planning: what one of the owner's decisions changes. */
    async addPart(args: {
      runId: string;
      subId: string;
      text: string;
      pass: number;
    }): Promise<void> {
      store.addSubquestion({ id: args.subId, runId: args.runId, text: args.text, pass: args.pass });
    },

    /** The Searcher: pages worth reading for one part. Returns only pages new to that part. */
    async find(
      args: StepArgs & { subId: string; search?: string },
    ): Promise<{ pageIds: string[] } & StepCost> {
      const sub = part(args.subId);
      const subquestion = args.search ?? sub.text;
      return step({ ...args, kind: "find", label: `Searching: ${subquestion}` }, async (model) => {
        const job = { question: question(args.runId), subquestion };
        const found = await findPages(model, policy.searcher.size, job);
        return { pageIds: store.addPages(sub, found.pages).map((page) => page.id) };
      });
    },

    /** The Reader: what one page says on its part of the question. */
    async read(
      args: StepArgs & { pageId: string },
    ): Promise<{ claimIds: string[]; failed: boolean } & StepCost> {
      const page = store.page(args.pageId);
      if (!page) throw missing(`page ${args.pageId}`);
      const label = `Reading: ${page.title || page.url}`;
      return step({ ...args, kind: "read", label }, async (model) => {
        const job = {
          question: question(args.runId),
          subquestion: part(page.subId).text,
          url: page.url,
        };
        const nothing = () => {
          store.setPageStatus(page.id, "failed");
          return { claimIds: [], failed: true };
        };
        // An address that gave other parts of the question nothing will give this one nothing.
        if (store.gaveNothing(page.runId, page.url)) return nothing();
        // The app's browser gets past sites that refuse anything else. Where there is no
        // browser, or it gets nothing, the model fetches the page itself.
        const seen = (await pages?.(page.url)) ?? undefined;
        if (seen === "gone") return nothing();
        // A PDF shows a browser no text and the model cannot fetch one, so it is fetched
        // here: an address that names one, or one the browser got nothing from.
        const pdf = !seen && (pages || namesPdf(page.url)) ? await pdfs?.(page.url) : undefined;
        const shown = seen ?? pdf ?? undefined;
        const result = await readPage(model, policy.reader.size, job, shown);
        // A quote that is not on the page is dropped here, whatever the model says of it.
        const kept = result.claims.filter((claim) => claim.onPage);
        store.setPageStatus(page.id, !result.fetched ? "failed" : kept.length ? "read" : "empty");
        return {
          claimIds: store.addClaims(page, kept).map((claim) => claim.id),
          failed: !result.fetched,
        };
      });
    },

    /** The Checker: does the passage say what the claim says. */
    async check(args: StepArgs & { claimId: string }): Promise<{ supported: boolean } & StepCost> {
      const claim = store.claim(args.claimId);
      if (!claim) throw missing(`claim ${args.claimId}`);
      return step({ ...args, kind: "check", label: `Checking: ${claim.text}` }, async (model) => {
        const pair = { claim: claim.text, quote: claim.quote };
        const supported = await checkClaim(model, policy.checker.size, pair);
        store.setClaimStatus(claim.id, supported ? "supported" : "unsupported");
        return { supported };
      });
    },

    /** The Gap-finder: what is still missing for one part, as new searches. */
    async gap(
      args: StepArgs & { subId: string; searched: string[] },
    ): Promise<{ searches: string[] } & StepCost> {
      const sub = part(args.subId);
      return step(
        { ...args, kind: "gap", label: `Looking for gaps: ${sub.text}` },
        async (model) => {
          const prompt = prompts.gapPrompt(
            question(args.runId),
            sub.text,
            supported(args.runId, sub.id),
            args.searched,
          );
          const reply = parseJson(await ask(model, "gap-finder", "gap", prompt), gapReply);
          const known = new Set(args.searched.map((query) => query.trim().toLowerCase()));
          const searches = reply.searches
            .map((query) => query.trim())
            .filter((query) => query && !known.has(query.toLowerCase()));
          return { searches: searches.slice(0, MOST_NEW_SEARCHES) };
        },
      );
    },

    /** The Sifter: which checked claims of one part look as if they cannot both be right. */
    async sift(
      args: StepArgs & { subId: string },
    ): Promise<{ pairs: { a: string; b: string }[] } & StepCost> {
      const sub = part(args.subId);
      return step(
        { ...args, kind: "sift", label: `Looking for contradictions: ${sub.text}` },
        async (model) => {
          const claims = supported(args.runId, sub.id);
          if (claims.length < 2) return { pairs: [] };
          const prompt = prompts.siftPrompt(question(args.runId), sub.text, claims);
          const reply = parseJson(await ask(model, "sifter", "sift", prompt), siftReply);
          const seen = new Set<string>();
          const pairs: { a: string; b: string }[] = [];
          for (const [first, second] of reply.pairs) {
            const a = claims[first - 1];
            const b = claims[second - 1];
            // Two claims from one page are that page's business, not a disagreement.
            if (!a || !b || a.pageId === b.pageId) continue;
            const key = [a.id, b.id].sort().join("|");
            if (seen.has(key) || pairs.length === prompts.MOST_PAIRS) continue;
            seen.add(key);
            pairs.push({ a: a.id, b: b.id });
          }
          return { pairs };
        },
      );
    },

    /** The Comparer: do two checked claims, read with their passages, contradict each other. */
    async compare(
      args: StepArgs & { a: string; b: string },
    ): Promise<{ conflict: boolean } & StepCost> {
      const first = store.claim(args.a);
      const second = store.claim(args.b);
      if (!first || !second) throw missing(`claims ${args.a} and ${args.b}`);
      const label = `Comparing: ${first.text} / ${second.text}`;
      return step({ ...args, kind: "compare", label }, async (model) => {
        const prompt = prompts.comparePrompt(first, second);
        const reply = parseJson(await ask(model, "comparer", "compare", prompt), compareReply);
        const conflict = reply.verdict.trim().toLowerCase() === "conflict";
        if (conflict) {
          store.addConflict({
            id: args.stepId,
            runId: args.runId,
            subId: first.subId,
            claimA: first.id,
            claimB: second.id,
            note: reply.note.trim() || `"${first.text}" against "${second.text}"`,
          });
        }
        return { conflict };
      });
    },

    /** The Writer: one section, from the checked claims of one part. */
    async write(args: StepArgs & { subId: string }): Promise<StepCost> {
      const sub = part(args.subId);
      return step({ ...args, kind: "write", label: `Writing up: ${sub.text}` }, async (model) => {
        const prompt = prompts.writePrompt(
          question(args.runId),
          sub.text,
          supported(args.runId, sub.id),
          pagesById(args.runId),
          disagreements(args.runId, sub.id),
        );
        store.saveSection(sub, (await ask(model, "writer", "write", prompt)).trim());
        return {};
      });
    },

    /**
     * Cuts a part's section into passages to be checked, each ending at the pages it
     * cites. `pass` is 1 for the section as first written and 2 after it was mended.
     */
    async split(args: { runId: string; subId: string; pass: number }): Promise<{ ids: string[] }> {
      const section = store.sections(args.runId).find((one) => one.subId === args.subId);
      const found = cut(section?.markdown ?? "");
      return { ids: store.setPassages(args.runId, `${args.subId}:p${args.pass}`, found) };
    },

    /**
     * The Proofreader: does one written passage say only what the pages it cites were
     * found to say? A passage that cites nothing is held against the pages cited around it.
     */
    async proof(args: StepArgs & { passageId: string }): Promise<{ unbacked: boolean } & StepCost> {
      const passage = store.passage(args.passageId);
      if (!passage) throw missing(`passage ${args.passageId}`);
      return step(
        {
          ...args,
          kind: "proof",
          label: `Checking what was written: ${passage.text.slice(0, 80)}`,
        },
        async (model) => {
          const points = pointsFor(passage);
          const prompt = prompts.proofPrompt(
            question(args.runId),
            passage.text,
            passage.label,
            points,
          );
          const reply = parseJson(await ask(model, "proofreader", "proof", prompt), proofReply);
          store.judgePassage(passage.id, reply.verdict, reply.problem);
          return { unbacked: reply.verdict === "unbacked" };
        },
      );
    },

    /** The Writer again: the section rewritten without what the Proofreader found unbacked. */
    async mend(args: StepArgs & { subId: string }): Promise<StepCost> {
      const sub = part(args.subId);
      return step(
        { ...args, kind: "write", label: `Rewriting what did not hold up: ${sub.text}` },
        async (model) => {
          const section = store.sections(args.runId).find((one) => one.subId === sub.id);
          const problems = store
            .passages(args.runId, `${sub.id}:p1`)
            .filter((passage) => passage.verdict === "unbacked")
            .map((passage) => ({ passage: passage.text, problem: passage.problem }));
          if (!section || problems.length === 0) return {};
          const prompt = prompts.mendPrompt(
            question(args.runId),
            sub.text,
            section.markdown,
            problems,
            supported(args.runId, sub.id),
            pagesById(args.runId),
          );
          const mended = (await ask(model, "writer", "mend", prompt)).trim();
          // A reply that is not a section (no heading, or next to nothing) is not kept.
          if (mended.startsWith("#") && mended.length > section.markdown.length / 3) {
            store.saveSection(sub, mended);
          }
          return {};
        },
      );
    },

    /** Takes out of a part's section whatever is still unbacked after it was mended. */
    async trim(args: { runId: string; subId: string; pass: number }): Promise<{ cut: number }> {
      const section = store.sections(args.runId).find((one) => one.subId === args.subId);
      const unbacked = store
        .passages(args.runId, `${args.subId}:p${args.pass}`)
        .filter((passage) => passage.verdict === "unbacked")
        .map((passage) => passage.text);
      if (section && unbacked.length > 0) {
        store.saveSection(
          { id: args.subId, runId: args.runId },
          without(section.markdown, unbacked),
        );
      }
      return { cut: unbacked.length };
    },

    /** The Decider: judgment calls only the owner can make. */
    async decide(
      args: StepArgs & { parkedLeft: number },
    ): Promise<{ parked: ParkedRef[] } & StepCost> {
      return step(
        { ...args, kind: "decide", label: "Looking for decisions that are yours to make" },
        async (model) => {
          const prompt = prompts.decidePrompt(
            question(args.runId),
            store.sections(args.runId).map((section) => section.markdown),
            store.parked(args.runId),
            args.parkedLeft,
          );
          const reply = parseJson(await ask(model, "decider", "decide", prompt), decideReply);
          return { parked: park(args, reply.parked.slice(0, Math.max(0, args.parkedLeft))) };
        },
      );
    },

    /**
     * One part for each answer the owner might give to a decision, other than the one
     * assumed, so the work is done before they are asked.
     */
    async branches(args: { runId: string }): Promise<{ branches: Branch[] }> {
      const branches = store
        .parked(args.runId)
        .filter((parked) => parked.answer === null)
        .flatMap((parked) =>
          parked.options.flatMap((option, index) => {
            if (option === parked.assumption) return [];
            const subId = `${parked.id}:o${index + 1}`;
            const text = `Suppose the owner answers "${parked.question}" with "${option}", where the research assumed "${parked.assumption}". What is the best answer to the main question then, and what changes?`;
            store.addSubquestion({ id: subId, runId: args.runId, text, pass: 2 });
            return [{ subId, parkedId: parked.id, option }];
          }),
        );
      return { branches };
    },

    /**
     * The Director: reads the findings and names what to research next, either aspects of
     * the question they do not cover yet or what would found them better.
     */
    async direct(
      args: StepArgs & { cycle: number; aim: prompts.Aim },
    ): Promise<{ subIds: string[] } & StepCost> {
      return step(
        { ...args, kind: "next", label: "Reading the draft for what to look into next" },
        async (model) => {
          const parts = store.subquestions(args.runId);
          // A widening look goes first to what a full answer should cover and the findings
          // do not settle: what is missing before what is thin. A matter is given up on
          // after it has been looked into a few times.
          const unsettled = store
            .matters(args.runId)
            .filter((matter) => matter.coverage !== "settled" && matter.looks < MOST_LOOKS);
          const open =
            args.aim === "wider"
              ? [
                  ...unsettled.filter((matter) => matter.coverage !== "thin"),
                  ...unsettled.filter((matter) => matter.coverage === "thin"),
                ].slice(0, prompts.MOST_NEW_PARTS)
              : [];
          const prompt = prompts.nextPrompt(
            question(args.runId),
            findingsOf(store.report(args.runId, "draft") ?? ""),
            store.parked(args.runId),
            parts.map((part) => part.text),
            args.aim,
            open.map((matter) => matter.text),
            askedFor(args.runId),
          );
          store.lookedAt(open.map((matter) => matter.id));
          const reply = parseJson(await ask(model, "director", "next", prompt), nextReply);
          const known = new Set(parts.map((part) => part.text.trim().toLowerCase()));
          const subIds: string[] = [];
          for (const { text } of reply.parts) {
            const wanted = text.trim();
            if (!wanted || known.has(wanted.toLowerCase())) continue;
            if (subIds.length === prompts.MOST_NEW_PARTS) break;
            known.add(wanted.toLowerCase());
            const id = `${args.runId}:c${args.cycle}.${subIds.length + 1}`;
            store.addSubquestion({ id, runId: args.runId, text: wanted, pass: args.cycle });
            subIds.push(id);
          }
          return { subIds };
        },
      );
    },

    /**
     * The report: the model writes the findings by topic, code checks the pages each
     * one names and attaches the research as supporting material. `cycle` counts the
     * times the report has been written. Returns how many claims stand, so the run can
     * tell whether the last look added anything.
     */
    async report(
      args: StepArgs & { kind: ReportKind; cycle: number },
    ): Promise<{ passageIds: string[]; answerId: string } & StepCost> {
      const label =
        args.kind === "final"
          ? "Rewriting the report with your decisions"
          : args.cycle === 1
            ? "Writing up the report"
            : "Rewriting the report with what was found since";
      return step({ ...args, kind: "report", label }, async (model) => {
        const before = store.outlineBefore(args.runId, args.cycle);
        const earlier = before && standing(args.runId, before.cycle);
        const sections = store.sections(args.runId).map((section) => section.markdown);
        const claims = store.claims(args.runId);
        const prompt = prompts.reportPrompt(
          question(args.runId),
          sections,
          store.parked(args.runId),
          claims.filter((claim) => claim.status === "unsupported").slice(0, MOST_UNSUPPORTED_SHOWN),
          disagreements(args.runId).slice(0, MOST_DISAGREEMENTS_SHOWN),
          store.matters(args.runId).map((matter) => matter.text),
          earlier?.findings ?? [],
        );
        const given = parseJson(await ask(model, "writer", "report", prompt), reportReply);
        given.findings = given.findings.slice(0, prompts.MOST_FINDINGS);
        // Kept as given until each finding has been checked against the pages it names.
        store.saveOutline(args.runId, args.cycle, JSON.stringify(given));
        const passageIds = store.setPassages(
          args.runId,
          reportScope(args.runId, args.cycle),
          given.findings.map((finding) => ({ text: finding.text, label: "", urls: finding.urls })),
        );
        const [answerId] = store.setPassages(
          args.runId,
          `${reportScope(args.runId, args.cycle)}:answer`,
          [{ text: given.answer, label: "", urls: [] }],
        );
        // A finding carried over word for word has been checked already.
        const kept = new Set(earlier?.findings.map((finding) => finding.text));
        const fresh = passageIds.filter((id, index) => {
          if (!kept.has(given.findings[index].text)) return true;
          store.judgePassage(id, "backed", "");
          return false;
        });
        return { passageIds: fresh, answerId };
      });
    },

    /**
     * The Writer again, for one finding the Proofreader found unbacked: the finding
     * rewritten to say only what its pages say, to be checked once more. Null when
     * nothing in it was backed.
     */
    async amend(
      args: StepArgs & { passageId: string; cycle: number },
    ): Promise<{ passageId: string | null } & StepCost> {
      const passage = store.passage(args.passageId);
      if (!passage) throw missing(`passage ${args.passageId}`);
      return step(
        { ...args, kind: "write", label: "Rewriting a finding that did not hold up" },
        async (model) => {
          const prompt = prompts.amendPrompt(
            question(args.runId),
            passage.text,
            passage.problem,
            pointsFor(passage),
          );
          const reply = parseJson(await ask(model, "writer", "mend", prompt), amendReply);
          const text = reply.finding.trim();
          if (!text || text === passage.text) return { passageId: null };
          const given = outlineOf(args.runId, args.cycle);
          const finding = given.findings.find((one) => one.text === passage.text);
          if (!finding) return { passageId: null };
          finding.text = text;
          store.saveOutline(args.runId, args.cycle, JSON.stringify(given));
          const [again] = store.setPassages(args.runId, `${args.passageId}:again`, [
            { text, label: "", urls: passage.urls },
          ]);
          return { passageId: again };
        },
      );
    },

    /** The Writer again, for a short answer that said more than the findings that held up. */
    async reanswer(args: StepArgs & { cycle: number }): Promise<StepCost> {
      return step(
        { ...args, kind: "write", label: "Rewriting the short answer to rest on the findings" },
        async (model) => {
          const scope = `${reportScope(args.runId, args.cycle)}:answer`;
          const [passage] = store.passages(args.runId, scope);
          const given = outlineOf(args.runId, args.cycle);
          const prompt = prompts.reanswerPrompt(
            question(args.runId),
            given.answer,
            passage?.problem ?? "",
            standing(args.runId, args.cycle).findings.map((finding) => finding.text),
          );
          const answer = (await ask(model, "writer", "mend", prompt)).trim();
          if (answer) {
            store.saveOutline(args.runId, args.cycle, JSON.stringify({ ...given, answer }));
          }
          return {};
        },
      );
    },

    /**
     * The Writer once more: what the owner asked to be handed, made from the findings that
     * held up. Null when the owner asked for nothing beyond an answer.
     */
    async deliver(
      args: StepArgs & { cycle: number; again: boolean },
    ): Promise<{ passageId: string | null } & StepCost> {
      const wanted = askedFor(args.runId);
      if (wanted.length === 0) return { passageId: null, costUsd: 0 };
      return step(
        { ...args, kind: "write", label: "Putting together what you asked for" },
        async (model) => {
          const scope = `${reportScope(args.runId, args.cycle)}:delivered`;
          const [failed] = args.again ? store.passages(args.runId, scope) : [];
          const prompt = prompts.deliverPrompt(
            question(args.runId),
            wanted,
            standing(args.runId, args.cycle).findings.map((finding) => finding.text),
            store.parked(args.runId),
            failed?.problem || (args.again ? "a fact in it" : ""),
          );
          const delivered = (await ask(model, "writer", "deliver", prompt)).trim();
          if (!delivered) return { passageId: null };
          const given = outlineOf(args.runId, args.cycle);
          store.saveOutline(args.runId, args.cycle, JSON.stringify({ ...given, delivered }));
          const [passageId] = store.setPassages(args.runId, args.again ? `${scope}:again` : scope, [
            { text: delivered, label: "", urls: [] },
          ]);
          return { passageId };
        },
      );
    },

    /**
     * Lays the report out from what the model gave, without any finding the Proofreader
     * found unbacked, and saves it.
     */
    async publish(args: {
      runId: string;
      kind: ReportKind;
      cycle: number;
    }): Promise<{ supported: number }> {
      const given = standing(args.runId, args.cycle);
      const sections = store.sections(args.runId).map((section) => section.markdown);
      const read = store.pages(args.runId).filter((page) => page.status === "read");
      const laid = layOut(given, sections, read, disagreements(args.runId));
      store.saveReport(args.runId, args.kind, laid.markdown, now());
      store.saveCycle(args.runId, { n: args.cycle, ...laid }, now());
      const claims = store.claims(args.runId);
      return { supported: claims.filter((claim) => claim.status === "supported").length };
    },

    /** Noted in the step log: the account's usage limit was reached and the run is waiting. */
    /**
     * How much of the account's allowance is used, and how much of it by this run, in
     * percent. Null when ChatGPT does not say.
     */
    async allowance(args: {
      runId: string;
    }): Promise<{ used: number | null; byRun: number | null }> {
      const used = (await usedPercent?.()) ?? null;
      if (used !== null) store.noteAllowance(args.runId, used);
      return { used, byRun: used === null ? null : store.allowanceUsed(args.runId) };
    },

    /** Noted in the step log: the run has used its share of the allowance and stops researching. */
    async capped(args: StepArgs): Promise<void> {
      const label =
        "This run has used its share of your ChatGPT allowance. Writing up what there is.";
      store.beginStep({ id: args.stepId, runId: args.runId, kind: "rest", label }, now());
      store.finishStep(args.stepId, {}, now());
      store.stopEarly(args.runId, "allowance");
    },

    async rest(args: StepArgs & { minutes: number; spent?: boolean }): Promise<void> {
      const label = args.spent
        ? "ChatGPT's usage limit was reached and does not lift before morning. Writing up what there is."
        : `ChatGPT's usage limit was reached. Resting for ${args.minutes} minutes.`;
      store.beginStep({ id: args.stepId, runId: args.runId, kind: "rest", label }, now());
      store.finishStep(args.stepId, {}, now());
      if (args.spent) store.stopEarly(args.runId, "limit");
    },

    /** A step that ran out of attempts. The run carries on without it. */
    async giveUp(args: { stepId: string }): Promise<void> {
      store.failStep(args.stepId, now());
    },

    /** The draft is ready and decisions are waiting for the owner. */
    async wait(args: { runId: string }): Promise<void> {
      store.setRunStatus(args.runId, "waiting", now());
    },

    /** Closes the run. If no final report was written, the draft stands as the final one. */
    async finalize(args: { runId: string }): Promise<void> {
      const draft = store.report(args.runId, "draft");
      if (draft !== undefined && store.report(args.runId, "final") === undefined) {
        store.saveReport(args.runId, "final", draft, now());
      }
      store.setRunStatus(args.runId, "done", now());
    },

    async fail(args: { runId: string; reason: string }): Promise<void> {
      store.setRunStatus(args.runId, "failed", now(), args.reason);
    },
  };
}

export type Activities = ReturnType<typeof createActivities>;
