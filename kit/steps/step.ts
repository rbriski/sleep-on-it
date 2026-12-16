import { ApplicationFailure, Context } from "@temporalio/activity";
import type { z } from "zod";
import type { ModelClient } from "../model/model.ts";
import { ModelError, retryAt } from "../model/model.ts";
import type { RunLog } from "../runs/runs.ts";

/** How many times in a row a step may fail with the very same reason. */
const SAME_FAILURES = 4;
const BEAT_MS = 5000;

export interface StepArgs {
  runId: string;
  stepId: string;
}

export interface StepCost {
  costUsd: number;
}

/** Models wrap JSON in prose or code fences often enough to plan for it. */
export function parseJson<T>(text: string, shape: z.ZodType<T>): T {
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

/**
 * Makes the wrapper every job of an app runs in. A step is one small job. It saves its
 * result under its step ID before returning, so when Temporal runs it again (a crash, a
 * sleep, a timeout) the saved result comes back and the model is not paid twice. What the
 * model cost is counted as it is spent, a usage limit is passed on with when it lifts,
 * and a step that keeps failing the same way is stopped for good.
 */
export function stepsOn<Kind extends string>({
  store,
  model,
  now,
}: {
  store: RunLog<Kind>;
  model: ModelClient;
  now: () => number;
}) {
  return async function step<T extends object>(
    args: StepArgs & { kind: Kind; label: string },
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
  };
}
