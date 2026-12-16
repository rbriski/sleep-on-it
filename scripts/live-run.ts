// A whole real run without the window: the host, Temporal, the worker and OpenCode on
// your ChatGPT account. Prints each step as it happens, then the receipt and the report.
// Sign in first with `npm run live-check`; both use .data/app in the repo.
//
//   npm run live-run -- "Your question"
//   npm run live-run -- --overnight "Your question"
//   npm run live-run -- --overnight --stop-after 90 "Your question"
//   npm run live-run -- --answer "where|region=Leeds" --answer "budget=About 2,000" "Your question"
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startHost } from "../apps/sleep-on-it/host/host.ts";
import { USAGE_URL } from "../kit/model/usage.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const given = process.argv.slice(2);
// --overnight works until 6 in the morning at the latest, as the app's overnight choice does.
const mode = given.includes("--overnight") ? "overnight" : "nap";
// --stop-after 90 asks the run to stop after that many minutes, as the Stop button does.
const stopAt = given.indexOf("--stop-after");
const stopAfterMs = stopAt >= 0 ? Number(given[stopAt + 1]) * 60_000 : Number.POSITIVE_INFINITY;
// --answer "pattern=answer" answers, in those words, any first question the pattern matches.
const answerAt = given.flatMap((word, index) => (word === "--answer" ? [index] : []));
const replies = answerAt.map((index) => {
  const [pattern, ...rest] = (given[index + 1] ?? "").split("=");
  return { pattern: new RegExp(pattern, "i"), answer: rest.join("=") };
});
const flagged = new Set([stopAt, stopAt + 1, ...answerAt, ...answerAt.map((index) => index + 1)]);
const question =
  given.filter((word, index) => word !== "--overnight" && !flagged.has(index)).join(" ") ||
  "Which heat pump should I buy for a 1,900 sq ft house in a cold climate, and what will it really cost to run?";
// SLEEP_ON_IT_ACCOUNT=free uses the sign-in and database in .data/free.
const dataDir = here(`../.data/${process.env.SLEEP_ON_IT_ACCOUNT ?? "app"}`);
mkdirSync(dataDir, { recursive: true });

const host = await startHost({
  dataDir,
  usageUrl: USAGE_URL,
  engine: {
    temporalBinary: here("../vendor/temporal"),
    nodeBinary: process.execPath,
    workerArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      here("../apps/sleep-on-it/research/worker.ts"),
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
// An earlier run left unfinished would carry on beside this one: have it write up and end.
for (const earlier of host.state().runs) {
  if (earlier.status !== "running" && earlier.status !== "asking") continue;
  console.log(`Stopping an unfinished earlier run: ${earlier.id}`);
  await host.handle({ type: "stop", runId: earlier.id });
}
const started = Date.now();
const stamp = () => `${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s`;
await host.handle({ type: "start", question, mode });
console.log(`${stamp()}  Asked: ${question}`);

const seen = new Map<string, string>();
let asked = false;
for (;;) {
  const run = host.state().run;
  if (!run) break;
  if (!asked && Date.now() - started > stopAfterMs) {
    asked = true;
    console.log(`${stamp()}  Asking the run to stop and write up`);
    await host.handle({ type: "stop", runId: run.id });
  }
  for (const step of run.steps) {
    const line = `${step.status === "done" ? "✓" : step.status === "failed" ? "×" : "…"} ${step.label}${step.attempts > 1 ? ` (try ${step.attempts})` : ""}${step.error ? ` [${step.error}]` : ""}`;
    if (seen.get(step.id) === line) continue;
    seen.set(step.id, line);
    console.log(`${stamp()}  ${line}`);
  }
  if (run.status === "asking") {
    // As if the owner looked it over, answered what --answer covers and pressed start.
    console.log(`${stamp()}  Asked before starting:`);
    const answers = run.parked.flatMap((parked) => {
      const reply = replies.find(({ pattern }) => pattern.test(parked.question));
      console.log(`        ? ${parked.question} [${parked.options.join(" | ")}]`);
      console.log(
        `          ${reply ? `answered: ${reply.answer}` : `assumed: ${parked.assumption}`}`,
      );
      return reply ? [{ parkedId: parked.id, answer: reply.answer }] : [];
    });
    for (const item of run.askedFor) console.log(`        > ${item}`);
    for (const matter of run.matters) console.log(`        - ${matter.text}`);
    await host.handle({
      type: "begin",
      runId: run.id,
      answers,
      matters: run.matters.map((matter) => matter.text),
    });
    continue;
  }
  if (run.status !== "running") {
    console.log(`\n${stamp()}  Status: ${run.status}${run.failure ? ` (${run.failure})` : ""}`);
    const { cycles, ...receipt } = run.receipt;
    console.log("Receipt:", JSON.stringify(receipt));
    // Totals each time the report was written: what each further look added.
    for (const cycle of cycles) {
      console.log(
        `Report ${cycle.n} at ${Math.round((cycle.atMs - run.receipt.startedMs) / 60_000)} min: ${cycle.parts} parts, ${cycle.pagesRead} pages read, ${cycle.supported} claims standing, ${cycle.findings} findings, ${cycle.wellBacked} backed by two or more sites`,
      );
    }
    for (const parked of run.parked) {
      console.log(
        `Decision: ${parked.question}\n  options: ${parked.options.join(" | ")}\n  assumed: ${parked.assumption}`,
      );
    }
    for (const matter of run.matters) console.log(`Matter (${matter.coverage}): ${matter.text}`);
    console.log(`\n${run.report ?? "(no report)"}`);
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
await stop(0);
