/** Share of the cap that research may use. The rest is kept for writing the report. */
export const RESEARCH_SHARE = 0.8;
/** Share that research plus follow-ups on the owner's decisions may use. */
export const REWORK_SHARE = 0.9;

/**
 * How many of `wanted` steps may start now. The price of a step is not known until it
 * has run, so the dearest step seen so far stands in for the next one. The first step
 * always may run.
 */
export function affordable(
  capUsd: number,
  share: number,
  spentUsd: number,
  dearestStepUsd: number,
  wanted: number,
): number {
  const left = capUsd * share - spentUsd;
  if (left <= 0) return 0;
  if (dearestStepUsd <= 0) return wanted;
  return Math.max(0, Math.min(wanted, Math.floor(left / dearestStepUsd)));
}
