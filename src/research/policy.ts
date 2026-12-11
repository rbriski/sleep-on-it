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
      "2026-12-11, 209 labelled pairs (two labels corrected after a blind second read and an " +
      "independent review of 50): small said supported wrongly once in 96 (1.0%) and found 95 " +
      "of 101 supported pairs, after the prompt was told to refuse added qualifiers such as " +
      '"latest". Before that it was wrong 5 times in 104 (4.8%). Large, on the earlier prompt: ' +
      "1 in 100 and 99 of 101. Bar: under 5% wrong; fewer wrong matters more than fewer missed.",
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
    evidence:
      "2026-12-11, 21 parts and 3,045 checked claims of a real run: the first prompt " +
      "proposed 1 pair in 8 parts; the present, generous one proposed 140 pairs in 21. How " +
      "many contradictions it still passes over is not measured.",
  },
  comparer: {
    size: "small",
    evidence:
      "2026-12-11, the same 140 pairs: 58 called conflicts, 42 agreeing, 40 unrelated. Read " +
      "by their notes only, about one in six of the conflicts compared different products " +
      "or routes; the prompt now names that case. Not yet scored against labelled pairs " +
      "(npm run eval:compare writes them to evals/work for labelling).",
  },
};
