import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunView } from "../src/host/protocol.ts";
import { graphSvg, stages } from "../src/ui/graph.ts";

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
const shape = (run: Pick<RunView, "steps" | "parked">) =>
  stages(run).map((stage) => `${stage.name}:${stage.nodes.length}`);

test("research done side by side is one stage, between the plan and its review", () => {
  const run = {
    steps: [
      step("p", "plan"),
      step("a", "investigate"),
      step("b", "investigate"),
      step("c", "investigate", "running"),
    ],
    parked: [],
  };
  assert.deepEqual(shape(run), ["Plan:1", "Research:3"]);
  assert.equal(stages(run)[1].nodes[2].status, "running");
});

test("a whole night: rounds, a rest, the draft, the owner's decisions, rework and the final report", () => {
  const run = {
    steps: [
      step("p", "plan"),
      step("a", "investigate"),
      step("z", "rest"),
      step("b", "investigate", "failed"),
      step("r1", "reflect"),
      step("c", "investigate"),
      step("r2", "reflect"),
      step("d", "report"),
      step("e", "investigate"),
      step("f", "report", "running"),
    ],
    parked: [decision("q1", "b"), decision("q2", null)],
  };
  assert.deepEqual(shape(run), [
    "Plan:1",
    "Research:3",
    "Review:1",
    "More research:1",
    "Review:1",
    "Draft report:1",
    "Your decisions:2",
    "Rework:1",
    "Final report:1",
  ]);
  const all = stages(run);
  assert.deepEqual(
    all[1].nodes.map((node) => node.kind),
    ["step", "rest", "step"],
  );
  assert.deepEqual(
    all[6].nodes.map((node) => node.status),
    ["done", "waiting"],
  );
});

test("with nothing parked the one report is simply the report", () => {
  const run = { steps: [step("p", "plan"), step("d", "report")], parked: [] };
  assert.deepEqual(shape(run), ["Plan:1", "Report:1"]);
});

test("the drawing has one mark per step, joined stage to stage, with text kept safe", () => {
  const run = {
    steps: [
      step("p", "plan"),
      step("a", "investigate", "done", 'Looking into: <b>"heat" & pumps</b>'),
      step("b", "investigate", "running"),
      step("r", "reflect", "running"),
    ],
    parked: [],
  };
  const svg = graphSvg(stages(run));
  assert.equal(svg.match(/<circle/g)?.length, 4);
  // Plan fans out to two topics, which join again at the review.
  assert.equal(svg.match(/<path class="edge/g)?.length, 4);
  assert.match(svg, /class="node running"/);
  assert.ok(!svg.includes("<b>"));
  assert.match(svg, /&lt;b&gt;&quot;heat&quot; &amp; pumps/);
  assert.equal(graphSvg([]), "");
});

test("double-checking is its own stage, and what it sends out is named for it", () => {
  const run = {
    steps: [
      step("p", "plan"),
      step("a", "investigate"),
      step("r1", "reflect"),
      step("k", "check"),
      step("b", "investigate"),
      step("c", "investigate"),
      step("r2", "reflect"),
      step("d", "report"),
    ],
    parked: [],
  };
  assert.deepEqual(shape(run), [
    "Plan:1",
    "Research:1",
    "Review:1",
    "Double-check:1",
    "Checking:2",
    "Review:1",
    "Report:1",
  ]);
});
