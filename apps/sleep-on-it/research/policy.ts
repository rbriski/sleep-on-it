import type { ModelSize } from "../../../kit/model/model.ts";
import type { StepKind } from "../store/store.ts";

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
      "or routes; the prompt now names that case. 2026-12-16, 364 pairs from two runs " +
      "labelled blind by a frontier model (ten disagreements read by hand, two or three " +
      "of them arguable): it agreed with the label on 245 (67%). Of 88 it called " +
      "conflicts the labels call 29 conflicts, 34 unrelated and 25 agreeing; it found 29 " +
      "of 37 labelled conflicts. It calls a conflict too readily; not yet fixed.",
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

/** One clerk's job, as a person watching would want it explained. */
interface Duty {
  name: string;
  /** What it does, in one sentence. */
  job: string;
  given: string;
  returns: string;
  /** Who or what holds its work to account during a run. */
  checkedBy: string;
  /** The kinds of step that are this clerk's jobs. */
  steps: StepKind[];
}

/** The clerks in the order the work flows through them. */
export const duties: [Clerk, Duty][] = [
  [
    "briefer",
    {
      name: "Briefer",
      job: "Before any research, works out what a full answer should cover and what to ask you first.",
      given: "Your question, and nothing else",
      returns: "10 to 18 matters to cover, what you asked to be handed, and up to 5 questions",
      checkedBy:
        "You. The list and the questions are shown to you before the research starts, and you can change them.",
      steps: ["brief"],
    },
  ],
  [
    "planner",
    {
      name: "Planner",
      job: "Splits the question into parts that can each be researched on their own.",
      given: "Your question and your answers",
      returns: "4 to 8 parts",
      checkedBy:
        "Code. Every matter the Briefer listed must be taken up by a part; one the plan leaves out gets a part of its own.",
      steps: ["plan"],
    },
  ],
  [
    "searcher",
    {
      name: "Searcher",
      job: "Searches the web for pages worth reading on one part.",
      given: "One part of the question, or one search to make",
      returns: "Up to 8 page addresses",
      checkedBy:
        "Code. Only addresses the search really returned are kept, and no page is read twice.",
      steps: ["find"],
    },
  ],
  [
    "reader",
    {
      name: "Reader",
      job: "Reads one page for one part and notes what it says.",
      given: "One page and one part of the question",
      returns: "Up to 8 claims, each with the exact words on the page it rests on",
      checkedBy:
        "Code drops any claim whose quoted words are not on the page. The Checker then judges each one left.",
      steps: ["read"],
    },
  ],
  [
    "checker",
    {
      name: "Checker",
      job: "Decides whether a quote really says what a claim says it does.",
      given: "One claim and the quote behind it",
      returns: "Supported, or not",
      checkedBy:
        "A scored test: 209 pairs labelled by hand, and it must wrongly pass fewer than 5 in 100.",
      steps: ["check"],
    },
  ],
  [
    "gap-finder",
    {
      name: "Gap-finder",
      job: "Looks at what one part has found so far and says what is still missing.",
      given: "One part and its checked claims",
      returns: "Up to 3 new searches, or none",
      checkedBy: "Code. A round that adds nothing new ends the part.",
      steps: ["gap"],
    },
  ],
  [
    "sifter",
    {
      name: "Sifter",
      job: "Picks out claims that might contradict each other.",
      given: "The checked claims of one part",
      returns: "Up to 12 pairs worth comparing",
      checkedBy: "The Comparer, which judges every pair the Sifter proposes.",
      steps: ["sift"],
    },
  ],
  [
    "comparer",
    {
      name: "Comparer",
      job: "Decides whether two claims from different pages really disagree.",
      given: "Two claims, from different pages",
      returns: "Conflict, agree or unrelated, with a note saying why",
      checkedBy:
        "A scored test on 364 labelled pairs, which it does not pass yet: of 88 it called conflicts, the labels agree on 29. It found 29 of the 37 real ones.",
      steps: ["compare"],
    },
  ],
  [
    "writer",
    {
      name: "Writer",
      job: "Writes up each part, and then the report, from checked claims only.",
      given: "The checked claims and the contradictions found",
      returns: "A section with every fact cited; then the short answer and up to 80 findings",
      checkedBy:
        "The Proofreader. A passage that fails goes back to the Writer once, and is cut if it fails again.",
      steps: ["write", "report"],
    },
  ],
  [
    "coverer",
    {
      name: "Coverer",
      job: "Holds one thing a full answer should cover against what was found.",
      given: "One matter and the report's findings",
      returns: "Settled, thin or missing",
      checkedBy:
        "Not scored against labels. Two models given the same 18 matters agreed on 14 or 15.",
      steps: ["cover"],
    },
  ],
  [
    "director",
    {
      name: "Director",
      job: "Reads the draft and says what to look into next.",
      given: "The findings and the parts researched so far",
      returns: "Up to 6 new parts to research",
      checkedBy: "Code. Three looks in a row that add nothing end the night.",
      steps: ["next"],
    },
  ],
  [
    "decider",
    {
      name: "Decider",
      job: "Finds the choices only you can make.",
      given: "Every section written",
      returns: "Up to 3 decisions, each with the answer it assumed meanwhile",
      checkedBy: "You. Each decision waits for you, with the assumption the report was written on.",
      steps: ["decide"],
    },
  ],
  [
    "proofreader",
    {
      name: "Proofreader",
      job: "Checks each written passage against what its sources actually said.",
      given: "One passage and the checked claims of the pages it cites",
      returns: "Backed, unbacked, or no fact to check",
      checkedBy:
        "A scored test on 101 labelled passages: it caught 10 of 14 unbacked ones and wrongly flagged 4 of 87.",
      steps: ["proof"],
    },
  ],
];
