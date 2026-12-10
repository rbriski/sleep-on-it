import { proxyActivities, sleep } from "@temporalio/workflow";
import type * as activities from "./toy-activities.ts";

const { mark } = proxyActivities<typeof activities>({ startToCloseTimeout: "30 seconds" });

/** Two steps with a timer between them, so a test can interrupt the run in the middle. */
export async function toy(directory: string): Promise<string> {
  await mark(directory, "first");
  await sleep("4 seconds");
  await mark(directory, "second");
  return "done";
}
