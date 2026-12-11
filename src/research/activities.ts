import { ApplicationFailure } from "@temporalio/activity";
import { z } from "zod";
import type { ModelClient, ModelReply, Purpose } from "../providers/model.ts";
import { ModelError } from "../providers/model.ts";
import type { ReportKind, StepKind, Store, Verdict } from "../store/store.ts";
import * as prompts from "./prompts.ts";
import type { ParkedRef, StepCost } from "./types.ts";

const planReply = z.object({ topics: z.array(z.string()).max(12) });
const reflectReply = z.object({
  follow_ups: z.array(z.string()).default([]),
  parked: z
    .array(
      z.object({
        question: z.string(),
        options: z.array(z.string()).min(2).max(6),
        assumption: z.string(),
        why: z.string().default(""),
      }),
    )
    .default([]),
});

const checkReply = z.object({ questions: z.array(z.string()).default([]) });

/** How many times in a row a step may fail with the very same reason. */
const SAME_FAILURES = 4;

/** Models wrap JSON in prose or code fences often enough to plan for it. */
function parseJson<T>(text: string, shape: z.ZodType<T>): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not reply with JSON.");
  return shape.parse(JSON.parse(text.slice(start, end + 1)));
}

function summaryOf(body: string): { body: string; summary: string } {
  const at = body.lastIndexOf("SUMMARY:");
  if (at < 0) return { body: body.trim(), summary: body.trim().slice(0, 300) };
  return { body: body.slice(0, at).trim(), summary: body.slice(at + 8).trim() };
}

/** Takes the verdict line out of a double-check. No clear verdict counts as unconfirmed. */
function verdictOf(reply: string): { text: string; verdict: Verdict } {
  const found = /^VERDICT:\s*\W*(\w+).*$/im.exec(reply);
  const word = found?.[1].toLowerCase();
  const verdict = word === "confirmed" || word === "contradicted" ? word : "unconfirmed";
  const text = found ? reply.replace(found[0], "").replace(/\n{3,}/g, "\n\n") : reply;
  return { text, verdict };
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
 * The research steps. Each one saves its result under its step ID before returning, so
 * when Temporal runs a step again (a crash, a sleep, a timeout) the saved result comes
 * back and the model is not paid twice.
 */
export function createActivities({ store, model, now = Date.now }: ActivityDeps) {
  async function step<T extends object>(
    args: StepArgs & { kind: StepKind; label: string },
    work: (
      ask: (purpose: Purpose, prompt: string, search?: boolean) => Promise<ModelReply>,
    ) => Promise<T>,
  ): Promise<T & StepCost> {
    const saved = store.step(args.stepId);
    if (saved?.status === "done") return saved.result as T & StepCost;
    store.beginStep(
      { id: args.stepId, runId: args.runId, kind: args.kind, label: args.label },
      now(),
    );
    const ask = async (purpose: Purpose, prompt: string, search = false) => {
      try {
        const reply = await model.complete({ purpose, system: prompts.system, prompt, search });
        store.addStepCost(args.stepId, reply.costUsd, reply.searches);
        return reply;
      } catch (error) {
        if (error instanceof ModelError && error.failure !== "temporary") {
          throw ApplicationFailure.nonRetryable(error.message, error.failure);
        }
        throw error;
      }
    };
    let result: T;
    try {
      result = await work(ask);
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
    }
    // The cost includes any earlier attempts at this step that were paid for and failed.
    const full = { ...result, costUsd: store.step(args.stepId)?.costUsd ?? 0 };
    store.finishStep(args.stepId, full, now());
    return full;
  }

  const question = (runId: string) => {
    const run = store.run(runId);
    if (!run) throw ApplicationFailure.nonRetryable(`No run ${runId}`, "no-run");
    return run.question;
  };

  return {
    async plan(args: StepArgs): Promise<{ topics: string[] } & StepCost> {
      return step(
        { ...args, kind: "plan", label: "Working out how to tackle your question" },
        async (ask) => {
          const reply = await ask("plan", prompts.planPrompt(question(args.runId)));
          return { topics: parseJson(reply.text, planReply).topics };
        },
      );
    },

    /** One research note. With `verify`, a double-check that ends in a verdict. */
    async investigate(
      args: StepArgs & { topic: string; label?: string; verify?: boolean },
    ): Promise<{ verdict: Verdict | null } & StepCost> {
      return step(
        { ...args, kind: "investigate", label: args.label ?? `Looking into: ${args.topic}` },
        async (ask) => {
          const prompt = args.verify
            ? prompts.verifyPrompt(question(args.runId), args.topic)
            : prompts.investigatePrompt(question(args.runId), args.topic);
          const reply = await ask("investigate", prompt, true);
          const { text, verdict } = args.verify
            ? verdictOf(reply.text)
            : { text: reply.text, verdict: null };
          store.saveNote({
            stepId: args.stepId,
            runId: args.runId,
            topic: args.topic,
            sources: reply.sources,
            verdict,
            ...summaryOf(text),
          });
          return { verdict };
        },
      );
    },

    async reflect(
      args: StepArgs & { parkedLeft: number },
    ): Promise<{ followUps: string[]; parked: ParkedRef[] } & StepCost> {
      return step(
        { ...args, kind: "reflect", label: "Reading back over what I found" },
        async (ask) => {
          const prompt = prompts.reflectPrompt(
            question(args.runId),
            store.notes(args.runId),
            store.parked(args.runId),
            args.parkedLeft,
          );
          const reply = parseJson((await ask("reflect", prompt)).text, reflectReply);
          const parked = reply.parked.slice(0, Math.max(0, args.parkedLeft)).map((p, i) => {
            const assumption = p.options.includes(p.assumption) ? p.assumption : p.options[0];
            const id = `${args.stepId}:p${i + 1}`;
            store.addParked({ ...p, id, runId: args.runId, assumption }, now());
            return { id, question: p.question, assumption };
          });
          return { followUps: reply.follow_ups.slice(0, 6), parked };
        },
      );
    },

    /** With time left and nothing new to research: which claims deserve a second source. */
    async check(args: StepArgs): Promise<{ questions: string[] } & StepCost> {
      return step(
        { ...args, kind: "check", label: "Deciding what to double-check" },
        async (ask) => {
          const prompt = prompts.checkPrompt(question(args.runId), store.notes(args.runId));
          const reply = parseJson((await ask("check", prompt)).text, checkReply);
          return { questions: reply.questions.slice(0, 6) };
        },
      );
    },

    async report(args: StepArgs & { kind: ReportKind }): Promise<StepCost> {
      const label =
        args.kind === "draft"
          ? "Writing up the report"
          : "Rewriting the report with your decisions";
      return step({ ...args, kind: "report", label }, async (ask) => {
        const prompt = prompts.reportPrompt(
          question(args.runId),
          store.notes(args.runId),
          store.parked(args.runId),
        );
        const reply = await ask("report", prompt);
        store.saveReport(args.runId, args.kind, reply.text.trim(), now());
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
