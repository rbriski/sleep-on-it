import type { ModelSize } from "../providers/model.ts";

/** A kind of small job, done by one model call with no memory of any other. */
export type Clerk =
  | "planner"
  | "searcher"
  | "reader"
  | "checker"
  | "gap-finder"
  | "sifter"
  | "comparer"
  | "writer"
  | "decider"
  | "director";

interface Row {
  size: ModelSize;
  /** What was measured, and when, to justify the size. Change the size only with a new run. */
  evidence: string;
}

/**
 * Which model does which job. The smaller model gets a job only where a scored run shows
 * it is good enough; `npm run eval` and `npm run eval:collect` produce the numbers.
 */
export const policy: Record<Clerk, Row> = {
  planner: { size: "large", evidence: "Not measured. One call per run." },
  searcher: {
    size: "small",
    evidence:
      "2026-12-10, two live searches through Codex: 8 real pages each in 20-36 s. Not scored " +
      "against the large model yet.",
  },
  reader: {
    size: "small",
    evidence:
      "2026-12-10, 47 pages: small gave 226 claims with 92% of quotes on the page, large 205 " +
      "with 100%. Quotes not on the page are dropped by code, so the small model's misses " +
      "cost claims, not accuracy. Whether its claims are as useful is not scored yet.",
  },
  checker: {
    size: "small",
    evidence:
      "2026-12-10, 209 labelled pairs: small said supported wrongly 3 times in 104 (2.9%) and " +
      "found 101 of 103 supported pairs; large 0 in 100 and 100 of 103. Bar: under 5% wrong.",
  },
  "gap-finder": { size: "large", evidence: "Not measured. A few calls per part of the question." },
  writer: { size: "large", evidence: "Not measured. The owner reads its words." },
  decider: { size: "large", evidence: "Not measured. One call per run." },
  director: {
    size: "large",
    evidence: "Not measured. One call each time the report is rewritten.",
  },
  sifter: {
    size: "large",
    evidence: "Not measured. One call per part, over all its checked claims.",
  },
  comparer: {
    size: "small",
    evidence:
      "Not measured. Same shape of job as the checker (two short texts, one verdict), which " +
      "the small model does with 2.9% wrong; score it before trusting the count of conflicts.",
  },
};
