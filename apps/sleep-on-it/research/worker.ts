// The worker process: runs the research workflow and its steps. Started by the engine
// with real Node, never inside Electron.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NativeConnection, Worker } from "@temporalio/worker";
import { codexSearch, searchingWith } from "../../../kit/model/codex.ts";
import type { ModelClient } from "../../../kit/model/model.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../../../kit/model/opencode.ts";
import { allowance } from "../../../kit/model/usage.ts";
import { browserPages } from "../../../kit/web/browser.ts";
import { pdfPage } from "../../../kit/web/pdf.ts";
import { Store } from "../store/store.ts";
import { createActivities } from "./activities.ts";
import { queues, TASK_QUEUE } from "./types.ts";

const env = process.env;
if (!env.SLEEP_ON_IT_DATA) throw new Error("SLEEP_ON_IT_DATA is not set.");

// A model the owner chose does every job as it is. Otherwise small jobs go to the smaller
// model, which also stands in for the usual one on an account that is refused it.
const chosen = env.SLEEP_ON_IT_MODEL;
const thinking = openCode({
  server: {
    url: env.OPENCODE_URL ?? "",
    password: env.OPENCODE_PASSWORD ?? "",
    directory: env.OPENCODE_DIRECTORY ?? "",
  },
  model: chosen || DEFAULT_MODEL,
  small: chosen ? undefined : FALLBACK_MODEL,
  fallback: chosen ? undefined : FALLBACK_MODEL,
});
// Web searches go through Codex: OpenCode's own search is a free shared service.
const model: ModelClient = searchingWith(
  thinking,
  codexSearch({
    command: env.CODEX_COMMAND ?? "",
    leadingArgs: JSON.parse(env.CODEX_LEADING_ARGS ?? "[]") as string[],
    home: env.CODEX_HOME ?? join(env.SLEEP_ON_IT_DATA, "codex"),
    signIn: env.OPENCODE_SIGN_IN ?? "",
    model: chosen || FALLBACK_MODEL,
  }),
);

// The installed app has the workflow bundled beside this file. From source it is built
// from the TypeScript as the worker starts.
const bundled = fileURLToPath(new URL("./workflows.js", import.meta.url));
const store = new Store(join(env.SLEEP_ON_IT_DATA, "sleep-on-it.sqlite"));
const connection = await NativeConnection.connect({ address: env.TEMPORAL_ADDRESS });
// Inside the app, pages are read through its own browser window.
const pages = env.PAGE_SERVICE_URL
  ? browserPages({ url: env.PAGE_SERVICE_URL, token: env.PAGE_SERVICE_TOKEN ?? "" })
  : undefined;
// Where there is an address to ask, the run keeps to its share of the account's allowance.
const usageUrl = env.USAGE_URL;
const usedPercent = usageUrl
  ? async () => (await allowance(usageUrl, env.OPENCODE_SIGN_IN ?? ""))?.usedPercent
  : undefined;
const activities = createActivities({ store, model, pages, pdfs: pdfPage, usedPercent });
const queue = queues(TASK_QUEUE);
const common = { connection, namespace: env.TEMPORAL_NAMESPACE, activities };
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
