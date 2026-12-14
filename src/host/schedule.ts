export type Mode = "nap" | "overnight";

export interface Schedule {
  deadlineMs: number;
  reportMarginMs: number;
  /** The most rounds of search, read and check for each part of the question. */
  rounds: number;
  /** The most times the report is written, each after looking further into the last. */
  cycles: number;
  /** How long the run waits for the owner to answer its first questions before it starts. */
  briefMs: number;
}

const MINUTE = 60_000;
/** A bound, not a target: the morning ends a night long before this many. */
const MOST_CYCLES = 60;

/**
 * When the report must be ready, and how hard to look. A nap is 15 minutes and one round
 * of reading for each part of the question. A night goes back for what is missing, then
 * keeps looking into its own report and rewriting it until morning.
 * Overnight means the next 6 in the morning, local time, that is at least an hour away.
 */
export function schedule(mode: Mode, nowMs: number): Schedule {
  if (mode === "nap")
    return {
      deadlineMs: nowMs + 15 * MINUTE,
      reportMarginMs: 2 * MINUTE,
      rounds: 1,
      cycles: 1,
      // A nap is too short to wait: its questions come with the draft.
      briefMs: 0,
    };
  const morning = new Date(nowMs);
  morning.setHours(6, 0, 0, 0);
  while (morning.getTime() - nowMs < 60 * MINUTE) morning.setDate(morning.getDate() + 1);
  return {
    deadlineMs: morning.getTime(),
    reportMarginMs: 15 * MINUTE,
    rounds: 3,
    cycles: MOST_CYCLES,
    briefMs: 10 * MINUTE,
  };
}
