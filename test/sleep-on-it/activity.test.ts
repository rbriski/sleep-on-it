import assert from "node:assert/strict";
import { test } from "node:test";
import { announcement, progressOf, workOf } from "../../apps/sleep-on-it/host/activity.ts";

const parked = (answer: string | null, assumption = "a") => ({ answer, assumption });
const step = (kind: string, status = "done") => ({ kind, status });

test("a run is at work while researching, and again once every decision is in", () => {
  assert.equal(workOf({ status: "running", parked: [] }), "researching");
  assert.equal(workOf({ status: "waiting", parked: [parked(null)] }), null);
  assert.equal(workOf({ status: "waiting", parked: [parked("b"), parked(null)] }), null);
  assert.equal(workOf({ status: "waiting", parked: [parked("b"), parked("a")] }), "rewriting");
  assert.equal(workOf({ status: "done", parked: [parked("b")] }), null);
  assert.equal(workOf({ status: "failed", parked: [] }), null);
});

test("research progress follows the clock; rewriting follows its steps", () => {
  const run = { status: "running", parked: [], steps: [], createdMs: 1000, deadlineMs: 5000 };
  assert.equal(progressOf(run, 3000), 0.5);
  assert.ok(progressOf(run, 1000) > 0);
  assert.ok(progressOf(run, 9000) < 1);

  // Two changed decisions: two follow-ups and the rewrite, three steps in all.
  const rewriting = {
    status: "waiting",
    parked: [parked("b"), parked("c"), parked("a")],
    createdMs: 0,
    deadlineMs: 1,
    steps: [step("plan"), step("report"), step("investigate"), step("investigate", "running")],
  };
  assert.equal(Math.round(progressOf(rewriting, 0) * 100), 33);
});

test("the owner is told when a run needs them, is ready, was rewritten or stopped", () => {
  const q = "Which heat pump?";
  assert.deepEqual(
    announcement(
      { status: "running", work: "researching" },
      { status: "waiting", work: null },
      q,
      2,
    ),
    { title: "A draft is ready, and 2 decisions need you", body: q },
  );
  assert.equal(
    announcement(
      { status: "running", work: "researching" },
      { status: "waiting", work: null },
      q,
      1,
    )?.title,
    "A draft is ready, and 1 decision needs you",
  );
  assert.equal(
    announcement({ status: "running", work: "researching" }, { status: "done", work: null }, q, 0)
      ?.title,
    "Your report is ready",
  );
  assert.equal(
    announcement({ status: "waiting", work: "rewriting" }, { status: "done", work: null }, q, 1)
      ?.title,
    "Your report is rewritten with your decisions",
  );
  assert.equal(
    announcement({ status: "running", work: "researching" }, { status: "failed", work: null }, q, 0)
      ?.title,
    "I could not finish this one",
  );
  // Nothing to say when nothing ended, or about a run first seen already finished.
  assert.equal(
    announcement({ status: "waiting", work: null }, { status: "waiting", work: "rewriting" }, q, 1),
    null,
  );
  assert.equal(
    announcement({ status: "done", work: null }, { status: "done", work: null }, q, 0),
    null,
  );
  assert.equal(announcement(undefined, { status: "done", work: null }, q, 0), null);
});

test("the owner is told when the night was cut short to spare their allowance", () => {
  const running = { status: "running", work: "researching" } as const;
  const done = { status: "done", work: null } as const;
  assert.deepEqual(announcement(running, done, "Why?", 0, "allowance"), {
    title: "Your report is ready",
    body: "I stopped early to keep within your ChatGPT allowance. Why?",
  });
  assert.match(
    announcement(running, done, "Why?", 0, "limit")?.body ?? "",
    /ChatGPT's usage limit ran out/,
  );
});
