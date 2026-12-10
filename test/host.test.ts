import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Host, startHost } from "../src/host/host.ts";
import type { AppState } from "../src/host/protocol.ts";
import { Store } from "../src/store/store.ts";
import { fakeOpenRouter } from "./fixtures/fake-openrouter.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
let server: Awaited<ReturnType<typeof fakeOpenRouter>>;
before(async () => {
  server = await fakeOpenRouter();
});
after(() => server.close());

/** The whole app without its window: host, engine, the real worker, a fake OpenRouter. */
async function app(options: { key?: string; prepare?: (dataDir: string) => void } = {}) {
  const root = await mkdtemp(join(tmpdir(), "sleep-on-it-host-"));
  const dataDir = join(root, "data");
  await mkdir(dataDir);
  options.prepare?.(dataDir);
  let key = options.key;
  let latest: AppState | undefined;
  const exported: { name: string; markdown: string }[] = [];
  const host: Host = await startHost({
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
    secrets: {
      load: () => key,
      save: (value) => {
        key = value;
      },
      clear: () => {
        key = undefined;
      },
    },
    // Plays the browser: approves at once and returns to the app's callback page.
    openExternal: async (address) => {
      const url = new URL(address);
      server.state.challenge = url.searchParams.get("code_challenge") ?? "";
      const callback = url.searchParams.get("callback_url");
      await fetch(`${callback}?code=the-code&state=${url.searchParams.get("state")}`);
    },
    exportReport: (report) => void exported.push(report),
    publish: (state) => {
      latest = state;
    },
    openRouterBaseUrl: server.baseUrl,
  });
  return {
    host,
    exported,
    savedKey: () => key,
    latest: () => latest,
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

const ask = { type: "start", question: "Which heat pump should I buy?", mode: "nap", budgetUsd: 1 };

test("a question becomes a finished report with a receipt", async () => {
  const it = await app({ key: "sk-or-test" });
  try {
    await it.host.handle(ask);
    assert.equal(it.host.active(), true);
    const state = await it.until((s) => s.run?.status === "done", "the run to finish");
    const run = state.run;
    assert.ok(run);
    assert.equal(run.reportIsFinal, true);
    assert.match(run.report ?? "", /The short answer/);
    assert.deepEqual(run.steps.map((step) => step.kind).sort(), [
      "investigate",
      "investigate",
      "plan",
      "reflect",
      "report",
    ]);
    assert.equal(run.receipt.steps, 5);
    assert.equal(run.receipt.searches, 4);
    assert.equal(run.receipt.sources, 2);
    assert.ok(Math.abs(run.receipt.costUsd - 5 * 0.0123) < 1e-9);
    assert.equal(state.keyRemainingUsd, 3.5);
    assert.equal(it.host.active(), false);
    assert.deepEqual(
      state.runs.map((r) => r.status),
      ["done"],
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

test("without a key a question is refused, and connecting makes it work", async () => {
  const it = await app();
  try {
    await it.host.handle(ask);
    assert.equal(it.host.state().notice, "Connect OpenRouter first.");
    assert.deepEqual(it.host.state().runs, []);

    await it.host.handle({ type: "connect" });
    assert.equal(it.host.state().connected, true);
    assert.equal(it.savedKey(), "sk-or-fake");
    await it.host.handle(ask);
    await it.until((s) => s.run?.status === "done", "the run to finish");
    assert.ok(server.seen.some((call) => call.authorization === "Bearer sk-or-fake"));

    await it.host.handle({ type: "disconnect" });
    assert.equal(it.host.state().connected, false);
    assert.equal(it.savedKey(), undefined);
  } finally {
    await it.close();
  }
});

test("a run that Temporal no longer knows is closed at start-up", async () => {
  const it = await app({
    key: "sk-or-test",
    prepare(dataDir) {
      const store = new Store(join(dataDir, "sleep-on-it.sqlite"));
      const run = { question: "Lost?", budgetUsd: 1, deadlineMs: 2, createdMs: 1 };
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
  const it = await app({ key: "sk-or-test" });
  try {
    await assert.rejects(
      it.host.handle({ type: "start", question: "", mode: "nap", budgetUsd: 1 }),
    );
    await assert.rejects(it.host.handle({ ...ask, budgetUsd: 1000 }));
    await assert.rejects(it.host.handle({ type: "launch-missiles" }));
  } finally {
    await it.close();
  }
});
