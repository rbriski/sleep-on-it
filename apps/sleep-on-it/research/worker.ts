// The worker process: runs the research workflow and its steps. Started by the engine
// with real Node, never inside Electron.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NativeConnection, Worker } from "@temporalio/worker";
import { stackFromEnv } from "../../../kit/stack/worker.ts";
import { Store } from "../store/store.ts";
import { createActivities } from "./activities.ts";
import { queues, TASK_QUEUE } from "./types.ts";

const stack = stackFromEnv();

// The installed app has the workflow bundled beside this file. From source it is built
// from the TypeScript as the worker starts.
const bundled = fileURLToPath(new URL("./workflows.js", import.meta.url));
const store = new Store(join(stack.dataDir, "sleep-on-it.sqlite"));
const connection = await NativeConnection.connect({ address: stack.temporal.address });
const { model, pages, pdfs, usedPercent } = stack;
const activities = createActivities({ store, model, pages, pdfs, usedPercent });
const queue = queues(TASK_QUEUE);
const common = { connection, namespace: stack.temporal.namespace, activities };
// How much of each kind of work runs at once. This is the pacing against the account's
// usage limit, kept by Temporal and not by the run's own code.
const workers = await Promise.all([
  Worker.create({
    ...common,
    taskQueue: queue.main,
    maxConcurrentActivityTaskExecutions: 3,
    ...(existsSync(bundled)
      ? { workflowBundle: { codePath: bundled } }
      : { workflowsPath: fileURLToPath(new URL("./workflows.ts", import.meta.url)) }),
  }),
  Worker.create({ ...common, taskQueue: queue.small, maxConcurrentActivityTaskExecutions: 4 }),
  Worker.create({ ...common, taskQueue: queue.search, maxConcurrentActivityTaskExecutions: 2 }),
]);
await Promise.all(workers.map((worker) => worker.run()));
store.close();
