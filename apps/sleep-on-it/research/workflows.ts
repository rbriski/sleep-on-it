import {
  ActivityFailure,
  ApplicationFailure,
  CancellationScope,
  condition,
  defineSignal,
  isCancellation,
  proxyActivities,
  setHandler,
  sleep,
  startChild,
  workflowInfo,
} from "@temporalio/workflow";
import { failureOf, liftsAt } from "../../../kit/workflow/failures.ts";
import type { Activities } from "./activities.ts";
import { type ParkedRef, type PartInput, queues, type RunInput } from "./types.ts";

export const answerSignal = defineSignal<[{ id: string; answer: string }]>("answer");
/** The owner has looked over the questions asked before the start, and says go. */
export const beginSignal = defineSignal<[{ answers: { id: string; answer: string }[] }]>("begin");
/** Stop researching and write up what there is. */
export const stopSignal = defineSignal("stop");

const MOST_PARKED = 3;
/** The most questions put to the owner before the research starts. */
const MOST_ASKS = 5;
/** How many times writing may wait out a usage limit before the run gives up. */
const MOST_WRITING_RESTS = 30;
/** Added to the time a usage limit says it lifts, so the retry does not arrive early. */
const SLACK_MS = 30_000;
/**
 * A limit that lifts after the morning is not waited for, unless the wait is this short:
 * the report is worth a little lateness, not a month's.
 */
const LONGEST_WAIT_MS = 30 * 60_000;
/** The most of the account's allowance one run may use, in percent of the window. */
const SHARE = 20;
/** Research stops when the account's allowance is this far used, whoever used it. */
const CEILING = 90;
/** How long the research into a decision the owner changed may take. */
const DECISION_WORK_MS = 30 * 60_000;

// A sleeping computer uses up one attempt per sleep: the step times out while the lid is
// closed and is tried again on waking. Model and network errors use the rest.
const retry = {
  initialInterval: "5 seconds",
  maximumInterval: "1 minute",
  maximumAttempts: 20,
} as const;

/** The steps, each sent to the queue that paces its kind of work. */
function steps() {
  const queue = queues(workflowInfo().taskQueue);
  // A step that stops reporting in (the computer slept, the worker died) is tried again
  // without waiting out its whole time limit.
  const watched = { retry, heartbeatTimeout: "40 seconds" } as const;
  return {
    large: proxyActivities<Activities>({ startToCloseTimeout: "12 minutes", ...watched }),
    small: proxyActivities<Activities>({
      taskQueue: queue.small,
      startToCloseTimeout: "6 minutes",
      ...watched,
    }),
    search: proxyActivities<Activities>({
      taskQueue: queue.search,
      startToCloseTimeout: "6 minutes",
      ...watched,
    }),
    local: proxyActivities<Activities>({ startToCloseTimeout: "30 seconds" }),
  };
}

/**
 * What a run and each of its parts share: the clock, the stop signal, and waiting out
 * the account's usage limit. The wait is a Temporal timer, so it survives the app
 * closing and the computer sleeping.
 */
function pacing(input: RunInput, scope: string) {
  const { local } = steps();
  let stopped = false;
  let rests = 0;
  setHandler(stopSignal, () => {
    stopped = true;
  });
  /** The usage limit will not lift in time: nothing more can be researched tonight. */
  let spent = false;
  const limit = input.deadlineMs - input.reportMarginMs;
  const researching = () => !stopped && !spent && Date.now() < limit;
  async function patiently<T>(step: () => Promise<T>, mayRest: () => boolean): Promise<T> {
    for (;;) {
      try {
        return await step();
      } catch (error) {
        if (failureOf(error) !== "usage-limit" || !mayRest()) throw error;
        // Wait as long as the account says, or the usual rest when it does not say.
        const lifts = liftsAt(error);
        const wait =
          lifts === undefined ? input.restMs : Math.max(lifts - Date.now(), 0) + SLACK_MS;
        const stepId = `${scope}:rest${++rests}`;
        if (
          lifts !== undefined &&
          Date.now() + wait > Math.max(limit, Date.now() + LONGEST_WAIT_MS)
        ) {
          if (!spent) await local.rest({ runId: input.runId, stepId, minutes: 0, spent: true });
          spent = true;
          throw error;
        }
        const minutes = Math.max(1, Math.round(wait / 60_000));
        await local.rest({ runId: input.runId, stepId, minutes });
        await sleep(wait);
      }
    }
  }
  /**
   * Looks at how much of the account's allowance is used and ends the research when this
   * run has had its share, so one question cannot use up the owner's week or month.
   */
  async function budget(): Promise<void> {
    if (spent || stopped) return;
    const { used, byRun } = await local.allowance({ runId: input.runId });
    if (used === null || byRun === null || (byRun < SHARE && used < CEILING)) return;
    if (!spent) await local.capped({ runId: input.runId, stepId: `${scope}:capped` });
    spent = true;
  }
  /** A step the run can do without. If it cannot be completed it is dropped. */
  async function optional<T>(
    stepId: string,
    step: () => Promise<T>,
    mayRest: () => boolean = researching,
  ): Promise<T | undefined> {
    try {
      return await patiently(step, mayRest);
    } catch (error) {
      // Called off because the run was stopped or the morning came: not a failed step.
      if (isCancellation(error)) throw error;
      if (!(error instanceof ActivityFailure)) throw error;
      await local.giveUp({ stepId });
      // Without a sign-in nothing else will work either.
      if (failureOf(error) === "not-signed-in") {
        throw ApplicationFailure.nonRetryable("ChatGPT is not signed in.", "not-signed-in");
      }
      return undefined;
    }
  }
  return { researching, patiently, optional, budget, stopped: () => stopped };
}

/**
 * One part of the question: search, read every new page, check every claim, then ask
 * what is still missing, for a bounded number of rounds. Code decides what runs next;
 * each job's ID names its input, so no job is ever issued twice.
 */
export async function partRun(input: PartInput): Promise<void> {
  const { runId, subId } = input;
  const { large, small, search, local } = steps();
  const { researching, optional, patiently, budget, stopped } = pacing(input, subId);
  const searched: string[] = [];
  let next: (string | undefined)[] = [undefined];

  // When the owner says stop, or the morning comes, the jobs still waiting their turn are
  // called off at once and the part is written up from what it has. Jobs already under
  // way finish on their own and are kept.
  const work = new CancellationScope();
  let over = false;
  const watch = condition(
    () => stopped() || over,
    Math.max(1, input.deadlineMs - input.reportMarginMs - Date.now()),
  ).then(() => {
    if (!over) work.cancel();
  });
  try {
    await work.run(async () => {
      for (let round = 1; round <= input.rounds && next.length > 0; round++) {
        await budget();
        if (!researching()) break;
        const found = await Promise.all(
          next.map((query, index) => {
            const stepId = `${subId}:find:r${round}.${index + 1}`;
            return optional(stepId, () => search.find({ runId, stepId, subId, search: query }));
          }),
        );
        const pageIds = found.flatMap((result) => result?.pageIds ?? []);
        const read = await Promise.all(
          pageIds.map((pageId) => {
            const stepId = `read:${pageId}`;
            return optional(stepId, () => small.read({ runId, stepId, pageId }));
          }),
        );
        // A page that would not load gets one more try; many sites refuse only now and then.
        const again = await Promise.all(
          pageIds
            .filter((_, index) => read[index]?.failed)
            .map((pageId) => {
              const stepId = `read:${pageId}:again`;
              return optional(stepId, () => small.read({ runId, stepId, pageId }));
            }),
        );
        const claimIds = [...read, ...again].flatMap((result) => result?.claimIds ?? []);
        const checked = await Promise.all(
          claimIds.map((claimId) => {
            const stepId = `check:${claimId}`;
            return optional(stepId, () => small.check({ runId, stepId, claimId }));
          }),
        );
        // A broad opening question can miss every source. Give the gap finder one
        // chance to split it up. Later dry rounds and rejected claims still stop.
        const emptyStart = round === 1 && pageIds.length === 0;
        if (!emptyStart && !checked.some((result) => result?.supported)) break;
        if (round === input.rounds || !researching()) break;
        const stepId = `${subId}:gap:r${round}`;
        const gaps = await optional(stepId, () => large.gap({ runId, stepId, subId, searched }));
        const searches = gaps?.searches ?? [];
        searched.push(...searches);
        next = searches;
      }

      // Before writing up: do any of the checked claims contradict each other?
      if (researching()) {
        const siftId = `${subId}:sift`;
        const sifted = await optional(siftId, () => large.sift({ runId, stepId: siftId, subId }));
        await Promise.all(
          (sifted?.pairs ?? []).map(({ a, b }) => {
            const stepId = `compare:${a}|${b}`;
            return optional(stepId, () => large.compare({ runId, stepId, a, b }));
          }),
        );
      }
    });
  } catch (error) {
    if (!isCancellation(error)) throw error;
  } finally {
    over = true;
    await watch;
  }

  let rests = 0;
  const mayWait = () => ++rests <= MOST_WRITING_RESTS;
  const writing = <T>(step: () => Promise<T>) => patiently(step, mayWait);
  const stepId = `${subId}:write`;
  await writing(() => large.write({ runId, stepId, subId }));

  // What was written is checked passage by passage against the claims it cites. What
  // does not hold up is rewritten once, checked again, and taken out if it still fails.
  // A check that cannot be made leaves its passage as it is.
  const proofread = async (pass: number) => {
    const { ids } = await local.split({ runId, subId, pass });
    const verdicts = await Promise.all(
      ids.map((passageId) => {
        const proofId = `${passageId}:proof`;
        return optional(proofId, () => large.proof({ runId, stepId: proofId, passageId }), mayWait);
      }),
    );
    return verdicts.filter((verdict) => verdict?.unbacked).length;
  };
  if ((await proofread(1)) === 0) return;
  const mendId = `${subId}:mend`;
  await optional(mendId, () => large.mend({ runId, stepId: mendId, subId }), mayWait);
  if ((await proofread(2)) > 0) await local.trim({ runId, subId, pass: 2 });
}

/** Looks at the report in a row that add nothing before the run stops looking. */
const MOST_DRY_LOOKS = 3;

export async function researchRun(input: RunInput): Promise<void> {
  const { runId } = input;
  const { large, small, local } = steps();
  const { researching, patiently, optional, budget, stopped } = pacing(input, runId);
  const answers = new Map<string, string>();
  setHandler(answerSignal, ({ id, answer }) => void answers.set(id, answer));
  let begun = false;
  setHandler(beginSignal, ({ answers: given }) => {
    for (const { id, answer } of given) answers.set(id, answer);
    begun = true;
  });

  /** Researches parts of the question side by side, each as its own workflow. */
  const research = async (subIds: string[], bounds: RunInput = input, heedStop = true) => {
    const parts = await Promise.all(
      subIds.map((subId) =>
        startChild(partRun, { workflowId: subId, args: [{ ...bounds, subId }] }),
      ),
    );
    // A stop asked of the run is passed on to every part still at work.
    let done = false;
    const passOn = condition(() => (heedStop && stopped()) || done).then(async () => {
      if (!done) await Promise.all(parts.map((part) => part.signal(stopSignal).catch(() => {})));
    });
    try {
      await Promise.all(parts.map((part) => part.result()));
    } finally {
      done = true;
      await passOn;
    }
  };

  let writingRests = 0;
  const mayWait = () => ++writingRests <= MOST_WRITING_RESTS;
  const writing = <T>(step: () => Promise<T>) => patiently(step, mayWait);

  try {
    // The first reading is where this run's share of the allowance is counted from.
    await budget();
    // Before any research: what a full answer should cover, and what to ask the owner
    // first. The run can do without either.
    const mattersId = `${runId}:brief:matters`;
    const askId = `${runId}:brief:ask`;
    const [, asked] = await Promise.all([
      optional(mattersId, () => large.matters({ runId, stepId: mattersId })),
      optional(askId, () => large.clarify({ runId, stepId: askId, most: MOST_ASKS })),
    ]);
    if (input.briefMs > 0 && researching()) {
      // The owner may answer, change what is to be covered, and say go. If they do not
      // come, the run starts on its own and their questions wait for the morning.
      await local.ask({ runId, untilMs: Date.now() + input.briefMs });
      await condition(() => begun || stopped(), input.briefMs);
      await local.begin({ runId });
    }
    /** Asked before the start and not answered then: decisions for the morning. */
    const unanswered = (asked?.parked ?? []).filter((p) => !answers.has(p.id));
    const planId = `${runId}:plan`;
    const { subIds } = await patiently(() => large.plan({ runId, stepId: planId }), researching);
    await research(subIds);

    const decideId = `${runId}:decide`;
    let parked: ParkedRef[] = unanswered;
    try {
      const decided = await patiently(
        () =>
          large.decide({
            runId,
            stepId: decideId,
            parkedLeft: Math.max(0, MOST_PARKED - unanswered.length),
          }),
        researching,
      );
      parked = [...unanswered, ...decided.parked];
    } catch (error) {
      // Decisions are extra. Without them the report states what it assumed.
      if (!(error instanceof ActivityFailure) || failureOf(error) === "not-signed-in") throw error;
      await local.giveUp({ stepId: decideId });
    }

    let cycle = 1;
    /** Writes the report, checks each finding against the pages it names, and saves it. */
    const report = async (stepId: string, kind: "draft" | "final") => {
      const written = await writing(() => large.report({ runId, stepId, kind, cycle }));
      /** The passages among these that the Proofreader found unbacked. */
      const failing = async (passageIds: string[]) => {
        const verdicts = await Promise.all(
          passageIds.map((passageId) => {
            const proofId = `${passageId}:proof`;
            return optional(
              proofId,
              () => large.proof({ runId, stepId: proofId, passageId }),
              mayWait,
            );
          }),
        );
        return passageIds.filter((_, index) => verdicts[index]?.unbacked);
      };
      // A finding that does not hold up is rewritten once to what its pages say and
      // checked again; publishing leaves out any that still fails.
      const amended = await Promise.all(
        (await failing(written.passageIds)).map((passageId) => {
          const amendId = `${passageId}:amend`;
          return optional(
            amendId,
            () => large.amend({ runId, stepId: amendId, passageId, cycle }),
            mayWait,
          );
        }),
      );
      await failing(amended.flatMap((one) => one?.passageId ?? []));
      // The short answer must rest on the findings that are left.
      if ((await failing([written.answerId])).length > 0) {
        const answerId = `${written.answerId}:again`;
        await optional(answerId, () => large.reanswer({ runId, stepId: answerId, cycle }), mayWait);
      }
      // What the owner asked to be handed is made from the findings that are left, and
      // made once more if it says something they do not.
      for (const again of [false, true]) {
        const deliverId = `${stepId}:deliver${again ? ":again" : ""}`;
        const made = await optional(
          deliverId,
          () => large.deliver({ runId, stepId: deliverId, cycle, again }),
          mayWait,
        );
        if (!made?.passageId || (await failing([made.passageId])).length === 0) break;
      }
      return local.publish({ runId, kind, cycle });
    };
    /** A draft, then each matter not yet settled held against it. */
    const draft = async () => {
      const written = await report(`${runId}:report:c${cycle}`, "draft");
      const { matterIds } = await local.unsettled({ runId });
      await Promise.all(
        matterIds.map((matterId) => {
          const stepId = `${matterId}:cover:c${cycle}`;
          return optional(stepId, () => small.cover({ runId, stepId, matterId }), mayWait);
        }),
      );
      return written;
    };
    let standing = (await draft()).supported;
    /**
     * A rewriting of a report that already exists. If it keeps failing, the step is shown
     * as failed and the report before it stands; only a lost sign-in still ends the run.
     */
    const kept = async <T>(stepId: string, rewrite: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await rewrite();
      } catch (error) {
        if (!(error instanceof ActivityFailure) || failureOf(error) === "not-signed-in") {
          throw error;
        }
        await local.giveUp({ stepId });
        return undefined;
      }
    };

    // With the night not over, the run reads its own report, researches what it does not
    // cover and what would found it better, turn about, and writes it again. It goes on
    // until morning, or until several looks in a row add nothing.
    /** The parts that work out an answer the owner might give, by decision and answer. */
    const workedOut = new Map<string, string>();
    let dry = 0;
    while (cycle < input.cycles && dry < MOST_DRY_LOOKS) {
      await budget();
      if (!researching()) break;
      cycle += 1;
      const added: string[] = [];
      if (cycle === 2 && parked.length > 0) {
        const { branches } = await local.branches({ runId });
        for (const branch of branches) {
          workedOut.set(`${branch.parkedId}\n${branch.option}`, branch.subId);
          added.push(branch.subId);
        }
      }
      const nextId = `${runId}:next:c${cycle}`;
      const aim = cycle % 2 === 0 ? "wider" : "deeper";
      const directed = await optional(nextId, () =>
        large.direct({ runId, stepId: nextId, cycle, aim }),
      );
      added.push(...(directed?.subIds ?? []));
      if (added.length === 0) {
        dry += 1;
        continue;
      }
      await research(added);
      const rewritten = await kept(`${runId}:report:c${cycle}`, draft);
      // The report could not be written again: the one before it stands, and the night's
      // looking ends here, since nothing more found could reach the owner.
      if (!rewritten) break;
      dry = rewritten.supported === standing ? dry + 1 : 0;
      standing = rewritten.supported;
    }

    if (parked.length > 0) {
      await local.wait({ runId });
      await condition(() => parked.every((p) => answers.has(p.id)), "7 days");
      const changed = parked.filter((p) => answers.has(p.id) && answers.get(p.id) !== p.assumption);
      if (changed.length > 0) {
        // A decision already worked out overnight needs no more research.
        const fresh = changed.filter((p) => !workedOut.has(`${p.id}\n${answers.get(p.id)}`));
        const added = await Promise.all(
          fresh.map(async (p, index) => {
            const subId = `${runId}:d${index + 1}`;
            const text = `The owner was asked "${p.question}" and decided "${answers.get(p.id)}", where the research had assumed "${p.assumption}". What changes because of this decision?`;
            await local.addPart({ runId, subId, text, pass: cycle + 1 });
            return subId;
          }),
        );
        // The owner has answered, usually after the night's deadline and sometimes after
        // stopping the run: this work gets a clock of its own.
        if (added.length > 0) {
          const deadlineMs = Date.now() + DECISION_WORK_MS + input.reportMarginMs;
          await research(added, { ...input, deadlineMs }, false);
        }
        cycle += 1;
        const stepId = `${runId}:report:final`;
        await kept(stepId, () => report(stepId, "final"));
      }
    }
    await local.finalize({ runId });
  } catch (error) {
    const reason = failureOf(error) ?? (error instanceof Error ? error.message : "unknown");
    await local.fail({ runId, reason });
  }
}
