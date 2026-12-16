import { ActivityFailure, ApplicationFailure, ChildWorkflowFailure } from "@temporalio/workflow";

/** The reason a step or a part of the run failed for good, when it gave one. */
export function failureOf(error: unknown): string | undefined {
  const cause =
    error instanceof ActivityFailure || error instanceof ChildWorkflowFailure ? error.cause : error;
  return cause instanceof ApplicationFailure ? (cause.type ?? undefined) : undefined;
}

/** When the usage limit behind this failure lifts, if the account said. */
export function liftsAt(error: unknown): number | undefined {
  const cause =
    error instanceof ActivityFailure || error instanceof ChildWorkflowFailure ? error.cause : error;
  const [at] = cause instanceof ApplicationFailure ? (cause.details ?? []) : [];
  return typeof at === "number" ? at : undefined;
}
