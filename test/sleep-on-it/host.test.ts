import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Host, startHost } from "../../apps/sleep-on-it/host/host.ts";
import type { AppState } from "../../apps/sleep-on-it/host/protocol.ts";
import { WORKFLOW_VERSION } from "../../apps/sleep-on-it/research/types.ts";
import { Store } from "../../apps/sleep-on-it/store/store.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const node = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"];

/** The whole app without its window: host, engine, the real worker, a fake OpenCode. */
async function app(
  options: { signedIn?: boolean; park?: boolean; prepare?: (dataDir: string) => void } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "sleep-on-it-host-"));
  const dataDir = join(root, "data");
  const fakeData = join(dataDir, "opencode", "data");
  mkdirSync(join(fakeData, "opencode"), { recursive: true });
  if (options.signedIn) writeFileSync(join(fakeData, "opencode", "auth.json"), signedIn);
  if (options.park) writeFileSync(join(fakeData, "fake.json"), JSON.stringify({ park: true }));
  options.prepare?.(dataDir);
  let latest: AppState | undefined;
  const opened: string[] = [];
  const exported: { name: string; markdown: string }[] = [];
  const notified: string[] = [];
  const host: Host = await startHost({
    dataDir,
    engine: {
      temporalBinary: here("../../vendor/temporal"),
      nodeBinary: process.execPath,
      workerArgs: [...node, here("../../apps/sleep-on-it/research/worker.ts")],
    },
    openCode: {
      command: process.execPath,
      leadingArgs: [...node, here("../fixtures/fake-opencode.ts")],
    },
    codex: {
      command: process.execPath,
      leadingArgs: [...node, here("../fixtures/fake-codex.ts")],
    },
    openExternal: (address) => void opened.push(address),
    exportReport: (report) => void exported.push(report),
    publish: (state) => {
      latest = state;
    },
    notify: (message) => void notified.push(message.title),
  });
  return {
    host,
    opened,
    exported,
    notified,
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

const signedIn = JSON.stringify({ openai: { type: "oauth", access: "good", accountId: "acct" } });

const ask = { type: "start", question: "Which heat pump should I buy?", mode: "nap" };

/** Asks the question, then says go without answering or changing what is covered. */
async function go(it: Awaited<ReturnType<typeof app>>): Promise<void> {
  await it.host.handle(ask);
  const asking = (await it.until((s) => s.run?.status === "asking", "the run to ask")).run;
  assert.ok(asking);
  await it.host.handle({
    type: "begin",
    runId: asking.id,
    answers: [],
    matters: asking.matters.map((matter) => matter.text),
  });
}

test("a question becomes a finished report with a receipt", async () => {
  const it = await app({ signedIn: true });
  try {
    assert.equal(it.host.state().connected, true);
    assert.equal(it.host.state().freeAccount, false);
    await go(it);
    assert.equal(it.host.active(), true);
    const state = await it.until((s) => s.run?.status === "done", "the run to finish");
    const run = state.run;
    assert.ok(run);
    assert.equal(run.reportIsFinal, true);
    assert.match(run.report ?? "", /The short answer/);
    assert.deepEqual(run.askedFor, ["A recommendation"]);
    assert.match(run.report ?? "", /## What you asked for\n### Recommendation\nIt is fine\./);
    const kinds: Record<string, number> = {};
    for (const step of run.steps) kinds[step.kind] = (kinds[step.kind] ?? 0) + 1;
    // Two parts, one page found for each, one claim on each page.
    assert.deepEqual(kinds, {
      brief: 2,
      plan: 1,
      find: 2,
      read: 2,
      check: 2,
      sift: 2,
      // Each part written up, then what the owner asked to be handed.
      write: 3,
      // Each section, the finding, the short answer and what was handed over.
      proof: 5,
      decide: 1,
      report: 1,
      // The two matters a full answer should cover, held against the report.
      cover: 2,
    });
    assert.equal(run.receipt.steps, 23);
    assert.deepEqual(
      run.matters.map((matter) => [matter.text, matter.coverage]),
      [
        ["Running costs", "settled"],
        ["Noise", "settled"],
      ],
    );
    assert.equal(run.receipt.searches, 4);
    // The same page served both parts: read twice, one source.
    assert.equal(run.receipt.sources, 1);
    assert.equal(run.receipt.claims, 2);
    assert.equal(run.receipt.supported, 2);
    assert.equal(run.receipt.costUsd, 0);
    assert.equal(it.host.active(), false);
    // Searches went through Codex; OpenCode read the pages and did the thinking, now
    // with what the owner asked for made and checked as well.
    const agents: Record<string, number> = {};
    for (const call of it.modelCalls()) {
      const agent = call.body.agent ?? "";
      agents[agent] = (agents[agent] ?? 0) + 1;
    }
    assert.deepEqual(agents, { reader: 2, thinker: 17 });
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
    await go(it);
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
      const run = { question: "Lost?", deadlineMs: 2, createdMs: 1, version: WORKFLOW_VERSION };
      store.createRun({ ...run, id: "lost-early" });
      store.createRun({ ...run, id: "lost-with-draft" });
      store.createRun({ ...run, id: "from-an-older-app", version: 1 });
      store.saveReport("lost-with-draft", "draft", "What I had.", 1);
      store.setRunStatus("lost-with-draft", "waiting", 1);
      store.close();
    },
  });
  try {
    await it.host.handle({ type: "show", runId: "lost-early" });
    assert.equal(it.host.state().run?.status, "failed");
    assert.equal(it.host.state().run?.failure, "interrupted");
    await it.host.handle({ type: "show", runId: "from-an-older-app" });
    assert.equal(it.host.state().run?.failure, "updated");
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
    await assert.rejects(it.host.handle({ type: "finish", runId: "r" }));
  } finally {
    await it.close();
  }
});

test("decisions are sent together: a changed one is followed up and the report rewritten", async () => {
  const it = await app({ signedIn: true, park: true });
  try {
    await go(it);
    const waiting = await it.until((s) => s.run?.status === "waiting", "the draft");
    const run = waiting.run;
    assert.ok(run);
    assert.equal(run.reportIsFinal, false);
    assert.equal(run.parked[0].answer, null);
    assert.equal(run.work, null);
    assert.equal(it.host.activity().needsYou, 1);
    assert.equal(it.host.activity().progress, null);

    await it.host.handle({
      type: "decide",
      runId: run.id,
      answers: [{ parkedId: run.parked[0].id, answer: "Gas" }],
    });
    assert.equal(it.host.state().run?.parked[0].answer, "Gas");
    assert.equal(it.host.state().run?.work, "rewriting");
    assert.equal(it.host.active(), true);
    assert.deepEqual(it.host.activity().needsYou, 0);
    const done = await it.until((s) => s.run?.status === "done", "the final report");
    assert.equal(done.run?.reportIsFinal, true);
    assert.match(done.run?.report ?? "", /Go with gas/);
    assert.equal(done.run?.work, null);
    // The owner is told within a second of the run finishing.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.deepEqual(it.notified, [
      "A draft is ready, and 1 decision needs you",
      "Your report is rewritten with your decisions",
    ]);
    assert.ok(done.run?.steps.some((step) => /^Searching: .*decided "Gas"/.test(step.label)));
  } finally {
    await it.close();
  }
});

test("a decision left alone goes ahead as assumed", async () => {
  const it = await app({ signedIn: true, park: true });
  try {
    await go(it);
    const waiting = await it.until((s) => s.run?.status === "waiting", "the draft");
    const run = waiting.run;
    assert.ok(run);
    await it.host.handle({ type: "decide", runId: run.id, answers: [] });
    const done = await it.until((s) => s.run?.status === "done", "the run to finish");
    assert.equal(done.run?.parked[0].answer, "Electric");
    assert.equal(done.run?.report, run.report);
    assert.equal(done.run?.reportIsFinal, true);
  } finally {
    await it.close();
  }
});

test("a decision answered in the owner's own words is taken as their answer", async () => {
  const it = await app({ signedIn: true, park: true });
  try {
    await go(it);
    const run = (await it.until((s) => s.run?.status === "waiting", "the draft")).run;
    assert.ok(run);
    await it.host.handle({
      type: "decide",
      runId: run.id,
      answers: [{ parkedId: run.parked[0].id, answer: "Wood pellets, as we have a store" }],
    });
    const done = await it.until((s) => s.run?.status === "done", "the final report");
    assert.equal(done.run?.parked[0].answer, "Wood pellets, as we have a store");
    assert.ok(
      done.run?.steps.some((step) => /decided "Wood pellets, as we have a store"/.test(step.label)),
    );
  } finally {
    await it.close();
  }
});

test("a free ChatGPT account is said to be one, so the owner can be warned before asking", async () => {
  const claims = { "https://api.openai.com/auth": { chatgpt_plan_type: "free" } };
  const access = `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
  const it = await app({
    prepare(dataDir) {
      writeFileSync(
        join(dataDir, "opencode", "data", "opencode", "auth.json"),
        JSON.stringify({ openai: { type: "oauth", access, accountId: "acct" } }),
      );
    },
  });
  try {
    assert.equal(it.host.state().connected, true);
    assert.equal(it.host.state().freeAccount, true);
  } finally {
    await it.close();
  }
});

test("a nap asks first too, and waits for the owner", async () => {
  const it = await app({ signedIn: true });
  try {
    await it.host.handle({ ...ask, question: "Which heat pump should I buy? Ask me first." });
    const asking = (await it.until((s) => s.run?.status === "asking", "the run to ask")).run;
    assert.ok(asking);
    assert.equal(asking.parked[0].question, "Ducted or ductless?");
    assert.ok((asking.askingUntilMs ?? 0) > Date.now() + 4 * 60_000);
    assert.ok(!asking.steps.some((step) => step.kind === "plan"));
  } finally {
    await it.close();
  }
});

test("an overnight question asks first; the owner answers, changes what is covered and says go", async () => {
  const it = await app({ signedIn: true });
  try {
    await it.host.handle({
      type: "start",
      question: "Which heat pump should I buy? Ask me first.",
      mode: "overnight",
    });
    const asking = (await it.until((s) => s.run?.status === "asking", "the run to ask")).run;
    assert.ok(asking);
    assert.ok((asking.askingUntilMs ?? 0) > Date.now());
    assert.deepEqual(
      asking.matters.map((matter) => matter.text),
      ["Running costs", "Noise"],
    );
    const [parked] = asking.parked;
    assert.equal(parked.question, "Ducted or ductless?");
    assert.ok(!asking.steps.some((step) => step.kind === "plan"));
    await it.host.handle({
      type: "begin",
      runId: asking.id,
      answers: [{ parkedId: parked.id, answer: "Ductless" }],
      matters: ["Noise", "Installers near me"],
    });
    const begun = (await it.until((s) => s.run?.status === "running", "the run to begin")).run;
    assert.ok(begun);
    assert.equal(begun.askingUntilMs, null);
    assert.equal(begun.parked[0].answer, "Ductless");
    assert.deepEqual(
      begun.matters.map((matter) => matter.text),
      ["Noise", "Installers near me"],
    );
    // Saying go twice, or after the start, changes nothing.
    await it.host.handle({ type: "begin", runId: asking.id, answers: [], matters: ["Other"] });
    assert.match(it.host.state().notice ?? "", /already started/);
    assert.equal(it.host.state().run?.matters.length, 2);
  } finally {
    await it.close();
  }
});

test("asked what it is doing after it has closed, the host answers that it is idle", async () => {
  const it = await app({ signedIn: true });
  await it.close();
  // The window's timer can fire once more between closing and quitting.
  assert.equal(it.host.active(), false);
  assert.deepEqual(it.host.activity(), { progress: null, needsYou: 0 });
  it.host.woke();
  // So can a click: it is dropped, not run against a record that has been closed.
  await it.host.handle({ type: "show", runId: null });
});

test("before the start, an answer typed in the owner's own words is taken", async () => {
  const it = await app({ signedIn: true });
  try {
    await it.host.handle({
      type: "start",
      question: "Which heat pump should I buy? Ask me first.",
      mode: "overnight",
    });
    const asking = (await it.until((s) => s.run?.status === "asking", "the run to ask")).run;
    assert.ok(asking);
    await it.host.handle({
      type: "begin",
      runId: asking.id,
      answers: [{ parkedId: asking.parked[0].id, answer: "Ducted upstairs only" }],
      matters: ["Noise"],
    });
    const begun = (await it.until((s) => s.run?.status === "running", "the run to begin")).run;
    assert.equal(begun?.parked[0].answer, "Ducted upstairs only");
  } finally {
    await it.close();
  }
});
