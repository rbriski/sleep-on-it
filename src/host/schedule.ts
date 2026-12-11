export type Mode = "nap" | "overnight";

export interface Schedule {
  deadlineMs: number;
  reportMarginMs: number;
  /** The most passes of double-checking the run may make with time to spare. */
  checks: number;
}

const MINUTE = 60_000;

/**
 * When the report must be ready, and how hard to look. A nap is 15 minutes with one pass
 * of double-checking; a night keeps checking until it finds nothing left to check.
 * Overnight means the next 7 in the morning, local time, that is at least an hour away.
 */
export function schedule(mode: Mode, nowMs: number): Schedule {
  if (mode === "nap")
    return { deadlineMs: nowMs + 15 * MINUTE, reportMarginMs: 2 * MINUTE, checks: 1 };
  const morning = new Date(nowMs);
  morning.setHours(7, 0, 0, 0);
  while (morning.getTime() - nowMs < 60 * MINUTE) morning.setDate(morning.getDate() + 1);
  return { deadlineMs: morning.getTime(), reportMarginMs: 10 * MINUTE, checks: 40 };
}
