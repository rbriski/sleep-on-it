import type { Parked, PartProgress } from "../store/store.ts";
import type { GraphNode, Stage, StepView } from "./protocol.ts";

// The run as a graph that only moves forward: the plan, the parts of the question
// researched side by side, the report, then what the run chose to look into next, and
// the report again, for as long as the night lasts. Each part is one mark, with what its
// research came to. It is worked out here, so the screen is sent the drawing's few marks
// and not every step of the night.

const names: Record<string, string> = {
  plan: "Plan",
  decide: "Find your decisions",
  next: "Read the draft for what to look into",
};

const BEFORE = "Before starting";

/** The most marks drawn for one stage. */
const MOST_NODES = 16;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function partNode(part: PartProgress, over: boolean): GraphNode {
  const found = [
    count(part.pagesRead, "page read", "pages read"),
    count(part.supported, "checked claim"),
    ...(part.conflicts > 0 ? [count(part.conflicts, "contradiction")] : []),
  ].join(", ");
  const status = part.written ? "done" : part.busy || !over ? "running" : "failed";
  return { title: `${part.text} (${found})`, status, kind: "step" };
}

/**
 * The stages of a run, in the order the work flowed. `over` says the run has ended, so a
 * part with no section was abandoned and is not still being worked on.
 */
export function stages(run: {
  steps: StepView[];
  parts: PartProgress[];
  parked: Parked[];
  over?: boolean;
}): Stage[] {
  const found: Stage[] = [];
  const drawn = new Set<number>();
  /** The parts researched for one writing of the report, as a stage. */
  const research = (pass: number) => {
    if (drawn.has(pass)) return;
    drawn.add(pass);
    const parts = run.parts.filter((part) => part.pass === pass);
    if (parts.length === 0) return;
    const nodes = parts.map((part) => partNode(part, run.over ?? false));
    // Past what fits, keep any part still at work in view over a finished one.
    const shown = [
      ...nodes.filter((node) => node.status !== "done"),
      ...nodes.filter((node) => node.status === "done"),
    ].slice(0, MOST_NODES);
    found.push({
      name: pass === 1 ? "Research each part" : "Look further",
      nodes: nodes.filter((node) => shown.includes(node)),
      total: nodes.length,
    });
  };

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
      // What was researched for this writing of the report comes before it.
      research(reports + 1);
      reports += 1;
      const final = step.id.endsWith(":final");
      const name = final
        ? "Final report"
        : reports > 1
          ? "Draft rewritten"
          : decisions
            ? "Draft report"
            : "Report";
      found.push({ name, nodes: [node] });
      if (!final && step.status === "done") askedAfter = found.length;
    } else if (step.kind === "brief") {
      // What a full answer should cover and what to ask first, worked out side by side.
      const last = found.at(-1);
      if (last?.name === BEFORE) last.nodes.push(node);
      else found.push({ name: BEFORE, nodes: [node] });
    } else if (names[step.kind]) {
      found.push({ name: names[step.kind], nodes: [node] });
      if (step.kind === "plan" && step.status === "done") research(1);
      if (step.kind === "next" && step.status !== "running") research(reports + 1);
    }
  }
  // Parts being researched now, with their report still to come.
  for (const part of run.parts) research(part.pass);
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
