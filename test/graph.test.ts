import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunView } from "../src/host/protocol.ts";
import { latest, stages } from "../src/host/stages.ts";
import { graphSvg } from "../src/ui/graph.ts";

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
const shape = (run: Parameters<typeof stages>[0]) =>
  stages(run).map((stage) => `${stage.name}:${stage.nodes.length}`);

test("jobs of one kind done side by side are one stage, in the order the work flows", () => {
  const run = {
    steps: [
      step("plan", "plan"),
      step("find a", "find"),
      step("find b", "find"),
      step("read 1", "read"),
      step("check 1", "check"),
      // Parts run side by side, so their jobs interleave in time.
      step("read 2", "read"),
      step("check 2", "check", "running"),
    ],
    parked: [],
  };
  assert.deepEqual(shape(run), ["Plan:1", "Search:2", "Read:2", "Check:2"]);
});

test("a whole night: rounds, a rest, drafts rewritten, the owner's decisions and the final report", () => {
  const run = {
    steps: [
      step("plan", "plan"),
      step("find", "find"),
      step("read", "read"),
      step("rest", "rest"),
      step("check", "check"),
      step("gap", "gap"),
      step("find again", "find"),
      step("read again", "read"),
      step("check again", "check"),
      step("write", "write"),
      step("decide", "decide"),
      step("r:report:c1", "report"),
      step("next", "next"),
      step("find deeper", "find"),
      step("write deeper", "write"),
      step("r:report:c2", "report"),
      step("find for decision", "find"),
      step("r:report:final", "report"),
    ],
    parked: [decision("p1", "b"), decision("p2", null)],
  };
  assert.deepEqual(shape(run), [
    "Plan:1",
    "Search:1",
    // The rest is drawn with the stage it interrupted.
    "Read:2",
    "Check:1",
    "Look for gaps:1",
    "Search:1",
    "Read:1",
    "Check:1",
    "Write sections:1",
    "Find your decisions:1",
    "Draft report:1",
    "Deeper: Read the draft for what to look into:1",
    "Deeper: Search:1",
    "Deeper: Write sections:1",
    "Draft rewritten:1",
    // The owner is asked after the last draft, however many there were.
    "Your decisions:2",
    "Deeper: Search:1",
    "Final report:1",
  ]);
  const decisions = stages(run).find((stage) => stage.name === "Your decisions");
  assert.deepEqual(
    decisions?.nodes.map((node) => node.status),
    ["done", "waiting"],
  );
  assert.match(decisions?.nodes[0].title ?? "", /You said: b/);
});

test("with nothing parked the one report is simply the report", () => {
  const run = { steps: [step("plan", "plan"), step("report", "report")], parked: [] };
  assert.deepEqual(shape(run), ["Plan:1", "Report:1"]);
});

test("a stage with more jobs than fit draws a few and says how many there were", () => {
  const reads = Array.from({ length: 40 }, (_, i) =>
    step(`read ${i}`, "read", i === 39 ? "running" : "done"),
  );
  const [stage] = stages({ steps: reads, parked: [] });
  assert.equal(stage.nodes.length, 14);
  assert.equal(stage.total, 40);
  // The one still running is kept in view.
  assert.ok(stage.nodes.some((node) => node.status === "running"));
  assert.match(graphSvg([stage]), /Read · 40/);
});

test("the drawing has one mark per step, joined stage to stage, with text kept safe", () => {
  const all = stages({
    steps: [
      step("plan", "plan"),
      step("a <b>", "read"),
      step("b", "read", "running"),
      step("c", "check", "failed"),
    ],
    parked: [],
  });
  const svg = graphSvg(all);
  assert.equal((svg.match(/<circle/g) ?? []).length, 4);
  assert.match(svg, /a &lt;b&gt;/);
  assert.match(svg, /class="node running"/);
  assert.match(svg, /class="node failed"/);
  assert.match(svg, /Read · 2/);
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
