import type { Client } from "@temporalio/client";
import { type NativeConnection, Worker, type WorkerOptions } from "@temporalio/worker";
import { type Activities, createActivities, type DeskDeps } from "./activities.ts";
import type { Brief } from "./brief.ts";
import { Policy } from "./policy.ts";
import { type DocumentRef, type PacketInput, queues } from "./types.ts";

/** How long to rest when the usage limit is reached and does not say when it lifts. */
const REST_MS = 20 * 60_000;

/**
 * The workers that do Bid Desk's work on one task queue. How much of each kind runs at
 * once is the pacing against the account's usage limit, kept by Temporal.
 */
export async function startWorkers(options: {
  connection: NativeConnection;
  namespace?: string;
  taskQueue: string;
  deps: DeskDeps;
  workflows: Pick<WorkerOptions, "workflowBundle" | "workflowsPath">;
}): Promise<{ run(): Promise<void>; shutdown(): void }> {
  const activities: Activities = createActivities(options.deps);
  const queue = queues(options.taskQueue);
  const common = { connection: options.connection, namespace: options.namespace, activities };
  const workers = await Promise.all([
    Worker.create({
      ...common,
      ...options.workflows,
      taskQueue: queue.main,
      maxConcurrentActivityTaskExecutions: 3,
    }),
    Worker.create({ ...common, taskQueue: queue.small, maxConcurrentActivityTaskExecutions: 6 }),
  ]);
  return {
    async run() {
      await Promise.all(workers.map((worker) => worker.run()));
    },
    shutdown() {
      for (const worker of workers) worker.shutdown();
    },
  };
}

/**
 * One check of a solicitation with the documents known for it now. Waits for it and
 * returns the brief. The run ID names the check; using one again returns what it found.
 */
export async function checkSolicitation(
  { ledger, now = Date.now }: Pick<DeskDeps, "ledger" | "now">,
  client: Client,
  taskQueue: string,
  check: { runId: string; solicitationId: string; documents: DocumentRef[]; asOf?: string },
): Promise<Brief> {
  if (!ledger.run(check.runId)) {
    ledger.createRun({
      id: check.runId,
      question: check.solicitationId,
      deadlineMs: 0,
      createdMs: now(),
      version: 1,
    });
  }
  const asOf = check.asOf ?? new Date(now()).toDateString();
  const input: PacketInput = { ...check, asOf, restMs: REST_MS };
  const handle = await client.workflow.start("checkPacket", {
    taskQueue,
    workflowId: check.runId,
    args: [input],
    workflowIdConflictPolicy: "USE_EXISTING",
  });
  await handle.result();
  const brief = ledger.brief(check.runId);
  if (brief === undefined) throw new Error(`Check ${check.runId} left no brief.`);
  return JSON.parse(brief) as Brief;
}

/** The estimator's and manager's side of the desk: decisions, proposals and rules, on the same ledger. */
export function policyOn({ ledger, now }: Pick<DeskDeps, "ledger" | "now">): Policy {
  return new Policy(ledger, now);
}
