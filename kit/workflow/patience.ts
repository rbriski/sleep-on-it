import { sleep } from "@temporalio/workflow";
import { failureOf, liftsAt } from "./failures.ts";

/** Added to the time a usage limit says it lifts, so the retry does not arrive early. */
const SLACK_MS = 30_000;

/**
 * Runs a step, waiting out the account's usage limit as often as allowed. The wait is a
 * Temporal timer, so it survives the app closing and the computer sleeping. The account
 * sometimes says when the limit lifts; when it does not, the usual rest is taken.
 */
export async function patiently<T>(
  step: () => Promise<T>,
  options: {
    /** The rest taken when the account does not say when the limit lifts. */
    restMs: number;
    /** How many rests may be taken before the failure is passed on. */
    mostRests: number;
    /** Told of each rest before it is taken, to note it for the owner. */
    resting?: (minutes: number, rest: number) => Promise<void>;
  },
): Promise<T> {
  for (let rests = 0; ; rests++) {
    try {
      return await step();
    } catch (error) {
      if (failureOf(error) !== "usage-limit" || rests >= options.mostRests) throw error;
      const lifts = liftsAt(error);
      const wait =
        lifts === undefined ? options.restMs : Math.max(lifts - Date.now(), 0) + SLACK_MS;
      await options.resting?.(Math.max(1, Math.round(wait / 60_000)), rests + 1);
      await sleep(wait);
    }
  }
}
