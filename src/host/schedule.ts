export type Mode = "nap" | "overnight";

export interface Schedule {
  deadlineMs: number;
  reportMarginMs: number;
  /** The most rounds of search, read and check for each part of the question. */
  rounds: number;
}

const MINUTE = 60_000;

/**
 * When the report must be ready, and how hard to look. A nap is 15 minutes and one round
 * of reading for each part of the question; a night goes back for what is missing.
 * Overnight means the next 6 in the morning, local time, that is at least an hour away.
 */
export function schedule(mode: Mode, nowMs: number): Schedule {
  if (mode === "nap")
    return { deadlineMs: nowMs + 15 * MINUTE, reportMarginMs: 2 * MINUTE, rounds: 1 };
  const morning = new Date(nowMs);
  morning.setHours(6, 0, 0, 0);
  while (morning.getTime() - nowMs < 60 * MINUTE) morning.setDate(morning.getDate() + 1);
  return { deadlineMs: morning.getTime(), reportMarginMs: 10 * MINUTE, rounds: 3 };
}
