import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Host, startHost } from "../src/host/host.ts";
import type { AppState } from "../src/host/protocol.ts";
import { Store } from "../src/store/store.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const node = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"];

/** The whole app without its window: host, engine, the real worker, a fake OpenCode. */
async function app(options: { signedIn?: boolean; prepare?: (dataDir: string) => void } = {}) {
  const root = await mkdtemp(join(tmpdir(), "sleep-on-it-host-"));
  const dataDir = join(root, "data");
  const fakeData = join(dataDir, "opencode", "data");
  mkdirSync(fakeData, { recursive: true });
  if (options.signedIn) writeFileSync(join(fakeData, "auth.json"), "{}");
  options.prepare?.(dataDir);
  let latest: AppState | undefined;
  const opened: string[] = [];
  const exported: { name: string; markdown: string }[] = [];
  const host: Host = await startHost({
    dataDir,
    engine: {
      temporalBinary: here("../vendor/temporal"),
      nodeBinary: process.execPath,
      workerArgs: [...node, here("../src/research/worker.ts")],
    },
    openCode: {
      command: process.execPath,
      leadingArgs: [...node, here("./fixtures/fake-opencode.ts")],
    },
    openExternal: (address) => void opened.push(address),
    exportReport: (report) => void exported.push(report),
    publish: (state) => {
      latest = state;
    },
  });
  return {
    host,
    opened,
    exported,
    latest: () => latest,
    modelCalls: () =>
      readFileSync(join(fakeData, "fake-calls.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { route: string; body: { agent?: string } })
        .filter((call) => call.route.startsWith("POST") && call.route.endsWith("/message")),
    async until(condition: (state: AppState) => boolean, what: string) {
      const deadline = Date.now() + 90_000;
      while (!condition(host.state())) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return host.state();
    },
    async close() {
      await host.close();
      await rm(root, { recursive: true });
    },
  };
}

const ask = { type: "start", question: "Which heat pump should I buy?", mode: "nap" };

test("a question becomes a finished report with a receipt", async () => {
  const it = await app({ signedIn: true });
  try {
    assert.equal(it.host.state().connected, true);
    await it.host.handle(ask);
    assert.equal(it.host.active(), true);
    const state = await it.until((s) => s.run?.status === "done", "the run to finish");
    const run = state.run;
    assert.ok(run);
    assert.equal(run.reportIsFinal, true);
    assert.match(run.report ?? "", /The short answer/);
    assert.deepEqual(run.steps.map((step) => step.kind).sort(), [
      "check",
      "investigate",
      "investigate",
      "plan",
      "reflect",
      "report",
    ]);
    assert.equal(run.receipt.steps, 6);
    assert.equal(run.receipt.searches, 4);
    assert.equal(run.receipt.sources, 2);
    assert.equal(run.receipt.costUsd, 0);
    assert.equal(it.host.active(), false);
    assert.deepEqual(
      it
        .modelCalls()
        .map((call) => call.body.agent)
        .sort(),
      ["researcher", "researcher", "thinker", "thinker", "thinker", "thinker"],
    );
    // The screens are sent the same state within a second.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.equal(it.latest()?.run?.status, "done");

    await it.host.handle({ type: "export", runId: run.id });
    assert.equal(it.exported[0].name, "Which-heat-pump-should-I-buy.md");
    assert.match(it.exported[0].markdown, /^# Which heat pump should I buy\?/);
  } finally {
    await it.close();
  }
});

test("without a sign-in a question is refused; signing in makes it work, signing out stops it", async () => {
  const it = await app();
  try {
    assert.equal(it.host.state().connected, false);
    await it.host.handle(ask);
    assert.equal(it.host.state().notice, "Sign in with ChatGPT first.");
    assert.deepEqual(it.host.state().runs, []);

    await it.host.handle({ type: "connect" });
    assert.deepEqual(it.opened, ["https://auth.example/chatgpt"]);
    assert.equal(it.host.state().connected, true);
    await it.host.handle(ask);
    await it.until((s) => s.run?.status === "done", "the run to finish");

    await it.host.handle({ type: "disconnect" });
    assert.equal(it.host.state().connected, false);
  } finally {
    await it.close();
  }
});

test("a run that Temporal no longer knows is closed at start-up", async () => {
  const it = await app({
    signedIn: true,
    prepare(dataDir) {
      const store = new Store(join(dataDir, "sleep-on-it.sqlite"));
      const run = { question: "Lost?", deadlineMs: 2, createdMs: 1 };
      store.createRun({ ...run, id: "lost-early" });
      store.createRun({ ...run, id: "lost-with-draft" });
      store.saveReport("lost-with-draft", "draft", "What I had.", 1);
      store.setRunStatus("lost-with-draft", "waiting", 1);
      store.close();
    },
  });
  try {
    await it.host.handle({ type: "show", runId: "lost-early" });
    assert.equal(it.host.state().run?.status, "failed");
    assert.equal(it.host.state().run?.failure, "interrupted");
    await it.host.handle({ type: "show", runId: "lost-with-draft" });
    assert.equal(it.host.state().run?.status, "done");
    assert.equal(it.host.state().run?.report, "What I had.");
    assert.equal(it.host.state().run?.reportIsFinal, true);
  } finally {
    await it.close();
  }
});

test("a malformed command is rejected", async () => {
  const it = await app({ signedIn: true });
  try {
    await assert.rejects(it.host.handle({ ...ask, question: "" }));
    await assert.rejects(it.host.handle({ ...ask, budgetUsd: 1 }));
    await assert.rejects(it.host.handle({ type: "launch-missiles" }));
  } finally {
    await it.close();
  }
});
