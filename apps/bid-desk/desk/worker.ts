// Bid Desk's worker process: runs the packet workflow and its steps. Started by the engine
// with real Node.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NativeConnection } from "@temporalio/worker";
import { fetchFile } from "../../../kit/files/files.ts";
import { stackFromEnv } from "../../../kit/stack/worker.ts";
import { startWorkers } from "./desk.ts";
import { Ledger } from "./ledger.ts";
import { TASK_QUEUE } from "./types.ts";

const stack = stackFromEnv();
const bundled = fileURLToPath(new URL("./workflows.js", import.meta.url));
const ledger = new Ledger(join(stack.dataDir, "bid-desk.sqlite"));
const files = join(stack.dataDir, "files");
const workers = await startWorkers({
  connection: await NativeConnection.connect({ address: stack.temporal.address }),
  namespace: stack.temporal.namespace,
  taskQueue: TASK_QUEUE,
  deps: { ledger, model: stack.model, fetch: (url) => fetchFile(url, files) },
  workflows: existsSync(bundled)
    ? { workflowBundle: { codePath: bundled } }
    : { workflowsPath: fileURLToPath(new URL("./workflows.ts", import.meta.url)) },
});
await workers.run();
ledger.close();
