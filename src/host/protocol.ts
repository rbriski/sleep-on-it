import { z } from "zod";
import type { Parked, Receipt, RunStatus, StepKind, StepStatus } from "../store/store.ts";

export const MIN_BUDGET_USD = 0.25;
export const MAX_BUDGET_USD = 25;

/** Everything the screens can ask for. */
export const commandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("connect") }),
  z.strictObject({ type: z.literal("disconnect") }),
  z.strictObject({
    type: z.literal("start"),
    question: z.string().trim().min(3).max(4000),
    mode: z.enum(["nap", "overnight"]),
    budgetUsd: z.number().min(MIN_BUDGET_USD).max(MAX_BUDGET_USD),
  }),
  z.strictObject({ type: z.literal("show"), runId: z.string().nullable() }),
  z.strictObject({ type: z.literal("stop"), runId: z.string() }),
  z.strictObject({
    type: z.literal("answer"),
    runId: z.string(),
    parkedId: z.string(),
    answer: z.string().trim().min(1).max(500),
  }),
  z.strictObject({ type: z.literal("finish"), runId: z.string() }),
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
}

export interface RunView extends RunSummary {
  failure: string | null;
  budgetUsd: number;
  deadlineMs: number;
  steps: StepView[];
  parked: Parked[];
  /** The report in markdown: the final one when there is one, otherwise the draft. */
  report: string | null;
  reportIsFinal: boolean;
  receipt: Receipt;
}

/** Everything the screens show. Sent whole whenever it changes. */
export interface AppState {
  connected: boolean;
  signingIn: boolean;
  /** What is left of the spend limit on the OpenRouter key, when it has one. */
  keyRemainingUsd: number | null;
  notice: string | null;
  runs: RunSummary[];
  run: RunView | null;
}
