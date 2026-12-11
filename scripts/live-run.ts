// A whole real run without the window: the host, Temporal, the worker and OpenCode on
// your ChatGPT account. Prints each step as it happens, then the receipt and the report.
// Sign in first with `npm run live-check`; both use .data/app in the repo.
//
//   npm run live-run -- "Your question"
//   npm run live-run -- --overnight "Your question"
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startHost } from "../src/host/host.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const given = process.argv.slice(2);
// --overnight works until 6 in the morning at the latest, as the app's overnight choice does.
const mode = given.includes("--overnight") ? "overnight" : "nap";
const question =
  given.filter((word) => word !== "--overnight").join(" ") ||
  "Which heat pump should I buy for a 1,900 sq ft house in a cold climate, and what will it really cost to run?";
const dataDir = here("../.data/app");
mkdirSync(dataDir, { recursive: true });

const host = await startHost({
  dataDir,
  engine: {
    temporalBinary: here("../vendor/temporal"),
    nodeBinary: process.execPath,
    workerArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      here("../src/research/worker.ts"),
    ],
  },
  openCode: { command: here("../node_modules/opencode-ai/bin/opencode.exe") },
  codex: {
    command: here(
      "../node_modules/@openai/codex-linux-arm64/vendor/aarch64-unknown-linux-musl/bin/codex",
    ),
  },
  openExternal: () => {},
  exportReport: () => {},
  publish: () => {},
  notify: () => {},
  model: process.env.SLEEP_ON_IT_MODEL,
});
let stopping = false;
const stop = async (code: number) => {
  if (stopping) return;
  stopping = true;
  await host.close();
  process.exit(code);
};
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop(1));

if (!host.state().connected) {
  console.log("Not signed in. Run `npm run live-check` first.");
  await stop(1);
}
const started = Date.now();
const stamp = () => `${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s`;
await host.handle({ type: "start", question, mode });
console.log(`${stamp()}  Asked: ${question}`);

const seen = new Map<string, string>();
for (;;) {
  const run = host.state().run;
  if (!run) break;
  for (const step of run.steps) {
    const line = `${step.status === "done" ? "✓" : step.status === "failed" ? "×" : "…"} ${step.label}${step.attempts > 1 ? ` (try ${step.attempts})` : ""}`;
    if (seen.get(step.id) === line) continue;
    seen.set(step.id, line);
    console.log(`${stamp()}  ${line}`);
  }
  if (run.status !== "running") {
    console.log(`\n${stamp()}  Status: ${run.status}${run.failure ? ` (${run.failure})` : ""}`);
    console.log("Receipt:", JSON.stringify(run.receipt));
    for (const parked of run.parked) {
      console.log(
        `Decision: ${parked.question}\n  options: ${parked.options.join(" | ")}\n  assumed: ${parked.assumption}`,
      );
    }
    console.log(`\n${run.report ?? "(no report)"}`);
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
await stop(0);
