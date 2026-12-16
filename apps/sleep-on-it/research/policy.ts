import type { ModelSize } from "../../../kit/model/model.ts";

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
  | "director"
  | "proofreader"
  | "briefer"
  | "coverer";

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
  planner: {
    size: "large",
    evidence:
      "2026-12-11, both models given the same job from stored runs, judged blind: large better in 4 of 5 plans (one clearly). Small dropped details the owner " +
      "gave, such as the birthday and the ages.",
  },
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
  "gap-finder": {
    size: "large",
    evidence:
      "2026-12-11, both models given the same job from stored runs, judged blind: large better in 5 of 5 (two clearly). Small's searches were broader and " +
      "repeated what the claims already covered.",
  },
  writer: {
    size: "large",
    evidence:
      "2026-12-11, both models given the same job from stored runs, judged blind: large better in 4 of 5 sections (two clearly). Small stated things no claim " +
      "backed 14 times against large's 10, including invented budget ranges. It also " +
      "writes the report: there large was better in 3 of 3 (two clearly), and small cited " +
      "links it was not given.",
  },
  decider: {
    size: "large",
    evidence:
      "2026-12-11, both models given the same job from stored runs, judged blind: large " +
      "better in 2 of 3 by a model judge and 3 of 3 by a person. A person also picked large " +
      "in all 5 report and section pairs shown, matching the model judge on each.",
  },
  director: {
    size: "large",
    evidence:
      "2026-12-11, both models given the same job from stored runs, judged blind: large " +
      "better in 2 of 3 (both clearly). Small asked again for parts already researched.",
  },
  sifter: {
    size: "large",
    evidence:
      "2026-12-11, 21 parts and 3,045 checked claims of a real run: the first prompt " +
      "proposed 1 pair in 8 parts; the present, generous one proposed 140 pairs in 21. How " +
      "many contradictions it still passes over is not measured. Same day, same run, one " +
      "try each: large's 135 pairs led to 51 conflicts, small's 132 pairs to 33, of which 24 " +
      "were the same ones.",
  },
  comparer: {
    size: "small",
    evidence:
      "2026-12-11, the same 140 pairs: 58 called conflicts, 42 agreeing, 40 unrelated. Read " +
      "by their notes only, about one in six of the conflicts compared different products " +
      "or routes; the prompt now names that case. Not yet scored against labelled pairs " +
      "(npm run eval:compare writes them to evals/work for labelling).",
  },
  proofreader: {
    size: "large",
    evidence:
      "2026-12-11, 101 passages of ten real sections, labelled blind by a third model: large " +
      "caught 10 of 14 unbacked passages and wrongly flagged 4 of 87 (two of those 4 were " +
      "real faults the labels missed); small caught 11 and wrongly flagged 9, with reasons " +
      "that often did not match the passage, and took twice as long. npm run eval:proof.",
  },
  briefer: {
    size: "large",
    evidence:
      "2026-12-14, one trial on a real question: from the question alone the large model " +
      "named 18 matters, among them the weather and crowds a night of research had left " +
      "thin. Not scored against the small model.",
  },
  coverer: {
    size: "small",
    evidence:
      "2026-12-14, 18 matters held twice by each model against a real 40-finding report: " +
      "small and large gave the same verdict on 14 or 15 of 18, and each agreed with its own " +
      "second try on 16 or 17. Both call most compound matters thin. Not scored against labels.",
  },
};
