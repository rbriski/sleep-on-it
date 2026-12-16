import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../../apps/sleep-on-it/store/store.ts";

function storeWithRun() {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1000, version: 2 });
  return store;
}

test("a step tried twice counts one step and one retry, and keeps both costs", () => {
  const store = storeWithRun();
  const step = { id: "r:s1", runId: "r", kind: "read", label: "Looking" } as const;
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

test("the receipt counts wakes during the run, pages read and claims", () => {
  const store = storeWithRun();
  store.recordWake(500);
  store.recordWake(1500);
  store.recordWake(2500);
  const sub = { id: "r:q1", runId: "r", text: "What does it cost?" };
  const other = { id: "r:q2", runId: "r", text: "Is it safe?" };
  store.addSubquestion(sub);
  store.addSubquestion(other);
  const [a, b] = store.addPages(sub, [
    { url: "https://example.com/a", title: "A" },
    { url: "https://example.com/b", title: "B" },
  ]);
  // The same page serves another part of the question: read twice, one source.
  const [again] = store.addPages(other, [{ url: "https://example.com/a", title: "A" }]);
  for (const page of [a, again]) store.setPageStatus(page.id, "read");
  store.setPageStatus(b.id, "failed");
  const [first, second] = store.addClaims(a, [
    { text: "It costs 5.", quote: "The price is 5." },
    { text: "It costs 9.", quote: "Some say 9." },
  ]);
  store.setClaimStatus(first.id, "supported");
  store.setClaimStatus(second.id, "unsupported");
  store.setRunStatus("r", "done", 2000);
  const receipt = store.receipt("r", 9000);
  assert.equal(receipt?.sleeps, 1);
  assert.equal(receipt?.sources, 1);
  assert.equal(receipt?.claims, 2);
  assert.equal(receipt?.supported, 1);
  assert.equal(receipt?.finishedMs, 2000);
});

test("a page is queued once for each part of the question, however often it is found", () => {
  const store = storeWithRun();
  const sub = { id: "r:q1", runId: "r", text: "What does it cost?" };
  store.addSubquestion(sub);
  const page = { url: "https://example.com/a", title: "A" };
  assert.equal(store.addPages(sub, [page, page]).length, 1);
  assert.deepEqual(
    store.addPages(sub, [page, { url: "https://example.com/b", title: "B" }]).map((p) => p.url),
    ["https://example.com/b"],
  );
  assert.deepEqual(
    store.pages("r").map((p) => p.id),
    ["r:q1:p1", "r:q1:p2"],
  );

  // Reading a page again does not record its claims twice.
  const [first] = store.pages("r");
  store.addClaims(first, [{ text: "It costs 5.", quote: "The price is 5." }]);
  store.setClaimStatus(`${first.id}:c1`, "supported");
  store.addClaims(first, [{ text: "It costs 5.", quote: "The price is 5." }]);
  assert.deepEqual(
    store.claims("r").map((claim) => claim.status),
    ["supported"],
  );
});

test("sections come back in the order their parts were added", () => {
  const store = storeWithRun();
  const subs = ["r:q1", "r:q2"].map((id) => ({ id, runId: "r", text: id }));
  for (const sub of subs) store.addSubquestion(sub);
  store.saveSection(subs[1], "Second.");
  store.saveSection(subs[0], "First.");
  store.saveSection(subs[0], "First, rewritten.");
  assert.deepEqual(
    store.sections("r").map((section) => section.markdown),
    ["First, rewritten.", "Second."],
  );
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
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1, version: 2 });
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
  INSERT INTO steps VALUES ('s', 'r', 'plan', 'Planning', 'failed', 20, 0, 0, 2, 9, NULL);`);
  old.close();
  const store = new Store(path);
  assert.equal(store.step("s")?.error, null);
  store.noteStepError("s", "why");
  assert.equal(store.step("s")?.error, "why");
  // A run from before the workflow was versioned counts as the first version.
  assert.equal(store.run("r")?.version, 1);
  store.close();
  rmSync(dir, { recursive: true });
});

test("the same failure in a row is counted, and the count starts over when it changes", () => {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1, version: 2 });
  store.beginStep({ id: "s", runId: "r", kind: "plan", label: "Planning" }, 2);
  assert.equal(store.noteStepError("s", "same"), 1);
  assert.equal(store.noteStepError("s", "same"), 2);
  assert.equal(store.noteStepError("s", "other"), 1);
  assert.equal(store.noteStepError("s", "other"), 2);
  store.finishStep("s", {}, 3);
  assert.equal(store.noteStepError("s", "other"), 1);
});

test("each part of the question is counted: pages read, claims that held, contradictions, and whether it is busy", () => {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1, version: 4 });
  store.addSubquestion({ id: "r:q1", runId: "r", text: "Costs" });
  store.addSubquestion({ id: "r:q10", runId: "r", text: "A rival", pass: 2 });
  const sub = store.subquestion("r:q1");
  assert.ok(sub);
  const [first, second] = store.addPages(sub, [
    { url: "https://a.example/1", title: "A" },
    { url: "https://b.example/2", title: "B" },
  ]);
  store.setPageStatus(first.id, "read");
  const [claim, other] = store.addClaims(first, [
    { text: "One", quote: "one" },
    { text: "Two", quote: "two" },
  ]);
  store.setClaimStatus(claim.id, "supported");
  store.addConflict({
    id: "c",
    runId: "r",
    subId: "r:q1",
    claimA: claim.id,
    claimB: other.id,
    note: "Differ.",
  });
  store.saveSection(sub, "### Costs");
  // A job for the second part is under way; its ID must not be taken for the first part's.
  store.beginStep({ id: `read:r:q10:p1`, runId: "r", kind: "read", label: "Reading" }, 2);
  assert.equal(second.status, "queued");
  assert.deepEqual(store.parts("r"), [
    {
      id: "r:q1",
      text: "Costs",
      pass: 1,
      pagesRead: 1,
      supported: 1,
      conflicts: 1,
      written: true,
      busy: false,
    },
    {
      id: "r:q10",
      text: "A rival",
      pass: 2,
      pagesRead: 0,
      supported: 0,
      conflicts: 0,
      written: false,
      busy: true,
    },
  ]);
});

test("matters are kept in order, replaced whole, and marked as they are covered and looked into", () => {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 2, createdMs: 1, version: 1 });
  store.setMatters("r", ["Weather", "Costs"]);
  store.setMatters("r", [" Crowds ", "Costs", "", "costs"]);
  const [crowds, costs] = store.matters("r");
  assert.deepEqual(
    store.matters("r").map((matter) => [matter.text, matter.coverage, matter.looks]),
    [
      ["Crowds", null, 0],
      ["Costs", null, 0],
    ],
  );
  store.coverMatter(crowds.id, "thin");
  store.coverMatter(costs.id, "settled");
  store.lookedAt([crowds.id]);
  assert.deepEqual(
    store.matters("r").map((matter) => [matter.coverage, matter.looks]),
    [
      ["thin", 1],
      ["settled", 0],
    ],
  );
  const receipt = store.receipt("r", 5);
  assert.equal(receipt?.matters, 2);
  assert.equal(receipt?.settled, 1);
});

test("a run that is asking the owner before it starts says until when", () => {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 2, createdMs: 1, version: 1 });
  assert.equal(store.run("r")?.askingUntilMs, null);
  store.setAsking("r", 900);
  assert.equal(store.run("r")?.status, "asking");
  assert.equal(store.run("r")?.askingUntilMs, 900);
});

test("what the owner asked to be handed is kept without blanks or repeats, and is empty until named", () => {
  const store = storeWithRun();
  assert.deepEqual(store.run("r")?.askedFor, []);
  store.setAskedFor("r", [" A plan ", "", "A plan", "A shortlist"]);
  assert.deepEqual(store.run("r")?.askedFor, ["A plan", "A shortlist"]);
});

test("the writing of the report before this one is the latest earlier one", () => {
  const store = storeWithRun();
  assert.equal(store.outlineBefore("r", 1), undefined);
  store.saveOutline("r", 1, "one");
  store.saveOutline("r", 3, "three");
  assert.deepEqual(store.outlineBefore("r", 3), { cycle: 1, json: "one" });
  assert.deepEqual(store.outlineBefore("r", 5), { cycle: 3, json: "three" });
});
