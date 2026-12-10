// The worker process: runs the research workflow and its steps. Started by the engine
// with real Node, never inside Electron.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NativeConnection, Worker } from "@temporalio/worker";
import { type ModelClient, ModelError } from "../providers/model.ts";
import { DEFAULT_MODEL, openRouter } from "../providers/openrouter.ts";
import { Store } from "../store/store.ts";
import { createActivities } from "./activities.ts";
import { TASK_QUEUE } from "./types.ts";

const env = process.env;
if (!env.SLEEP_ON_IT_DATA) throw new Error("SLEEP_ON_IT_DATA is not set.");

const signedOut: ModelClient = {
  async complete() {
    throw new ModelError("not-signed-in", "Sleep On It is not connected to OpenRouter.");
  },
};
const model = env.OPENROUTER_API_KEY
  ? openRouter({
      apiKey: env.OPENROUTER_API_KEY,
      model: env.SLEEP_ON_IT_MODEL || DEFAULT_MODEL,
      baseUrl: env.OPENROUTER_BASE_URL || undefined,
    })
  : signedOut;

const store = new Store(join(env.SLEEP_ON_IT_DATA, "sleep-on-it.sqlite"));
const connection = await NativeConnection.connect({ address: env.TEMPORAL_ADDRESS });
const worker = await Worker.create({
  connection,
  namespace: env.TEMPORAL_NAMESPACE,
  taskQueue: TASK_QUEUE,
  workflowsPath: fileURLToPath(new URL("./workflows.ts", import.meta.url)),
  activities: createActivities({ store, model }),
});
await worker.run();
store.close();
