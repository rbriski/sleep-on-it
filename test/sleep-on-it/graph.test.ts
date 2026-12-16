import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunView } from "../../apps/sleep-on-it/host/protocol.ts";
import { latest, stages } from "../../apps/sleep-on-it/host/stages.ts";
import type { PartProgress } from "../../apps/sleep-on-it/store/store.ts";
import { graphSvg } from "../../apps/sleep-on-it/ui/graph.ts";

type Steps = RunView["steps"];
const step = (
  id: string,
  kind: Steps[number]["kind"],
  status: Steps[number]["status"] = "done",
  label = id,
): Steps[number] => ({ id, kind, label, status, attempts: 1, error: null });
const decision = (id: string, answer: string | null): RunView["parked"][number] => ({
  id,
  runId: "r",
  question: `Question ${id}?`,
  options: ["a", "b"],
  assumption: "a",
  why: "",
  answer,
});
const part = (text: string, pass = 1, more: Partial<PartProgress> = {}): PartProgress => ({
  id: text,
  text,
  pass,
  pagesRead: 3,
  supported: 12,
  conflicts: 0,
  written: true,
  busy: false,
  ...more,
});
const shape = (run: Parameters<typeof stages>[0]) =>
  stages(run).map((stage) => `${stage.name}:${stage.nodes.length}`);

test("the parts of the question are researched side by side: one mark each, saying what it came to", () => {
  const run = {
    steps: [step("plan", "plan"), step("read 1", "read"), step("check 1", "check", "running")],
    parts: [
      part("Costs", 1, { conflicts: 1 }),
      part("Risks", 1, { written: false, busy: true, pagesRead: 1, supported: 1 }),
    ],
    parked: [],
  };
  assert.deepEqual(shape(run), ["Plan:1", "Research each part:2"]);
  const [, research] = stages(run);
  assert.deepEqual(
    research.nodes.map((node) => [node.title, node.status]),
    [
      ["Costs (3 pages read, 12 checked claims, 1 contradiction)", "done"],
      ["Risks (1 page read, 1 checked claim)", "running"],
    ],
  );
});

test("a whole night: research, a rest, drafts rewritten, the owner's decisions and the final report", () => {
  const run = {
    steps: [
      step("plan", "plan"),
      step("find", "find"),
      step("rest", "rest"),
      step("write", "write"),
      step("decide", "decide"),
      step("r:report:c1", "report"),
      step("next 2", "next"),
      step("find deeper", "find"),
      step("r:report:c2", "report"),
      step("next 3", "next"),
      step("r:report:c3", "report"),
      step("find for decision", "find"),
      step("r:report:final", "report"),
    ],
    parts: [
      part("Costs"),
      part("Risks"),
      part("If gas", 2),
      part("A rival", 2),
      part("A second source", 3),
      part("What your decision changes", 4),
    ],
    parked: [decision("p1", "b"), decision("p2", null)],
  };
  assert.deepEqual(shape(run), [
    "Plan:1",
    // The rest is drawn with the stage it interrupted.
    "Research each part:3",
    "Find your decisions:1",
    "Draft report:1",
    "Read the draft for what to look into:1",
    "Look further:2",
    "Draft rewritten:1",
    "Read the draft for what to look into:1",
    "Look further:1",
    "Draft rewritten:1",
    // The owner is asked after the last draft, however many there were.
    "Your decisions:2",
    "Look further:1",
    "Final report:1",
  ]);
  const decisions = stages(run).find((stage) => stage.name === "Your decisions");
  assert.deepEqual(
    decisions?.nodes.map((node) => node.status),
    ["done", "waiting"],
  );
  assert.match(decisions?.nodes[0].title ?? "", /You said: b/);
});

test("parts being looked into now are drawn before their report exists", () => {
  const run = {
    steps: [step("plan", "plan"), step("r:report:c1", "report"), step("next", "next")],
    parts: [part("Costs"), part("A rival", 2, { written: false, busy: true })],
    parked: [],
  };
  assert.deepEqual(shape(run), [
    "Plan:1",
    "Research each part:1",
    "Report:1",
    "Read the draft for what to look into:1",
    "Look further:1",
  ]);
});

test("with nothing parked the one report is simply the report", () => {
  const run = { steps: [step("plan", "plan"), step("report", "report")], parts: [], parked: [] };
  assert.deepEqual(shape(run), ["Plan:1", "Report:1"]);
});

test("a part with no section is at work while the run is, and abandoned once it is over", () => {
  const run = {
    steps: [step("plan", "plan")],
    parts: [part("Costs", 1, { written: false })],
    parked: [],
  };
  assert.equal(stages(run)[1].nodes[0].status, "running");
  assert.equal(stages({ ...run, over: true })[1].nodes[0].status, "failed");
});

test("a pass with more parts than fit draws a few, the unfinished first, and says how many there were", () => {
  const parts = Array.from({ length: 40 }, (_, i) =>
    part(`Part ${i}`, 1, i === 39 ? { written: false, busy: true } : {}),
  );
  const [, stage] = stages({ steps: [step("plan", "plan")], parts, parked: [] });
  assert.equal(stage.nodes.length, 16);
  assert.equal(stage.total, 40);
  assert.ok(stage.nodes.some((node) => node.status === "running"));
  assert.match(graphSvg([stage]), /Research each part · 40/);
});

test("the drawing has one mark per node, joined stage to stage, with text kept safe", () => {
  const all = stages({
    steps: [step("plan", "plan")],
    parts: [
      part("a <b>"),
      part("b", 1, { written: false, busy: true }),
      part("c", 1, { written: false }),
    ],
    parked: [],
    over: true,
  });
  const svg = graphSvg(all);
  assert.equal((svg.match(/<circle/g) ?? []).length, 4);
  assert.match(svg, /a &lt;b&gt;/);
  assert.match(svg, /class="node running"/);
  assert.match(svg, /class="node failed"/);
  assert.match(svg, /Research each part · 3/);
  assert.equal(graphSvg([]), "");
});

test("the step list keeps what is under way or failed and the latest finished steps", () => {
  const steps = [
    step("old 1", "read"),
    step("stuck", "read", "failed"),
    step("old 2", "read"),
    step("recent 1", "check"),
    step("going", "check", "running"),
    step("recent 2", "check"),
  ];
  const { listed, earlier } = latest(steps, 2);
  assert.equal(earlier, 2);
  assert.deepEqual(
    listed.map((item) => item.id),
    ["stuck", "recent 1", "going", "recent 2"],
  );
  assert.equal(latest(steps, 10).earlier, 0);
});

test("what is worked out before the start is one stage of two marks, ahead of the plan", () => {
  const run = {
    steps: [
      step("matters", "brief"),
      step("ask", "brief"),
      step("plan", "plan"),
      step("report", "report"),
      step("cover 1", "cover"),
    ],
    parts: [part("costs")],
    parked: [],
  };
  // Holding each matter against the report is in the step log, not the drawing.
  assert.deepEqual(shape(run), ["Before starting:2", "Plan:1", "Research each part:1", "Report:1"]);
});
