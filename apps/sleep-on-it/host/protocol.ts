import { z } from "zod";
import type { Coverage, Parked, Receipt, RunStatus, StepKind, StepStatus } from "../store/store.ts";

/** Everything the screens can ask for. */
import type { Work } from "./activity.ts";
export const commandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("connect") }),
  z.strictObject({ type: z.literal("disconnect") }),
  z.strictObject({
    type: z.literal("start"),
    question: z.string().trim().min(3).max(4000),
    mode: z.enum(["nap", "overnight"]),
  }),
  z.strictObject({ type: z.literal("show"), runId: z.string().nullable() }),
  z.strictObject({ type: z.literal("stop"), runId: z.string() }),
  // The owner's decisions, sent together. One left out goes ahead as the run assumed.
  z.strictObject({
    type: z.literal("decide"),
    runId: z.string(),
    answers: z
      .array(z.strictObject({ parkedId: z.string(), answer: z.string().trim().min(1).max(500) }))
      .max(10),
  }),
  // Before the research starts: the answers the owner gave to what was asked first, and
  // what a full answer should cover as they left it. A question not answered waits for
  // the morning.
  z.strictObject({
    type: z.literal("begin"),
    runId: z.string(),
    answers: z
      .array(z.strictObject({ parkedId: z.string(), answer: z.string().trim().min(1).max(500) }))
      .max(10),
    matters: z.array(z.string().trim().min(1).max(300)).max(30),
  }),
  z.strictObject({ type: z.literal("export"), runId: z.string() }),
]);

export type Command = z.infer<typeof commandSchema>;

export interface RunSummary {
  id: string;
  question: string;
  status: RunStatus;
  createdMs: number;
}

export interface StepView {
  id: string;
  kind: StepKind;
  label: string;
  status: StepStatus;
  attempts: number;
  /** Why the latest attempt failed, while the step is unfinished. */
  error: string | null;
}

export interface GraphNode {
  title: string;
  status: "done" | "running" | "failed" | "waiting";
  kind: "step" | "rest" | "decision";
}

/** Steps that ran side by side, or one step alone. Each stage follows from the one before. */
export interface Stage {
  name: string;
  nodes: GraphNode[];
  /** How many steps the stage really has, when more than are drawn. */
  total?: number;
}

/** One clerk: a small job done by one model call that knows nothing of any other. */
export interface ClerkView {
  name: string;
  job: string;
  given: string;
  returns: string;
  /** Who or what holds its work to account during a run. */
  checkedBy: string;
  model: "small" | "large";
  /** What was measured to choose that model. */
  measured: string;
  /** How many jobs it did in the run shown; null when no run is shown. */
  jobs: number | null;
  /** What came of them, where the run's counts say. */
  outcome: string;
}

export interface RunView extends RunSummary {
  failure: string | null;
  /** Why the research ended before its time, if it did. */
  stoppedEarly: "allowance" | "limit" | null;
  deadlineMs: number;
  /** The steps under way or failed, and the latest finished ones. A night does thousands. */
  steps: StepView[];
  /** How many finished steps came before those listed. */
  earlierSteps: number;
  /** Every step, grouped for the drawing of the run. */
  stages: Stage[];
  parked: Parked[];
  /** What a full answer should cover, and how well the findings cover each so far. */
  matters: { text: string; coverage: Coverage | null }[];
  /** What the owner asked to be handed, as the run understood it. */
  askedFor: string[];
  /** While the run is asking before it starts: when it starts on its own. */
  askingUntilMs: number | null;
  /** The report in markdown: the final one when there is one, otherwise the draft. */
  report: string | null;
  reportIsFinal: boolean;
  receipt: Receipt;
  /** Each clerk, and what it did in this run. */
  clerks: ClerkView[];
  /** What the run is busy with right now, if anything. */
  work: Work | null;
  /** How far along that work is, between 0 and 1. */
  progress: number;
  /** The steps under way, in the words of the step log. */
  doing: string[];
}

/** Everything the screens show. Sent whole whenever it changes. */
export interface AppState {
  connected: boolean;
  /**
   * The account is a free one. A single question will probably use all or most of its
   * monthly allowance, so the owner is told before asking.
   */
  freeAccount: boolean;
  /** How much of the account's allowance is used, when ChatGPT says. */
  allowance: { usedPercent: number; resetAtMs: number } | null;
  signingIn: boolean;
  notice: string | null;
  runs: RunSummary[];
  run: RunView | null;
  /** The clerks and their jobs, for someone who has not asked anything yet. */
  clerks: ClerkView[];
}
