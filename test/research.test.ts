import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkflowBundle } from "@temporalio/worker";
import { ModelError } from "../src/providers/model.ts";
import { createActivities } from "../src/research/activities.ts";
import type { RunInput } from "../src/research/types.ts";
import { Store } from "../src/store/store.ts";
import { type FakeScript, fakeModel } from "./fixtures/fake-model.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
let env: TestWorkflowEnvironment;
let workflowBundle: WorkflowBundle;
let runs = 0;

before(async () => {
  env = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: "existing-path", path: here("../vendor/temporal") } },
  });
  workflowBundle = await bundleWorkflowCode({
    workflowsPath: here("../src/research/workflows.ts"),
    logger: { ...console, info() {}, debug() {}, trace() {}, log() {} } as never,
  });
});

after(() => env?.teardown());

async function until(condition: () => boolean, what: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Starts one run against a fake model and hands the test what it needs to steer it. */
async function start(script: FakeScript, input: Partial<RunInput> = {}) {
  const runId = `run-${++runs}`;
  const taskQueue = `queue-${runs}`;
  const store = new Store(":memory:");
  const deadlineMs = input.deadlineMs ?? Date.now() + 3_600_000;
  store.createRun({ id: runId, question: "Why?", deadlineMs, createdMs: Date.now() });
  const model = fakeModel(script);
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowBundle,
    activities: createActivities({ store, model: model.client }),
  });
  const running = worker.run();
  const handle = await env.client.workflow.start("researchRun", {
    taskQueue,
    workflowId: runId,
    args: [{ runId, deadlineMs, reportMarginMs: 0, restMs: 300, checks: 0, ...input }],
  });
  const status = () => store.run(runId)?.status;
  return {
    runId,
    store,
    model,
    handle,
    status,
    async finished() {
      await handle.result();
      worker.shutdown();
      await running;
    },
  };
}

test("a run plans, investigates, reviews and writes one report", async () => {
  const run = await start({});
  await run.finished();
  assert.equal(run.status(), "done");
  assert.deepEqual(
    run.store
      .steps(run.runId)
      .map((step) => step.kind)
      .sort(),
    ["investigate", "investigate", "investigate", "plan", "reflect", "report"],
  );
  assert.match(run.store.report(run.runId, "final") ?? "", /Report number 1/);
});

test("follow-ups are researched, and a repeated topic is not researched twice", async () => {
  const run = await start({
    topics: ["first"],
    review: (round) => (round === 1 ? { follow_ups: ["second", "First", "third"] } : {}),
  });
  await run.finished();
  assert.deepEqual(
    run.store
      .notes(run.runId)
      .map((note) => note.topic)
      .sort(),
    ["first", "second", "third"],
  );
  assert.equal(run.model.count("reflect"), 2);
});

test("research stops at the deadline and the report is still written", async () => {
  let next = 0;
  const started = Date.now();
  const run = await start(
    { review: () => ({ follow_ups: [`more ${++next}`] }), delayMs: 150 },
    { deadlineMs: started + 2500 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.ok(run.store.report(run.runId, "final"));
  assert.ok(Date.now() - started < 10_000);
  assert.ok(run.model.count("investigate") >= 3);
});

test("stop ends research early and the report is still written", async () => {
  let next = 0;
  const run = await start({ review: () => ({ follow_ups: [`more ${++next}`] }), delayMs: 100 });
  await until(() => run.model.count("investigate") >= 3, "some research");
  await run.handle.signal("stop");
  await run.finished();
  assert.equal(run.status(), "done");
  assert.ok(run.store.report(run.runId, "final"));
});

const park = {
  review: (round: number) =>
    round === 1
      ? {
          parked: [
            { question: "Gas or electric?", options: ["Gas", "Electric"], assumption: "Electric" },
          ],
        }
      : {},
};

test("a parked question leaves a draft and waits; agreeing with the assumption keeps the draft", async () => {
  const run = await start(park);
  await until(() => run.status() === "waiting", "the draft");
  const [parked] = run.store.parked(run.runId);
  assert.ok(run.store.report(run.runId, "draft"));
  assert.equal(run.store.report(run.runId, "final"), undefined);

  run.store.answerParked(parked.id, "Electric");
  await run.handle.signal("answer", { id: parked.id, answer: "Electric" });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("report"), 1);
  assert.equal(run.model.count("investigate"), 3);
  assert.equal(run.store.report(run.runId, "final"), run.store.report(run.runId, "draft"));
});

test("an answer that contradicts the assumption is followed up and the report rewritten", async () => {
  const run = await start(park);
  await until(() => run.status() === "waiting", "the draft");
  const [parked] = run.store.parked(run.runId);
  run.store.answerParked(parked.id, "Gas");
  await run.handle.signal("answer", { id: parked.id, answer: "Gas" });
  await run.finished();

  assert.equal(run.status(), "done");
  assert.equal(run.model.count("investigate"), 4);
  assert.match(run.store.notes(run.runId).at(-1)?.topic ?? "", /decided: "Gas"/);
  assert.match(run.store.report(run.runId, "final") ?? "", /Report number 2/);
  assert.match(run.model.calls.at(-1)?.prompt ?? "", /The owner decided: Gas/);
});

const limit = () => new ModelError("usage-limit", "You have hit your usage limit.");

test("a usage limit is waited out and the same step tried again", async () => {
  const run = await start({
    topics: ["only"],
    fail: (_request, call) => (call === 2 ? limit() : undefined),
  });
  await run.finished();
  assert.equal(run.status(), "done");
  const steps = run.store.steps(run.runId);
  assert.deepEqual(steps.map((step) => step.kind).sort(), [
    "investigate",
    "plan",
    "reflect",
    "report",
    "rest",
  ]);
  assert.match(steps.find((step) => step.kind === "rest")?.label ?? "", /usage limit/);
  assert.equal(steps.find((step) => step.kind === "investigate")?.attempts, 2);
  assert.equal(run.store.notes(run.runId).length, 1);
});

test("a usage limit that outlasts the deadline still ends in a report once it lifts", async () => {
  const started = Date.now();
  const run = await start(
    {
      topics: ["one", "two"],
      fail: (request) =>
        request.purpose !== "plan" && Date.now() - started < 2500 ? limit() : undefined,
    },
    { deadlineMs: started + 1500 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.store.notes(run.runId).length, 0);
  assert.ok(run.store.report(run.runId, "final"));
});

test("a lost sign-in fails the run with the reason and keeps the notes", async () => {
  const run = await start({
    topics: ["one", "two", "three"],
    fail: (_request, call) =>
      call > 3 ? new ModelError("not-signed-in", "ChatGPT did not accept the sign-in.") : undefined,
  });
  await run.finished();
  assert.equal(run.status(), "failed");
  assert.equal(run.store.run(run.runId)?.failure, "not-signed-in");
  assert.equal(run.store.notes(run.runId).length, 2);
});

const kinds = (run: Awaited<ReturnType<typeof start>>) =>
  run.store.steps(run.runId).map((step) => step.kind);

test("with time left, a finished review leads to double-checking instead of the report", async () => {
  const run = await start(
    { topics: ["first"], checks: (pass) => (pass === 1 ? ["Is the first claim right?"] : []) },
    { checks: 5 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  // Research, review, a checking pass that finds one claim, that claim researched and
  // reviewed, then a checking pass that finds nothing: time to write.
  assert.deepEqual(kinds(run), [
    "plan",
    "investigate",
    "reflect",
    "check",
    "investigate",
    "reflect",
    "check",
    "report",
  ]);
  const checked = run.store.steps(run.runId)[4];
  assert.equal(checked.label, "Double-checking: Is the first claim right?");
  assert.deepEqual(
    run.store.notes(run.runId).map((note) => note.topic),
    ["first", "Is the first claim right?"],
  );
});

test("a run is allowed only so many checking passes", async () => {
  let next = 0;
  const run = await start({ topics: ["first"], checks: () => [`claim ${++next}`] }, { checks: 2 });
  await run.finished();
  assert.equal(run.model.count("check"), 2);
  assert.equal(run.store.notes(run.runId).length, 3);
  assert.equal(kinds(run).at(-1), "report");
});

test("a checking pass that cannot be done does not cost the report", async () => {
  const run = await start(
    {
      topics: ["first"],
      fail: (request) =>
        request.purpose === "check"
          ? new ModelError("not-signed-in", "ChatGPT is not signed in.")
          : undefined,
    },
    { checks: 3 },
  );
  await run.finished();
  // A lost sign-in still fails the run; this shows the reason is passed on, not swallowed.
  assert.equal(run.status(), "failed");
  assert.equal(run.store.run(run.runId)?.failure, "not-signed-in");

  const limited = await start(
    {
      topics: ["first"],
      fail: (request) =>
        request.purpose === "check" ? new ModelError("usage-limit", "Limit reached.") : undefined,
    },
    { checks: 3, deadlineMs: Date.now() + 1500 },
  );
  await limited.finished();
  assert.equal(limited.status(), "done");
  assert.ok(limited.store.report(limited.runId, "final"));
});

test("checking stops after a round that settles nothing", async () => {
  let next = 0;
  const run = await start(
    { topics: ["first"], checks: () => [`claim ${++next}`], verdict: () => "unconfirmed" },
    { checks: 5 },
  );
  await run.finished();
  // One round found nothing it could confirm or contradict, so more rounds would only repeat it.
  assert.equal(run.model.count("check"), 1);
  assert.equal(run.store.notes(run.runId)[1].verdict, "unconfirmed");
  assert.equal(kinds(run).at(-1), "report");
});
