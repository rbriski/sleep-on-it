import {
  ActivityFailure,
  ApplicationFailure,
  condition,
  defineSignal,
  proxyActivities,
  setHandler,
} from "@temporalio/workflow";
import type { Activities } from "./activities.ts";
import { affordable, RESEARCH_SHARE, REWORK_SHARE } from "./budget.ts";
import type { ParkedRef, RunInput } from "./types.ts";

export const answerSignal = defineSignal<[{ id: string; answer: string }]>("answer");
/** Stop researching and write up what there is. */
export const stopSignal = defineSignal("stop");
/** Close the run with the assumptions it made, without waiting for more answers. */
export const finishSignal = defineSignal("finish");

const AT_ONCE = 3;
const MOST_TOPICS = 150;
const MOST_PARKED = 3;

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

/** Why a step failed for good, when the reason means no later step can succeed either. */
function fatalReason(error: unknown): string | undefined {
  const cause = error instanceof ActivityFailure ? error.cause : undefined;
  if (!(cause instanceof ApplicationFailure)) return undefined;
  if (cause.type === "out-of-credit" || cause.type === "not-signed-in") return cause.type;
  return undefined;
}

export async function researchRun(input: RunInput): Promise<void> {
  const { runId, budgetUsd } = input;
  let spent = 0;
  let dearest = 0;
  let sequence = 0;
  let stopped = false;
  let finish = false;
  const answers = new Map<string, string>();
  setHandler(answerSignal, ({ id, answer }) => void answers.set(id, answer));
  setHandler(stopSignal, () => {
    stopped = true;
  });
  setHandler(finishSignal, () => {
    finish = true;
  });

  const nextStep = () => `${runId}:s${++sequence}`;
  const charge = (costUsd: number) => {
    spent += costUsd;
    dearest = Math.max(dearest, costUsd);
  };
  const timeLeft = () => Date.now() < input.deadlineMs - input.reportMarginMs;

  const queue: string[] = [];
  const seen = new Set<string>();
  const enqueue = (topics: string[]) => {
    for (const topic of topics.map((t) => t.trim())) {
      const key = topic.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      queue.push(topic);
    }
  };

  /** One research step. A step that cannot be completed is dropped; the run goes on. */
  const investigate = async (topic: string, label?: string) => {
    const stepId = nextStep();
    try {
      charge((await model.investigate({ runId, stepId, topic, label })).costUsd);
    } catch (error) {
      if (!(error instanceof ActivityFailure)) throw error;
      await local.giveUp({ stepId });
      if (fatalReason(error)) throw error;
    }
  };

  try {
    const plan = await model.plan({ runId, stepId: nextStep() });
    charge(plan.costUsd);
    enqueue(plan.topics);

    const parked: ParkedRef[] = [];
    let investigated = 0;
    while (!stopped && timeLeft()) {
      if (queue.length === 0) {
        if (affordable(budgetUsd, RESEARCH_SHARE, spent, dearest, 1) === 0) break;
        const review = await model.reflect({
          runId,
          stepId: nextStep(),
          parkedLeft: MOST_PARKED - parked.length,
        });
        charge(review.costUsd);
        parked.push(...review.parked);
        enqueue(review.followUps);
        if (queue.length === 0) break;
        continue;
      }
      const wanted = Math.min(AT_ONCE, queue.length, MOST_TOPICS - investigated);
      const count = affordable(budgetUsd, RESEARCH_SHARE, spent, dearest, wanted);
      if (count === 0) break;
      investigated += count;
      await Promise.all(queue.splice(0, count).map((topic) => investigate(topic)));
    }

    charge((await writing.report({ runId, stepId: nextStep(), kind: "draft" })).costUsd);
    if (parked.length > 0) {
      await local.wait({ runId });
      await condition(() => finish || parked.every((p) => answers.has(p.id)), "7 days");
      const changed = parked.filter((p) => answers.has(p.id) && answers.get(p.id) !== p.assumption);
      const count = affordable(budgetUsd, REWORK_SHARE, spent, dearest, changed.length);
      await Promise.all(
        changed.slice(0, count).map((p) => {
          const answer = answers.get(p.id);
          return investigate(
            `The owner was asked "${p.question}" and decided: "${answer}". The research so far assumed "${p.assumption}". Find what changes because of this decision.`,
            `Following up on your decision: ${answer}`,
          );
        }),
      );
      if (changed.length > 0) {
        charge((await writing.report({ runId, stepId: nextStep(), kind: "final" })).costUsd);
      }
    }
    await local.finalize({ runId });
  } catch (error) {
    const reason = fatalReason(error) ?? (error instanceof Error ? error.message : "unknown");
    await local.fail({ runId, reason });
  }
}
