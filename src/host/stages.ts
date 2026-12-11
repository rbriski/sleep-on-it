import type { Parked } from "../store/store.ts";
import type { GraphNode, Stage, StepView } from "./protocol.ts";

// The run as a graph. The workflow loops (search, read, check, look for gaps, search
// again), but what one run actually did never loops back: unrolled, it is a graph that
// only moves forward, fanning out where jobs ran side by side. It is worked out here, so
// the screen is sent the drawing's few marks and not every step of the night.

const names: Record<string, string> = {
  plan: "Plan",
  find: "Search",
  read: "Read",
  check: "Check",
  gap: "Look for gaps",
  sift: "Look for contradictions",
  compare: "Compare",
  write: "Write sections",
  decide: "Find your decisions",
  next: "Read the draft for what to look into",
};

/** The most dots drawn for one stage; a night reads far more pages than fit. */
const MOST_NODES = 14;

/**
 * Consecutive steps of one kind form a stage. Parts of the question are researched side
 * by side, so their steps interleave in time; steps are grouped by kind in the order each
 * kind first appears after a review, which is the order the work flows in.
 */
export function stages(run: { steps: StepView[]; parked: Parked[] }): Stage[] {
  const found: Stage[] = [];
  let open = new Map<string, Stage>();
  let reports = 0;
  const decisions = run.parked.length > 0;
  /** Where in the stages the owner's decisions belong: after the last draft. */
  let askedAfter = -1;
  for (const step of run.steps) {
    const node: GraphNode = { title: step.label, status: step.status, kind: "step" };
    if (step.kind === "rest") {
      const last = found.at(-1);
      if (last) last.nodes.push({ ...node, kind: "rest" });
      else found.push({ name: "Rest", nodes: [{ ...node, kind: "rest" }] });
    } else if (step.kind === "report") {
      reports += 1;
      open = new Map();
      const final = step.id.endsWith(":final");
      const name = final
        ? "Final report"
        : reports > 1
          ? "Draft rewritten"
          : decisions
            ? "Draft report"
            : "Report";
      found.push({ name, nodes: [node] });
      // The last draft is where the run stops and hands its open decisions to the owner.
      if (!final && step.status === "done") askedAfter = found.length;
    } else {
      // Looking for gaps starts another round: later searches belong to a new stage.
      if (step.kind === "find" && open.has("gap")) open = new Map();
      const name = `${reports > 0 ? "Deeper: " : ""}${names[step.kind] ?? step.kind}`;
      let stage = open.get(step.kind);
      if (!stage) {
        stage = { name, nodes: [], total: 0 };
        open.set(step.kind, stage);
        found.push(stage);
      }
      stage.total = (stage.total ?? 0) + 1;
      if (stage.nodes.length < MOST_NODES) stage.nodes.push(node);
      // Past what fits, keep any step still running or failed in view over a finished one.
      else if (node.status !== "done") {
        const spare = stage.nodes.findIndex((shown) => shown.status === "done");
        if (spare >= 0) stage.nodes[spare] = node;
      }
    }
  }
  if (decisions && askedAfter >= 0) {
    found.splice(askedAfter, 0, {
      name: "Your decisions",
      nodes: run.parked.map((parked) => ({
        title: parked.answer ? `${parked.question} You said: ${parked.answer}` : parked.question,
        status: parked.answer ? "done" : "waiting",
        kind: "decision",
      })),
    });
  }
  return found;
}

/**
 * The steps worth listing: everything under way or failed, and the latest finished ones,
 * with a count of the finished steps left out.
 */
export function latest(steps: StepView[], most: number): { listed: StepView[]; earlier: number } {
  const earlier = Math.max(0, steps.filter((step) => step.status === "done").length - most);
  let passed = 0;
  return { listed: steps.filter((step) => step.status !== "done" || ++passed > earlier), earlier };
}
