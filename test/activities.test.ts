import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelError } from "../src/providers/model.ts";
import { createActivities } from "../src/research/activities.ts";
import { policy } from "../src/research/policy.ts";
import { Store } from "../src/store/store.ts";
import { type FakeScript, fakeModel, pageSays } from "./fixtures/fake-model.ts";

function setup(script: FakeScript = {}) {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1000, version: 2 });
  const model = fakeModel(script);
  return { store, model, activities: createActivities({ store, model: model.client }) };
}

/** A run that has planned one part and found its pages. */
async function searched(script: FakeScript = {}) {
  const made = setup({ topics: ["What does it cost?"], ...script });
  const { subIds } = await made.activities.plan({ runId: "r", stepId: "r:plan" });
  const found = await made.activities.find({ runId: "r", stepId: "find1", subId: subIds[0] });
  return { ...made, subId: subIds[0], pageIds: found.pageIds };
}

test("a step that already finished is not paid for again", async () => {
  const { store, model, activities, pageIds } = await searched();
  const args = { runId: "r", stepId: `read:${pageIds[0]}`, pageId: pageIds[0] };
  const first = await activities.read(args);
  const second = await activities.read(args);
  assert.equal(model.count("read"), 1);
  assert.deepEqual(second, first);
  assert.equal(store.claims("r").length, 1);
});

test("an attempt that was paid for and then failed still counts toward the cost", async () => {
  let failed = false;
  const { activities, model } = setup({ topics: ["one"], cost: { plan: 0.04 } });
  const complete = model.client.complete;
  model.client.complete = async (request) => {
    const reply = await complete(request);
    if (failed) return reply;
    failed = true;
    return { ...reply, text: "Sorry, no JSON today." };
  };
  const args = { runId: "r", stepId: "r:plan" };
  await assert.rejects(activities.plan(args), /JSON/);
  const result = await activities.plan(args);
  assert.deepEqual(result.subIds, ["r:q1"]);
  assert.ok(Math.abs(result.costUsd - 0.08) < 1e-9);
});

test("a usage limit is reported at once, for the run to wait out", async () => {
  const { activities } = setup({
    fail: () => new ModelError("usage-limit", "You have hit your usage limit."),
  });
  await assert.rejects(activities.plan({ runId: "r", stepId: "r:plan" }), (error) => {
    assert.equal((error as { nonRetryable?: boolean }).nonRetryable, true);
    assert.equal((error as { type?: string }).type, "usage-limit");
    return true;
  });
});

test("each job goes to the model the policy gives its clerk", async () => {
  const { activities, model, pageIds, subId } = await searched();
  const { claimIds } = await activities.read({ runId: "r", stepId: "read1", pageId: pageIds[0] });
  await activities.check({ runId: "r", stepId: "check1", claimId: claimIds[0] });
  await activities.gap({ runId: "r", stepId: "gap1", subId, searched: [] });
  await activities.write({ runId: "r", stepId: "write1", subId });
  const sizes = Object.fromEntries(model.calls.map((call) => [call.purpose, call.size]));
  assert.deepEqual(sizes, {
    plan: policy.planner.size,
    find: policy.searcher.size,
    read: policy.reader.size,
    support: policy.checker.size,
    gap: policy["gap-finder"].size,
    write: policy.writer.size,
  });
});

test("a search queues only pages that are new to that part of the question", async () => {
  const { activities, store, subId, pageIds } = await searched({
    pages: () => ["https://example.com/a", "https://example.com/b"],
  });
  assert.equal(pageIds.length, 2);
  const again = await activities.find({
    runId: "r",
    stepId: "find2",
    subId,
    search: "What does it cost second-hand?",
  });
  assert.deepEqual(again.pageIds, []);
  assert.equal(store.pages("r").length, 2);
  assert.equal(store.step("find2")?.label, "Searching: What does it cost second-hand?");
});

test("the reader keeps only claims whose passage is really on the page", async () => {
  const url = "https://example.com/1/a";
  const { activities, store, pageIds } = await searched({
    claims: () => [
      { text: "True.", quote: pageSays(url) },
      { text: "Invented.", quote: "the page never said anything like this at all" },
    ],
  });
  const { claimIds } = await activities.read({ runId: "r", stepId: "read1", pageId: pageIds[0] });
  assert.equal(claimIds.length, 1);
  assert.deepEqual(
    store.claims("r").map((claim) => [claim.text, claim.status]),
    [["True.", "found"]],
  );
  assert.equal(store.page(pageIds[0])?.status, "read");
});

test("a page that will not load, or says nothing useful, is marked and gives no claims", async () => {
  const dead = await searched({ pageText: () => null });
  await dead.activities.read({ runId: "r", stepId: "read1", pageId: dead.pageIds[0] });
  assert.equal(dead.store.page(dead.pageIds[0])?.status, "failed");

  const empty = await searched({ claims: () => [] });
  await empty.activities.read({ runId: "r", stepId: "read1", pageId: empty.pageIds[0] });
  assert.equal(empty.store.page(empty.pageIds[0])?.status, "empty");
  assert.equal(empty.store.claims("r").length, 0);
});

test("the checker marks each claim, and only supported claims reach the section", async () => {
  const { activities, store, model, pageIds, subId } = await searched({
    supported: (claim) => claim.includes("/a"),
  });
  for (const pageId of pageIds) {
    const { claimIds } = await activities.read({ runId: "r", stepId: `read:${pageId}`, pageId });
    for (const claimId of claimIds) {
      await activities.check({ runId: "r", stepId: `check:${claimId}`, claimId });
    }
  }
  assert.deepEqual(
    store.claims("r").map((claim) => claim.status),
    ["supported", "unsupported"],
  );
  await activities.write({ runId: "r", stepId: "write1", subId });
  const prompt = model.calls.at(-1)?.prompt ?? "";
  assert.match(prompt, /Fact from https:\/\/example\.com\/1\/a/);
  assert.doesNotMatch(prompt, /Fact from https:\/\/example\.com\/1\/b/);
  assert.match(store.sections("r")[0].markdown, /^### About What does it cost\?/);
});

test("the gap-finder gives at most three searches, none of them already made", async () => {
  const { activities, subId } = await searched({
    gaps: () => ["One?", "what does it cost?", "Two?", "Three?", "Four?"],
  });
  const result = await activities.gap({
    runId: "r",
    stepId: "gap1",
    subId,
    searched: ["What does it cost?"],
  });
  assert.deepEqual(result.searches, ["One?", "Two?", "Three?"]);
});

test("at most the allowed number of decisions is set aside, and a bad assumption is fixed", async () => {
  const parked = [1, 2, 3].map((n) => ({
    question: `Q${n}?`,
    options: ["Yes", "No"],
    assumption: n === 1 ? "Maybe" : "No",
  }));
  const { activities, store } = setup({ parked });
  const result = await activities.decide({ runId: "r", stepId: "r:decide", parkedLeft: 2 });
  assert.equal(result.parked.length, 2);
  assert.equal(store.parked("r")[0].assumption, "Yes");
});

test("the report is the model's opening and closing with the checked sections between", async () => {
  const { activities, store, subId } = await searched();
  await activities.write({ runId: "r", stepId: "write1", subId });
  await activities.report({ runId: "r", stepId: "report1", kind: "draft" });
  assert.equal(
    store.report("r", "draft"),
    "## The short answer\nReport number 1.\n\n### About What does it cost?\nSection number 1.\n\n## What I could not confirm\nNothing.",
  );
});

test("finalize lets the draft stand when no final report was written", async () => {
  const { activities, store } = setup();
  await activities.report({ runId: "r", stepId: "r:report", kind: "draft" });
  await activities.finalize({ runId: "r" });
  assert.equal(store.report("r", "final"), store.report("r", "draft"));
  assert.equal(store.run("r")?.status, "done");
});

test("a failed attempt leaves its reason on the step", async () => {
  const { activities, store } = setup({ fail: () => new ModelError("temporary", "Net down.") });
  await assert.rejects(activities.plan({ runId: "r", stepId: "plan" }));
  assert.equal(store.step("plan")?.error, "Net down.");
});

test("a step that fails the same way four times is stopped for good", async () => {
  const { activities } = setup({ fail: () => new ModelError("temporary", "Same fault.") });
  for (let tries = 1; tries <= 4; tries++) {
    const error = await activities.plan({ runId: "r", stepId: "plan" }).then(
      () => undefined,
      (failure: { nonRetryable?: boolean; type?: string }) => failure,
    );
    assert.equal(Boolean(error?.nonRetryable), tries === 4, `try ${tries}`);
    if (tries === 4) assert.equal(error?.type, "keeps-failing");
  }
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
