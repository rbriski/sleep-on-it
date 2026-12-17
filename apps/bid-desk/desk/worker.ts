// Bid Desk's worker process: runs the packet workflow and its steps. Started by the engine
// with real Node.
import { existsSync, statSync } from "node:fs";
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
const ledger = new Ledger(join(stack.dataDir, "bid-deck.sqlite"));
const files = join(stack.dataDir, "files");
const workers = await startWorkers({
  connection: await NativeConnection.connect({ address: stack.temporal.address }),
  namespace: stack.temporal.namespace,
  taskQueue: TASK_QUEUE,
  deps: {
    ledger,
    model: stack.model,
    fetch: async (url) => {
      const hash = /^attachment:([0-9a-f]{64})$/.exec(url)?.[1];
      if (!hash) return fetchFile(url, files);
      const path = join(files, hash);
      if (!existsSync(path)) return { ok: false, url, reason: "Attachment is missing" };
      return {
        ok: true,
        url,
        contentType: "application/pdf",
        path,
        sha256: hash,
        bytes: statSync(path).size,
      };
    },
  },
  workflows: existsSync(bundled)
    ? { workflowBundle: { codePath: bundled } }
    : { workflowsPath: fileURLToPath(new URL("./workflows.ts", import.meta.url)) },
});
await workers.run();
ledger.close();
