// The worker process: runs the research workflow and its steps. Started by the engine
// with real Node, never inside Electron.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NativeConnection, Worker } from "@temporalio/worker";
import type { ModelClient } from "../providers/model.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../providers/opencode.ts";
import { Store } from "../store/store.ts";
import { createActivities } from "./activities.ts";
import { TASK_QUEUE } from "./types.ts";

const env = process.env;
if (!env.SLEEP_ON_IT_DATA) throw new Error("SLEEP_ON_IT_DATA is not set.");

const model: ModelClient = openCode({
  server: {
    url: env.OPENCODE_URL ?? "",
    password: env.OPENCODE_PASSWORD ?? "",
    directory: env.OPENCODE_DIRECTORY ?? "",
  },
  model: env.SLEEP_ON_IT_MODEL || DEFAULT_MODEL,
  // A model the owner chose is used as it is; only the default has a stand-in.
  fallback: env.SLEEP_ON_IT_MODEL ? undefined : FALLBACK_MODEL,
});

// The installed app has the workflow bundled beside this file. From source it is built
// from the TypeScript as the worker starts.
const bundled = fileURLToPath(new URL("./workflows.js", import.meta.url));
const store = new Store(join(env.SLEEP_ON_IT_DATA, "sleep-on-it.sqlite"));
const connection = await NativeConnection.connect({ address: env.TEMPORAL_ADDRESS });
const worker = await Worker.create({
  connection,
  namespace: env.TEMPORAL_NAMESPACE,
  taskQueue: TASK_QUEUE,
  ...(existsSync(bundled)
    ? { workflowBundle: { codePath: bundled } }
    : { workflowsPath: fileURLToPath(new URL("./workflows.ts", import.meta.url)) }),
  activities: createActivities({ store, model }),
});
await worker.run();
store.close();
