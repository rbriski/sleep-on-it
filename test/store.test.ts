import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../src/store/store.ts";

function storeWithRun() {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", budgetUsd: 1, deadlineMs: 5000, createdMs: 1000 });
  return store;
}

test("a step tried twice counts one step and one retry, and keeps both costs", () => {
  const store = storeWithRun();
  const step = { id: "r:s1", runId: "r", kind: "investigate", label: "Looking" } as const;
  store.beginStep(step, 1100);
  store.addStepCost("r:s1", 0.02, 1);
  store.beginStep(step, 1200);
  store.addStepCost("r:s1", 0.03, 2);
  store.finishStep("r:s1", { ok: true }, 1300);

  const saved = store.step("r:s1");
  assert.equal(saved?.status, "done");
  assert.equal(saved?.attempts, 2);
  assert.deepEqual(saved?.result, { ok: true });
  const receipt = store.receipt("r", 2000);
  assert.equal(receipt?.steps, 1);
  assert.equal(receipt?.retries, 1);
  assert.equal(receipt?.searches, 3);
  assert.ok(Math.abs((receipt?.costUsd ?? 0) - 0.05) < 1e-9);
});

test("the receipt counts wakes during the run and distinct sources", () => {
  const store = storeWithRun();
  store.recordWake(500);
  store.recordWake(1500);
  store.recordWake(2500);
  for (const id of ["r:s1", "r:s2"]) {
    store.beginStep({ id, runId: "r", kind: "investigate", label: "Looking" }, 1100);
    store.saveNote({
      stepId: id,
      runId: "r",
      topic: id,
      summary: "s",
      body: "b",
      sources: [
        { url: "https://example.com/shared", title: "Shared" },
        { url: `https://example.com/${id}`, title: "Own" },
      ],
    });
  }
  store.setRunStatus("r", "done", 2000);
  const receipt = store.receipt("r", 9000);
  assert.equal(receipt?.sleeps, 1);
  assert.equal(receipt?.sources, 3);
  assert.equal(receipt?.finishedMs, 2000);
});

test("a failed step does not overwrite a finished one", () => {
  const store = storeWithRun();
  store.beginStep({ id: "r:s1", runId: "r", kind: "plan", label: "Planning" }, 1100);
  store.finishStep("r:s1", {}, 1200);
  store.failStep("r:s1", 1300);
  assert.equal(store.step("r:s1")?.status, "done");
});

test("an answer is kept with its parked question", () => {
  const store = storeWithRun();
  const parked = { id: "p1", runId: "r", question: "Gas or electric?", why: "It sets the cost." };
  store.addParked({ ...parked, options: ["Gas", "Electric"], assumption: "Electric" }, 1100);
  store.addParked({ ...parked, options: ["Gas", "Electric"], assumption: "Gas" }, 1200);
  store.answerParked("p1", "Gas");
  assert.deepEqual(store.parked("r"), [
    { ...parked, options: ["Gas", "Electric"], assumption: "Electric", answer: "Gas" },
  ]);
});
