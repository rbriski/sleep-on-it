import {
  ActivityFailure,
  ApplicationFailure,
  condition,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
} from "@temporalio/workflow";
import type { Activities } from "./activities.ts";
import type { ParkedRef, RunInput } from "./types.ts";

export const answerSignal = defineSignal<[{ id: string; answer: string }]>("answer");
/** Stop researching and write up what there is. */
export const stopSignal = defineSignal("stop");

const AT_ONCE = 2;
const MOST_TOPICS = 150;
const MOST_PARKED = 3;
/** How many times the report may wait out a usage limit before the run gives up. */
const MOST_REPORT_RESTS = 30;

// A sleeping computer uses up one attempt per sleep: the step times out while the lid is
// closed and is tried again on waking. Model and network errors use the rest.
const retry = {
  initialInterval: "5 seconds",
  maximumInterval: "1 minute",
  maximumAttempts: 20,
} as const;
const model = proxyActivities<Activities>({ startToCloseTimeout: "6 minutes", retry });
const writing = proxyActivities<Activities>({ startToCloseTimeout: "12 minutes", retry });
const local = proxyActivities<Activities>({ startToCloseTimeout: "30 seconds" });

/** The reason a step failed for good, when the model gave one. */
function failureOf(error: unknown): string | undefined {
  const cause = error instanceof ActivityFailure ? error.cause : undefined;
  return cause instanceof ApplicationFailure ? (cause.type ?? undefined) : undefined;
}

export async function researchRun(input: RunInput): Promise<void> {
  const { runId } = input;
  let sequence = 0;
  let stopped = false;
  const answers = new Map<string, string>();
  setHandler(answerSignal, ({ id, answer }) => void answers.set(id, answer));
  setHandler(stopSignal, () => {
    stopped = true;
  });

  const nextStep = () => `${runId}:s${++sequence}`;
  const researching = () => !stopped && Date.now() < input.deadlineMs - input.reportMarginMs;

  /**
   * Runs a step, and when the account's usage limit stops it, waits and tries the same
   * step again for as long as `mayRest` allows. The wait is a Temporal timer, so it
   * survives the app closing and the computer sleeping.
   */
  async function patiently<T>(step: () => Promise<T>, mayRest: () => boolean): Promise<T> {
    for (;;) {
      try {
        return await step();
      } catch (error) {
        if (failureOf(error) !== "usage-limit" || !mayRest()) throw error;
        const minutes = Math.max(1, Math.round(input.restMs / 60_000));
        await local.rest({ runId, stepId: nextStep(), minutes });
        await sleep(input.restMs);
      }
    }
  }

  const queue: { topic: string; label?: string; verify: boolean }[] = [];
  const seen = new Set<string>();
  const enqueue = (topics: string[], label?: (topic: string) => string, verify = false) => {
    for (const topic of topics.map((t) => t.trim())) {
      const key = topic.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      queue.push({ topic, label: label?.(topic), verify });
    }
  };

  /** One research step. A step that cannot be completed is dropped; the run goes on. */
  /** Double-checks in the current round that confirmed or corrected something. */
  let settled = 0;

  /** One research step. A step that cannot be completed is dropped; the run goes on. */
  const investigate = async (topic: string, label?: string, verify = false) => {
    const stepId = nextStep();
    try {
      const { verdict } = await patiently(
        () => model.investigate({ runId, stepId, topic, label, verify }),
        researching,
      );
      if (verdict === "confirmed" || verdict === "contradicted") settled += 1;
    } catch (error) {
      if (!(error instanceof ActivityFailure)) throw error;
      await local.giveUp({ stepId });
      if (failureOf(error) === "not-signed-in") throw error;
    }
  };

  let reportRests = 0;
  const report = (kind: "draft" | "final") => {
    const stepId = nextStep();
    return patiently(
      () => writing.report({ runId, stepId, kind }),
      () => ++reportRests <= MOST_REPORT_RESTS,
    );
  };

  try {
    const planId = nextStep();
    enqueue((await patiently(() => model.plan({ runId, stepId: planId }), researching)).topics);

    const parked: ParkedRef[] = [];
    let investigated = 0;
    let checked = 0;
    while (researching()) {
      if (queue.length === 0) {
        const stepId = nextStep();
        const parkedLeft = MOST_PARKED - parked.length;
        let review: Awaited<ReturnType<Activities["reflect"]>>;
        try {
          review = await patiently(() => model.reflect({ runId, stepId, parkedLeft }), researching);
        } catch (error) {
          // Out of time while waiting on the usage limit: write up what there is.
          if (failureOf(error) !== "usage-limit") throw error;
          await local.giveUp({ stepId });
          break;
        }
        parked.push(...review.parked);
        enqueue(review.followUps);
        if (queue.length > 0) continue;
        // Nothing new to research. With time left, look again at what the answer rests on.
        if (checked >= input.checks || !researching()) break;
        // A round that settled nothing means what is left cannot be found online.
        if (checked > 0 && settled === 0) break;
        checked += 1;
        settled = 0;
        const checkId = nextStep();
        try {
          const { questions } = await patiently(
            () => model.check({ runId, stepId: checkId }),
            researching,
          );
          enqueue(questions, (claim) => `Double-checking: ${claim}`, true);
        } catch (error) {
          // Double-checking is extra. If it cannot be done, write up what there is.
          if (!(error instanceof ActivityFailure)) throw error;
          await local.giveUp({ stepId: checkId });
          if (failureOf(error) === "not-signed-in") throw error;
        }
        if (queue.length === 0) break;
        continue;
      }
      const count = Math.min(AT_ONCE, queue.length, MOST_TOPICS - investigated);
      if (count === 0) break;
      investigated += count;
      await Promise.all(
        queue.splice(0, count).map((next) => investigate(next.topic, next.label, next.verify)),
      );
    }

    await report("draft");
    if (parked.length > 0) {
      await local.wait({ runId });
      await condition(() => parked.every((p) => answers.has(p.id)), "7 days");
      const changed = parked.filter((p) => answers.has(p.id) && answers.get(p.id) !== p.assumption);
      await Promise.all(
        changed.map((p) => {
          const answer = answers.get(p.id);
          return investigate(
            `The owner was asked "${p.question}" and decided: "${answer}". The research so far assumed "${p.assumption}". Find what changes because of this decision.`,
            `Following up on your decision: ${answer}`,
          );
        }),
      );
      if (changed.length > 0) await report("final");
    }
    await local.finalize({ runId });
  } catch (error) {
    const reason = failureOf(error) ?? (error instanceof Error ? error.message : "unknown");
    await local.fail({ runId, reason });
  }
}
