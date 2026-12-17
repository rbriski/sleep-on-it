import { recommendationFor } from "../desk/decision.ts";
import type { Item, State } from "../host/protocol.ts";
import { btn, esc, tag } from "./html.ts";
import {
  basisLabels,
  dateLabel,
  displayLabel,
  guidance,
  inbox,
  incomplete,
  openQuestions,
} from "./review.ts";

export function evidence(j: Item, ids: string[], demo: boolean) {
  const sources = ids.map((id) => ({ id, s: j.sources[id] })).filter(({ s }) => s);
  if (!sources.length) return "";
  return `<details class="evidence"><summary>${demo ? "See the sample wording" : "See original wording"}${sources.length > 1 ? ` (${sources.length})` : ""}</summary>
 ${sources.map(({ id, s }) => `<blockquote>“${esc(s.quote)}”<small>${demo ? `${esc(s.title)} · page ${s.page}` : btn(`Open ${s.title} · page ${s.page}`, "source", id, "link")}</small></blockquote>`).join("")}</details>`;
}

const titles: Record<string, string> = {
  "review for estimate": "Prepare an estimate",
  "explore as a sub": "Explore a subcontract",
  "recommend pass": "Pass on this bid",
  "resolve a question": "Hold off on pricing",
};
const headline = (action: string) =>
  Object.hasOwn(titles, action) ? titles[action] : action || "Verify this bid";
export function suggested(j: Item) {
  if (!j.brief || j.error || incomplete(j)) return "Watch";
  const advice = recommendationFor(j.brief, j.answers);
  if (advice.blocker || (advice.answer && !advice.followed)) return "Watch";
  if (advice.action === "recommend pass") return "Pass";
  if (["review for estimate", "explore as a sub"].includes(advice.action)) return "Pursue";
  return "Watch";
}
export function decisionReason(j: Item, action: string) {
  if (!j.brief || suggested(j) !== action) return "";
  const a = recommendationFor(j.brief, j.answers);
  return (
    j.error
      ? "Verify the failed document check."
      : incomplete(j)
        ? "Verify the missing information before deciding."
        : a.answer && !a.followed
          ? "Review the team’s answer before deciding."
          : a.reason
  ).slice(0, 500);
}
function paths(items: ReturnType<typeof recommendationFor>["paths"]) {
  return `<div class="paths">${items.map((p, i) => `<button type="button" data-action="branch" data-id="${i}">${esc(p.answer)}<small>→ ${esc(headline(p.action))}</small></button>`).join("")}</div>`;
}
function choices(j: Item, primary: boolean) {
  const pick = suggested(j);
  return `<div class="buttons">${[pick, ...["Watch", "Pursue", "Pass"].filter((a) => a !== pick)].map((a, n) => btn(a === "Watch" ? "Watch for now" : a === "Pass" ? "Pass on bid" : "Pursue bid", "choice", a, n === 0 && primary ? "primary" : "")).join("")}</div>`;
}
export function decisionPanel(j: Item, state: State, done = false) {
  const b = j.brief;
  const choice = j.choice;
  const next = inbox(state.jobs).find((job) => job.id !== j.id);
  if (!b || j.pending) {
    const step = guidance(j);
    return `<section><h2>${esc(step.title)}</h2><p>${esc(j.doing || step.note)}</p>${btn("Open documents", "tab", "files")}</section>`;
  }
  const a = recommendationFor(b, j.answers);
  const q = a.blocker;
  const questions = openQuestions(j);
  const routes = state.tasks.filter((t) => t.jobId === j.id && t.status === "open");
  const pending = !!(q && !j.error);
  const saved = choice && !choice.review && !j.changed;
  const confirmed = a.answer && a.followed;
  const headlineText = j.error
    ? "Verify the failed check before deciding"
    : a.answer && !confirmed
      ? "Review the answer before committing"
      : headline(a.action);
  const context = [displayLabel(b.solicitation.district), displayLabel(b.solicitation.number)]
    .filter(Boolean)
    .join(" · ");
  const note = j.error
    ? "Last completed check"
    : a.answer && !confirmed
      ? "Original document recommendation"
      : "";
  const resolved = done && saved;
  return `<section class="decision">
 <header><div><strong>${esc(j.title)}</strong><small>${esc(context)}</small></div>
 ${j.event ? `<div class="deadline"><small>${esc(j.event.name.split(";")[0])}</small>${esc(dateLabel(j.event.when))} PT</div>` : ""}</header>
 ${choice ? `<div class="prior">${tag(choice.review ? "Reconsider" : j.changed ? "Changed" : "Saved", saved ? "" : "amber")} <b>${esc(choice.action)}</b>${choice.why === a.reason ? "" : ` · ${esc(choice.why)}`}<small>${esc(choice.owner)} · Revisit if ${esc(basisLabels[choice.basis].toLowerCase())} change.</small></div>` : ""}
 <div class="advice"><div class="eyebrow">${j.error ? "Check interrupted" : confirmed ? "Updated recommendation" : saved ? "Recommendation on file" : "AI recommendation"}</div>
 <h2>${esc(headlineText)}</h2>
 ${a.answer ? `<p><b>Your answer</b> · ${esc(a.answer)} ${!resolved && a.trigger ? btn("Edit", "answer", a.trigger.question, "link") : ""}</p>` : ""}
 <p>${note ? `<b>${note} · ${esc(headline(a.action))}</b> ` : ""}${esc(a.reason)}</p>
 ${!resolved && a.answer && a.paths.length ? `<details><summary>Change confirmed answer</summary>${paths(a.paths)}</details>` : ""}
 ${incomplete(j) ? `<div class="alert">${esc(j.error || b.gaps[0]?.problem || b.missing[0]?.document || "Some information is missing.")} ${btn("Check documents", "tab", "files", "link")}</div>` : ""}
 ${evidence(j, [...new Set([...b.recommendation.claimIds, ...(a.trigger?.claimIds ?? [])])], state.demo)}</div>
 ${
   resolved
     ? `<div class="ask"><b>${choice.action === "Watch" ? "Waiting for new information" : "Decision recorded"}</b><p>${choice.action === "Watch" && q ? "Return here when you have an answer." : "You can revisit this decision in Bid history."}</p><div class="buttons">${next ? btn("Next decision →", "job", next.id, "primary") : btn("Back to decisions", "nav", "Decisions", "primary")}${btn("Revisit", "tab", "decide")}</div></div>`
     : `<div class="ask">
 ${
   pending
     ? `<div class="eyebrow">What needs your input</div><h3>${esc(q.question)}</h3>
 ${a.paths.length ? `<small>Choose only a confirmed answer. It updates the recommendation.</small>${paths(a.paths)}` : `<p>${esc(q.why)}</p>`}
 <div class="buttons">${btn("Copy question", "copy", String(questions.indexOf(q)), "link")}${btn(a.paths.length ? "Other answer" : "Record answer", "answer", q.question, "link")}${btn("Wait for reply", "choice", "Watch", "link")}</div>
 <details><summary>Decide without an answer</summary>${choices(j, false)}</details>`
     : `<div class="eyebrow">${incomplete(j) ? "Verify before acting" : "Your call"}</div>
 <h3>${j.error ? "Keep this bid on hold?" : saved ? "Change your decision?" : "What should we do with this bid?"}</h3>
 ${choices(j, true)}<small>Internal decision only. Nothing is submitted or sent.</small>`
 }
 </div>`
 }
 <div class="handled"><b>Workflow</b> · ${j.files.length} document${j.files.length === 1 ? "" : "s"} on file · ${b.changes.length} change${b.changes.length === 1 ? "" : "s"} found
 ${routes.map((t) => `<span>${t.rule ? "Automatically assigned" : "Assigned"} to ${esc(t.action.to)}</span>`).join("")}
 <div>${btn("Supporting brief", "tab", "overview", "link")}${btn(`Questions (${questions.length})`, "tab", "questions", "link")}${btn("Documents", "tab", "files", "link")}</div></div>
 </section>`;
}
