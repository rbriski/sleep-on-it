import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../src/store/store.ts";

function storeWithRun() {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1000 });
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
      verdict: null,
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

test("the reason an attempt failed is kept until the step succeeds", () => {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1 });
  store.beginStep({ id: "s", runId: "r", kind: "plan", label: "Planning" }, 2);
  store.noteStepError("s", "The model runtime refused a request (500).");
  assert.equal(store.step("s")?.error, "The model runtime refused a request (500).");
  store.beginStep({ id: "s", runId: "r", kind: "plan", label: "Planning" }, 3);
  assert.equal(store.step("s")?.error, "The model runtime refused a request (500).");
  store.finishStep("s", {}, 4);
  assert.equal(store.step("s")?.error, null);
});

test("a database from before errors were recorded is brought up to date", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const dir = mkdtempSync(`${(await import("node:os")).tmpdir()}/sleep-on-it-store-`);
  const path = `${dir}/old.sqlite`;
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE runs (id TEXT PRIMARY KEY, question TEXT NOT NULL, status TEXT NOT NULL,
    failure TEXT, deadline_ms INTEGER NOT NULL, created_ms INTEGER NOT NULL, finished_ms INTEGER);
  CREATE TABLE steps (id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), kind TEXT NOT NULL,
    label TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0, searches INTEGER NOT NULL DEFAULT 0,
    started_ms INTEGER NOT NULL, finished_ms INTEGER, result TEXT);
  INSERT INTO runs VALUES ('r', 'Why?', 'failed', 'ModelError', 5, 1, 9);
  CREATE TABLE notes (step_id TEXT PRIMARY KEY REFERENCES steps(id), run_id TEXT NOT NULL,
    topic TEXT NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL, sources TEXT NOT NULL);
  INSERT INTO steps VALUES ('s', 'r', 'plan', 'Planning', 'failed', 20, 0, 0, 2, 9, NULL);
  INSERT INTO notes VALUES ('s', 'r', 'A topic', 'Short', 'Long', '[]');`);
  old.close();
  const store = new Store(path);
  assert.equal(store.step("s")?.error, null);
  store.noteStepError("s", "why");
  assert.equal(store.step("s")?.error, "why");
  assert.equal(store.notes("r")[0].verdict, null);
  store.close();
  rmSync(dir, { recursive: true });
});

test("the same failure in a row is counted, and the count starts over when it changes", () => {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1 });
  store.beginStep({ id: "s", runId: "r", kind: "plan", label: "Planning" }, 2);
  assert.equal(store.noteStepError("s", "same"), 1);
  assert.equal(store.noteStepError("s", "same"), 2);
  assert.equal(store.noteStepError("s", "other"), 1);
  assert.equal(store.noteStepError("s", "other"), 2);
  store.finishStep("s", {}, 3);
  assert.equal(store.noteStepError("s", "other"), 1);
});
