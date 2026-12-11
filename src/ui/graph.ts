import type { RunView } from "../host/protocol.ts";
import { h } from "./format.ts";

// The run drawn as a graph. The workflow loops (search, read, check, look for gaps, search
// again), but what one run actually did never loops back: unrolled, it is a graph that
// only moves forward, fanning out where jobs ran side by side.

export interface GraphNode {
  title: string;
  status: "done" | "running" | "failed" | "waiting";
  kind: "step" | "rest" | "decision";
}

/** Steps that ran side by side, or one step alone. Each stage follows from the one before. */
export interface Stage {
  name: string;
  nodes: GraphNode[];
  /** How many steps the stage really has, when more than are drawn. */
  total?: number;
}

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
export function stages(run: Pick<RunView, "steps" | "parked">): Stage[] {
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

const WIDTH = 640;
const LABELS = 150;
const ROW = 64;
const RADIUS = 9;

/** The stages as a drawing, top to bottom. Every node of a stage leads to every node of the next. */
export function graphSvg(all: Stage[]): string {
  if (all.length === 0) return "";
  const room = WIDTH - LABELS - 2 * RADIUS - 8;
  const y = (row: number) => ROW / 2 + row * ROW;
  const xs = (count: number) => {
    const gap = Math.min(44, count > 1 ? room / (count - 1) : 0);
    const middle = LABELS + RADIUS + 4 + room / 2;
    return Array.from({ length: count }, (_, index) => middle + (index - (count - 1) / 2) * gap);
  };
  const edges: string[] = [];
  const marks: string[] = [];
  all.forEach((stage, row) => {
    const here = xs(stage.nodes.length);
    const count = stage.total ?? stage.nodes.filter((node) => node.kind !== "rest").length;
    const name = count > 1 ? `${stage.name} · ${count}` : stage.name;
    marks.push(`<text class="stage" x="0" y="${y(row) + 4}">${h(name)}</text>`);
    stage.nodes.forEach((node, index) => {
      const shape =
        node.kind === "decision"
          ? `<rect x="${here[index] - RADIUS}" y="${y(row) - RADIUS}" width="${2 * RADIUS}" height="${2 * RADIUS}" transform="rotate(45 ${here[index]} ${y(row)})"/>`
          : `<circle cx="${here[index]}" cy="${y(row)}" r="${node.kind === "rest" ? RADIUS - 4 : RADIUS}"/>`;
      marks.push(
        `<g class="node ${node.status}${node.kind === "step" ? "" : ` ${node.kind}`}"><title>${h(node.title)}</title>${shape}</g>`,
      );
    });
    const next = all[row + 1];
    if (!next) return;
    const there = xs(next.nodes.length);
    const middle = (y(row) + y(row + 1)) / 2;
    for (const from of here) {
      for (const to of there) {
        // Many-to-many would be a tangle; draw only what fans out of or into one node.
        if (here.length > 1 && there.length > 1 && from !== here[0] && to !== there[0]) continue;
        const waiting = next.nodes.every((node) => node.status === "waiting") ? " waiting" : "";
        edges.push(
          `<path class="edge${waiting}" d="M${from} ${y(row) + RADIUS} C${from} ${middle} ${to} ${middle} ${to} ${y(row + 1) - RADIUS}"/>`,
        );
      }
    }
  });
  const height = all.length * ROW;
  return `<svg viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" role="img" aria-label="The steps of this run, as a graph">${edges.join("")}${marks.join("")}</svg>`;
}
