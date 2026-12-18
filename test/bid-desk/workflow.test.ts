import assert from "node:assert/strict";
import { test } from "node:test";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { command } from "../../apps/bid-desk/host/protocol.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";
import { stages } from "../../apps/bid-desk/ui/stages.ts";
import { workflow } from "../../apps/bid-desk/ui/workflow.ts";

const now = Date.parse("2026-12-18T18:00:00Z");
function example() {
  const db = new Ledger(":memory:");
  try {
    seed(db, now);
    return snapshot(db, true, false, false, false, now);
  } finally {
    db.close();
  }
}
test("a reminder contact is optional and is never needed to start a check", () => {
  const profile = {
    type: "profile",
    owner: "Lee",
    trades: "Rigging",
    role: "Subcontractor",
    password: "fixture only",
    lead: 1,
    budget: 10,
    credentials: "",
  };
  assert.equal(command.safeParse(profile).success, true);
  assert.equal(command.safeParse({ ...profile, backup: "" }).success, true);
  assert.equal(command.safeParse({ ...profile, owner: " " }).success, false);
});
test("before sign-in the clerk sequence can be inspected without simulating completed work", () => {
  const s = { ...example(), configured: false, demo: false, jobs: [] };
  const page = workflow(s, undefined, "screen");
  for (const name of ["Collector", "Sorter", "Reader", "Checker", "Comparer", "Briefer"])
    assert.ok(page.includes(name), name);
  assert.match(page, /trade/i);
  assert.match(page, /deadlines/i);
  assert.match(page, /Try a sample bid/);
  assert.ok(stages(s).every((step) => step.status === "preview"));
});
test("show simultaneous clerks and their actual work, without exposing raw model replies", () => {
  const db = new Ledger(":memory:");
  try {
    db.createRun({
      id: "r",
      question: "Test",
      deadlineMs: now + 60000,
      createdMs: now,
      version: 1,
    });
    for (const kind of ["collect", "screen", "read", "check"] as const) {
      db.beginStep({ id: kind, kind, label: `${kind} <page>`, runId: "r" }, now);
      if (kind === "collect") db.finishStep(kind, "private response", now);
    }
    const progress = db.progress("r");
    assert.equal(progress.activity.collect?.done, 1);
    assert.equal(progress.activity.read?.running, 1);
    assert.ok(!JSON.stringify(progress).includes("private response"));
    const s = example();
    const j = { ...s.jobs[0], ...progress, pending: "r", brief: undefined };
    const list = stages(s, j);
    assert.deepEqual(
      list.filter((x) => x.status === "running").map((x) => x.id),
      ["screen", "read", "check"],
    );
    assert.ok(list.find((x) => x.id === "collect" && x.status === "done"));
    const html = workflow(s, j);
    assert.ok(html.includes("read &lt;page&gt;"));
    assert.doesNotMatch(html, /data-action="choice"|<page>/);
    db.failStep("check", now);
    const stopped = stages(s, { ...j, ...db.progress("r"), pending: undefined, error: "Failed" });
    assert.ok(stopped.find((x) => x.id === "check" && x.status === "failed"));
    assert.ok(!stopped.some((x) => x.status === "running"));
  } finally {
    db.close();
  }
});
test("reused results, skipped comparisons and missing documents have distinct explanations", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief);
  const activity = { collect: { done: 1, running: 0, failed: 0, label: "" } };
  const real = { ...j, activity, brief: { ...j.brief, made: "current" } };
  assert.equal(stages({ ...s, demo: false }, real).find((x) => x.id === "brief")?.status, "reused");
  assert.equal(stages(s, j).find((x) => x.id === "compare")?.status, "skipped");
  const partial = {
    ...j,
    brief: {
      ...j.brief,
      coverage: "partial" as const,
      gaps: [{ file: "X", url: "", problem: "Missing drawing" }],
    },
  };
  const html = workflow(s, partial);
  assert.match(html, /Missing drawing/);
  assert.match(html, /data-id="files"/);
});
test("the pricing escalation leads back to the estimator and preserves the recommendation", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief?.tree);
  const first = workflow(s, j);
  assert.ok(first.indexOf("Sorter") < first.indexOf(j.brief.recommendation.action));
  assert.match(first, /Electrical lead/);
  assert.match(first, /Morgan/);
  assert.match(first, /data-action="branch"/);
  assert.ok(first.split("<details")[0].includes(j.brief.recommendation.reason));
  const next = workflow(s, {
    ...j,
    answers: { [j.brief.open[0].question]: j.brief.tree.paths[0].answer },
  });
  assert.match(next, /Prepare an estimate/);
  assert.match(next, /Add a review/);
  assert.match(next, /Pursue bid/);
  assert.doesNotMatch(next, /data-action="reply"/);
});
