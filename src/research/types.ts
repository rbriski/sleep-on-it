export const TASK_QUEUE = "sleep-on-it";

/**
 * The queues a run's work is spread over. Each has its own limit on how much runs at
 * once, which is how the run is paced against the ChatGPT account's usage limit.
 */
export const queues = (base: string) => ({
  /** Workflows, and the jobs given to the large model. */
  main: base,
  /** Reading and checking: many small jobs. */
  small: `${base}-small`,
  /** Web searches. */
  search: `${base}-search`,
});

/**
 * Raised whenever the research workflow changes shape. A run started by an older version
 * cannot be continued by this one, so the app closes such runs when it starts.
 */
export const WORKFLOW_VERSION = 2;

export interface RunInput {
  runId: string;
  /** When the report must be ready, as a wall-clock time. */
  deadlineMs: number;
  /** How long before the deadline research stops, to leave time for writing. */
  reportMarginMs: number;
  /** How long to wait before trying again after the account's usage limit is reached. */
  restMs: number;
  /** The most rounds of search, read and check for each part of the question. */
  rounds: number;
}

export interface PartInput extends RunInput {
  subId: string;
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
