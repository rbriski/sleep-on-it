import { ApplicationFailure, Context } from "@temporalio/activity";
import { z } from "zod";
import type { ModelClient, Purpose } from "../providers/model.ts";
import { ModelError } from "../providers/model.ts";
import type { ReportKind, StepKind, Store } from "../store/store.ts";
import { checkClaim, findPages, readPage } from "./clerks.ts";
import { type Clerk, policy } from "./policy.ts";
import * as prompts from "./prompts.ts";
import type { ParkedRef, StepCost } from "./types.ts";

const planReply = z.object({ topics: z.array(z.string()).min(1).max(12) });
const gapReply = z.object({ searches: z.array(z.string()).default([]) });
const decideReply = z.object({
  parked: z
    .array(
      z.object({
        question: z.string(),
        options: z.array(z.string()).min(2).max(4),
        assumption: z.string(),
        why: z.string().default(""),
      }),
    )
    .default([]),
});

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
export function createActivities({ store, model, now = Date.now }: ActivityDeps) {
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
            throw ApplicationFailure.nonRetryable(error.message, error.failure);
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

  return {
    /** The Planner: the question, cut into parts that are researched on their own. */
    async plan(args: StepArgs): Promise<{ subIds: string[] } & StepCost> {
      return step(
        { ...args, kind: "plan", label: "Working out how to tackle your question" },
        async (model) => {
          const prompt = prompts.planPrompt(question(args.runId));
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
    async addPart(args: { runId: string; subId: string; text: string }): Promise<void> {
      store.addSubquestion({ id: args.subId, runId: args.runId, text: args.text });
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
    async read(args: StepArgs & { pageId: string }): Promise<{ claimIds: string[] } & StepCost> {
      const page = store.page(args.pageId);
      if (!page) throw missing(`page ${args.pageId}`);
      const label = `Reading: ${page.title || page.url}`;
      return step({ ...args, kind: "read", label }, async (model) => {
        const job = {
          question: question(args.runId),
          subquestion: part(page.subId).text,
          url: page.url,
        };
        const result = await readPage(model, policy.reader.size, job);
        // A quote that is not on the page is dropped here, whatever the model says of it.
        const kept = result.claims.filter((claim) => claim.onPage);
        store.setPageStatus(page.id, !result.fetched ? "failed" : kept.length ? "read" : "empty");
        return { claimIds: store.addClaims(page, kept).map((claim) => claim.id) };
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

    /** The Writer: one section, from the checked claims of one part. */
    async write(args: StepArgs & { subId: string }): Promise<StepCost> {
      const sub = part(args.subId);
      return step({ ...args, kind: "write", label: `Writing up: ${sub.text}` }, async (model) => {
        const prompt = prompts.writePrompt(
          question(args.runId),
          sub.text,
          supported(args.runId, sub.id),
          pagesById(args.runId),
        );
        store.saveSection(sub, (await ask(model, "writer", "write", prompt)).trim());
        return {};
      });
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
          const parked = reply.parked.slice(0, Math.max(0, args.parkedLeft)).map((item, index) => {
            const assumption = item.options.includes(item.assumption)
              ? item.assumption
              : item.options[0];
            const id = `${args.stepId}:p${index + 1}`;
            store.addParked({ id, runId: args.runId, ...item, assumption }, now());
            return { id, question: item.question, assumption };
          });
          return { parked };
        },
      );
    },

    /** The report: an opening and a closing written around the sections, which code inserts. */
    async report(args: StepArgs & { kind: ReportKind }): Promise<StepCost> {
      const label =
        args.kind === "draft"
          ? "Writing up the report"
          : "Rewriting the report with your decisions";
      return step({ ...args, kind: "report", label }, async (model) => {
        const sections = store.sections(args.runId).map((section) => section.markdown);
        const prompt = prompts.reportPrompt(
          question(args.runId),
          sections,
          store.parked(args.runId),
          store.claims(args.runId).filter((claim) => claim.status === "unsupported"),
        );
        const around = (await ask(model, "writer", "report", prompt)).trim();
        const divider = new RegExp(`^\\s*${prompts.SECTIONS_HERE}=*\\s*$`, "m");
        const [opening, closing = ""] = around.split(divider);
        const whole = [opening.trim(), ...sections, closing.trim()].filter(Boolean).join("\n\n");
        store.saveReport(args.runId, args.kind, whole, now());
        return {};
      });
    },

    /** Noted in the step log: the account's usage limit was reached and the run is waiting. */
    async rest(args: StepArgs & { minutes: number }): Promise<void> {
      const label = `ChatGPT's usage limit was reached. Resting for ${args.minutes} minutes.`;
      store.beginStep({ id: args.stepId, runId: args.runId, kind: "rest", label }, now());
      store.finishStep(args.stepId, {}, now());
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
