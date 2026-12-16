import type { ClerkView } from "../host/protocol.ts";
import { h } from "./format.ts";

/** The clerks as cards: one small job each, with what goes in, what comes out and who checks it. */
export function clerksHtml(clerks: ClerkView[]): string {
  const card = (clerk: ClerkView, index: number) => {
    const did =
      clerk.jobs === null
        ? ""
        : `<p class="did"><strong>In this run</strong> ${clerk.jobs.toLocaleString("en-US")} ${clerk.jobs === 1 ? "job" : "jobs"}${clerk.outcome ? ` · ${h(clerk.outcome)}` : ""}</p>`;
    return `<li class="clerk">
      <h3><span class="n">${index + 1}</span>${h(clerk.name)} <small>${clerk.model} model</small></h3>
      <p class="job">${h(clerk.job)}</p>
      <dl>
        <div><dt>Given</dt><dd>${h(clerk.given)}</dd></div>
        <div><dt>Hands back</dt><dd>${h(clerk.returns)}</dd></div>
        <div><dt>Judged by</dt><dd>${h(clerk.checkedBy)}</dd></div>
      </dl>
      ${did}
      <details><summary>Why this model</summary><p>${h(clerk.measured)}</p></details>
    </li>`;
  };
  return `<p class="quiet">No one model does this work. It is cut into small jobs, and each job
      goes to a clerk: one model call that sees only what it is handed and remembers nothing
      else. Ordinary code decides who works next and checks what comes back. Any work you can
      cut up this way, with a check on each piece, can be run like this.</p>
    <ol class="clerks">${clerks.map(card).join("")}</ol>`;
}
