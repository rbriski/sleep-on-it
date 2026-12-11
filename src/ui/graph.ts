import type { Stage } from "../host/protocol.ts";
import { h } from "./format.ts";

// The run drawn as a graph. The workflow loops (search, read, check, look for gaps, search
// again), but what one run actually did never loops back: unrolled, it is a graph that
// only moves forward, fanning out where jobs ran side by side.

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
