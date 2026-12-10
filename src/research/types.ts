export const TASK_QUEUE = "sleep-on-it";

export interface RunInput {
  runId: string;
  budgetUsd: number;
  /** When the report must be ready, as a wall-clock time. */
  deadlineMs: number;
  /** How long before the deadline research stops, to leave time for writing. */
  reportMarginMs: number;
}

/** A judgment call left for the owner, as much of it as the workflow needs to keep. */
export interface ParkedRef {
  id: string;
  question: string;
  assumption: string;
}

export interface StepCost {
  costUsd: number;
}
