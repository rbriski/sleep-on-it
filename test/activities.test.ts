import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelError } from "../src/providers/model.ts";
import { createActivities } from "../src/research/activities.ts";
import { Store } from "../src/store/store.ts";
import { type FakeScript, fakeModel } from "./fixtures/fake-model.ts";

function setup(script: FakeScript = {}) {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1000 });
  const model = fakeModel(script);
  return { store, model, activities: createActivities({ store, model: model.client }) };
}

test("a step that already finished is not paid for again", async () => {
  const { store, model, activities } = setup();
  const args = { runId: "r", stepId: "r:s1", topic: "heat pumps" };
  const first = await activities.investigate(args);
  const second = await activities.investigate(args);
  assert.equal(model.count("investigate"), 1);
  assert.deepEqual(second, first);
  assert.equal(store.notes("r").length, 1);
  assert.equal(store.notes("r")[0].summary, "The short version.");
  assert.equal(store.notes("r")[0].body, "What I found.");
});

test("an attempt that was paid for and then failed still counts toward the cost", async () => {
  let failed = false;
  const { activities, model } = setup({
    topics: ["one"],
    cost: { plan: 0.04 },
  });
  const complete = model.client.complete;
  model.client.complete = async (request) => {
    const reply = await complete(request);
    if (failed) return reply;
    failed = true;
    return { ...reply, text: "Sorry, no JSON today." };
  };
  const args = { runId: "r", stepId: "r:s1" };
  await assert.rejects(activities.plan(args), /JSON/);
  const result = await activities.plan(args);
  assert.deepEqual(result.topics, ["one"]);
  assert.ok(Math.abs(result.costUsd - 0.08) < 1e-9);
});

test("a usage limit is reported at once, for the run to wait out", async () => {
  const { activities } = setup({
    fail: () => new ModelError("usage-limit", "You have hit your usage limit."),
  });
  await assert.rejects(activities.plan({ runId: "r", stepId: "r:s1" }), (error: Error) => {
    assert.equal((error as { nonRetryable?: boolean }).nonRetryable, true);
    assert.equal((error as { type?: string }).type, "usage-limit");
    return true;
  });
});

test("a review parks at most the allowed number of questions and fixes a bad assumption", async () => {
  const question = { question: "Which?", options: ["A", "B"], assumption: "neither" };
  const { store, activities } = setup({ review: () => ({ parked: [question, question] }) });
  const result = await activities.reflect({ runId: "r", stepId: "r:s2", parkedLeft: 1 });
  assert.equal(result.parked.length, 1);
  assert.equal(result.parked[0].assumption, "A");
  assert.equal(store.parked("r").length, 1);
});

test("finalize lets the draft stand when no final report was written", async () => {
  const { store, activities } = setup();
  await activities.report({ runId: "r", stepId: "r:s3", kind: "draft" });
  await activities.finalize({ runId: "r" });
  assert.equal(store.report("r", "final"), store.report("r", "draft"));
  assert.equal(store.run("r")?.status, "done");
});

test("a failed attempt leaves its reason on the step", async () => {
  const { activities, store } = setup({
    fail: () => new ModelError("temporary", "The model runtime refused a request (500): Nope."),
  });
  await assert.rejects(activities.plan({ runId: "r", stepId: "plan" }));
  assert.equal(store.step("plan")?.error, "The model runtime refused a request (500): Nope.");
});

test("a step that fails the same way four times is stopped for good", async () => {
  const { activities, store } = setup({
    fail: () => new ModelError("temporary", "The model runtime refused a request (500): Nope."),
  });
  const attempt = () =>
    activities.plan({ runId: "r", stepId: "plan" }).then(
      () => undefined,
      (error: { nonRetryable?: boolean; type?: string }) => error,
    );
  for (let tries = 1; tries <= 3; tries++) assert.ok(!(await attempt())?.nonRetryable);
  const last = await attempt();
  assert.equal(last?.nonRetryable, true);
  assert.equal(last?.type, "keeps-failing");
  assert.equal(store.step("plan")?.attempts, 4);
});

test("failures that differ are not counted together", async () => {
  let call = 0;
  const { activities } = setup({
    fail: () => new ModelError("temporary", `Fault number ${++call}`),
  });
  for (let tries = 1; tries <= 6; tries++) {
    const error = await activities.plan({ runId: "r", stepId: "plan" }).then(
      () => undefined,
      (failure: { nonRetryable?: boolean }) => failure,
    );
    assert.ok(!error?.nonRetryable);
  }
});

test("a checking pass asks for at most six claims to verify", async () => {
  const { activities } = setup({ checks: () => ["a", "b", "c", "d", "e", "f", "g", "h"] });
  const result = await activities.check({ runId: "r", stepId: "check" });
  assert.deepEqual(result.questions, ["a", "b", "c", "d", "e", "f"]);
});

test("a double-check is saved with how it turned out, and is not asked again", async () => {
  const { activities, store, model } = setup({ verdict: () => "Contradicted." });
  await activities.investigate({ runId: "r", stepId: "a", topic: "What does it cost?" });
  await activities.investigate({
    runId: "r",
    stepId: "b",
    topic: "Is the price really 700?",
    verify: true,
  });
  const [plain, checked] = store.notes("r");
  assert.equal(plain.verdict, null);
  assert.equal(checked.verdict, "contradicted");
  assert.equal(checked.body, "What I found.");

  await activities.check({ runId: "r", stepId: "check" });
  const prompt = model.calls.at(-1)?.prompt ?? "";
  const already = prompt.slice(prompt.indexOf("Already double-checked"));
  assert.match(already, /Is the price really 700\? \(contradicted\)/);
  assert.doesNotMatch(already, /What does it cost/);
});

test("a double-check with no clear outcome counts as unconfirmed", async () => {
  const { activities, store } = setup({ verdict: () => "hard to say" });
  await activities.investigate({ runId: "r", stepId: "b", topic: "Is it so?", verify: true });
  assert.equal(store.notes("r")[0].verdict, "unconfirmed");
});
