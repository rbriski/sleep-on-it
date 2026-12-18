import { type DecisionCase, enumerate, pendingCases, unapplied } from "../desk/cases.ts";
import { recommendationFor } from "../desk/decision.ts";
import type { Opinion } from "../desk/response.ts";
import type { Item, State } from "../host/protocol.ts";
import { btn, esc, tag } from "./html.ts";
import { icon } from "./icons.ts";
import { bidDeadline, deadlinePassed, incomplete, topic } from "./review.ts";
import { count } from "./stages.ts";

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
export const headline = (action: string) =>
  Object.hasOwn(titles, action) ? titles[action] : action || "Verify this bid";
function currentOpinion(j: Item) {
  if (j.draft && !j.draftError && !unapplied(j.draft, j.answers).length) return j.draft.opinion;
}
const elapsed =
  "The submission deadline has passed. Verify a written extension before pursuing this bid.";
function suggested(j: Item, now: string) {
  if (j.brief && deadlinePassed(j.brief.events, now))
    return currentOpinion(j)?.recommend === "Pass" ? "Pass" : "Watch";
  if (!j.brief || j.error || incomplete(j)) return "Watch";
  const recommendation = currentOpinion(j)?.recommend;
  if (recommendation === "Pass") return recommendation;
  if (j.draftError || j.writing || pending(j).some((c) => c.level === "blocking")) return "Watch";
  if (recommendation) return recommendation;
  const advice = recommendationFor(j.brief, j.answers);
  if (advice.blocker || (advice.answer && !advice.followed)) return "Watch";
  if (advice.action === "recommend pass") return "Pass";
  if (["review for estimate", "explore as a sub"].includes(advice.action)) return "Pursue";
  return "Watch";
}
export function decisionReason(j: Item, action: string, now: string) {
  if (!j.brief || suggested(j, now) !== action) return "";
  if (deadlinePassed(j.brief.events, now)) return elapsed;
  const a = recommendationFor(j.brief, j.answers);
  return (
    j.error
      ? "Verify the failed document check."
      : incomplete(j)
        ? "Verify the missing information before deciding."
        : (currentOpinion(j)?.reason ??
          (a.answer && !a.followed ? "Review the team’s answer before deciding." : a.reason))
  ).slice(0, 500);
}

// A deferral must leave the question open. The same list supplies both
// the button labels and the lookup when the user chooses one.
function choices(c: DecisionCase) {
  // The initial brief has conditional outcomes, not reviewed answers. Also
  // guard existing drafts where a path could certify somebody else's decision.
  if (!c.opinion) return { ...c, options: [] };
  const options = c.options.filter(
    (o) =>
      !/^(?:yes|no)[.!]?$/i.test(o.answer.trim()) &&
      !/\b(?:accepts|approves|requires|agrees|authorizes|permits|confirms|(?:accepted|approved|authorized|confirmed) by)\b/i.test(
        o.answer,
      ) &&
      !/\b(?:buyer|district|agency|issuer|owner|authority|they|has|have|will) (?:accept|approve|agree|authorize|confirm|grant)(?:d|ed)?\b/i.test(
        o.answer,
      ) &&
      !/\b[A-Z]{2,} (?:accepted|approved|agreed|authorized|confirmed|granted)\b/.test(o.answer) &&
      !/^(?:(?:i(?: am|'m)? )?(?:unsure|not sure|don['’]t know)|unknown|tbd|pending|decide later|skip|(?:.* (?:remains?|is|are) )?(?:unconfirmed|unverified|not yet verified|undecided|unresolved))(?: yet)?[.!]?$/i.test(
        o.answer.trim(),
      ),
  );
  return options.length === c.options.length ? c : { ...c, options };
}
export function decisions(j: Item) {
  return (j.draft?.cases ?? (j.brief ? enumerate(j.brief) : [])).map(choices);
}
export function pending(j: Item) {
  return j.draft
    ? pendingCases(j.draft, j.answers).map(choices)
    : decisions(j).filter((c) => !Object.hasOwn(j.answers, c.question));
}
export function selectedDecision(j: Item, focus: string) {
  const open = pending(j);
  return open.find((c) => c.question === focus) ?? open[0];
}
function caseList(open: DecisionCase[], current: DecisionCase) {
  if (open.length <= 1) return "";
  const button = (c: DecisionCase) =>
    `<button type="button" data-action="case" data-id="${esc(c.question)}" title="${esc(c.question)}" aria-pressed="${current === c}" class="pick"><span>${esc(c.title)}</span></button>`;
  if (open.length <= 3)
    return `<div class="decisions-short" aria-label="Open decisions">${open.map(button).join("")}</div>`;
  return `<div class="index"><label class="search">${icon("search")}<input type="search" id="decision-search" aria-label="Find a decision" placeholder="Find a decision"></label>
 <div class="issues">${(["blocking", "important"] as const)
   .map((level) => {
     const group = open.filter((c) => c.level === level);
     return group.length
       ? `<div class="impact"><strong>${level === "blocking" ? "Blocking" : "Other decisions"} · ${group.length}</strong>${group.map(button).join("")}</div>`
       : "";
   })
   .join("")}<p class="no-results" hidden>No matching decisions.</p></div>
 <button type="button" id="more-decisions" data-action="moreDecisions" class="link" hidden>More decisions ↓</button></div>`;
}
function reasoning(o: Opinion) {
  return `<div class="tradeoffs">
  <p><b>Opportunity</b> · ${esc(o.opportunity)}</p>
  <p><b>Risk</b> · ${esc(o.risk)}</p>
  <p><b>Change course</b> · ${esc(o.reverse)}</p></div>`;
}
export function sourceIds(j: Item, sources: number[]) {
  return [...new Set(sources.flatMap((n) => j.draft?.basis.evidence[n - 1]?.claimIds ?? []))];
}
function deepDive(j: Item, s: State, q: DecisionCase | undefined, o: Opinion | undefined) {
  const ids = [
    ...new Set([
      ...(q?.claimIds ?? j.brief?.recommendation.claimIds ?? []),
      ...sourceIds(j, o?.sources ?? []),
    ]),
  ];
  const places = [
    ...new Set(
      ids.flatMap((id) =>
        j.sources[id] ? [`${j.sources[id].title} · p. ${j.sources[id].page}`] : [],
      ),
    ),
  ];
  return `<details class="analysis"><summary>Evidence and alternatives${places.length ? ` · ${count(places.length, "citation")}` : ""}</summary>
 ${q?.primary ? `<p>${esc(q.why)}</p>` : ""}
 ${o ? `<p><b>Still unknown</b> · ${esc(o.unknown)}</p>${o.alternatives.map((a) => `<p>${esc(a)}</p>`).join("")}` : ""}
 ${q?.options.map((a) => `<p><b>${esc(a.answer)}</b> · ${esc(a.effect)}</p>`).join("") ?? ""}
 ${j.draft?.basis.precedents.length ? `<details class="evidence"><summary>Related bids · Historical context</summary>${j.draft.basis.precedents.map((p) => `<p>${esc(p)}</p>`).join("")}</details>` : ""}
 ${evidence(j, ids, s.demo)}${q ? btn("Copy question and source", "copyCase", q.question, "link") : ""}
 </details>`;
}
function paths(j: Item, q: DecisionCase, open: DecisionCase[]) {
  if (j.error || j.pending) return "";
  return `<div class="buttons choices">${q.options.map((p, i) => `<button type="button" data-action="branch" data-answer="${esc(p.answer)}" title="${esc(p.effect)}" data-question="${esc(q.question)}" data-id="${i}" class="fact">${esc(p.answer)}</button>`).join("")}
 ${btn(q.options.length ? "Other answer" : "Record answer", "answer", q.question, q.options.length ? "" : "primary")}
 ${open.length > 1 ? btn("Next decision →", "nextCase", q.question, "link") : ""}</div>`;
}
export function bidChoices(j: Item, now: string) {
  const pick = suggested(j, now);
  return `<div class="buttons">${[pick, ...["Watch", "Pursue", "Pass"].filter((a) => a !== pick)].map((a) => btn(a === "Watch" ? "Watch for now" : a === "Pass" ? "Pass on bid" : "Pursue bid", "choice", a)).join("")}</div>`;
}
function byline(j: Item, c: DecisionCase) {
  const id = j.draft?.sections.find((s) => s.id === c.sections[0])?.clerk;
  if (c.title === "Crew availability" && j.brief?.made === "sample") return "Estimator";
  return id
    ? {
        qualifications: "Qualifications",
        terms: "Terms",
        estimating: "Estimator",
        scope: "Scope clerk",
      }[id]
    : topic(c.question);
}

export function decisionPanel(j: Item, s: State, focus = "") {
  const b = j.brief;
  if (!b || j.pending) return "";
  const advice = recommendationFor(b, j.answers);
  const open = pending(j);
  const q = open.find((c) => c.question === focus) ?? (open[0] as DecisionCase | undefined);
  const late = deadlinePassed(b.events, s.now);
  const overall = late && currentOpinion(j)?.recommend !== "Pass" ? undefined : currentOpinion(j);
  const opinion = q ? q.opinion : overall;
  const answered = Object.keys(j.answers).length;
  const primary = q?.primary || !q;
  const title =
    late && !q && !overall
      ? "Verify an extension before pursuing"
      : primary
        ? opinion?.stance || headline(advice.action)
        : q.opinion?.stance || "Wait for confirmation before committing";
  const reason =
    late && !q && !overall
      ? elapsed
      : q
        ? q.primary
          ? advice.reason
          : q.why
        : overall?.reason || advice.reason;
  const subtitle = q
    ? `${byline(j, q)} · ${q.title === q.question ? "Decision needed" : q.title}`
    : "Bid recommendation";
  const checking = j.writing && !s.demo;
  const preliminary = checking
    ? "Preliminary recommendation · Clerks are still checking this bid"
    : "";
  const context =
    late && (q || overall)
      ? `<div class="recommendation"><b>${elapsed}</b></div>`
      : q && !primary
        ? `<div class="recommendation">${preliminary || "Bid recommendation"} · <b>${esc(overall?.stance || headline(advice.action))}</b></div>`
        : preliminary
          ? `<div class="recommendation">${preliminary}</div>`
          : "";
  const actions = q ? paths(j, q, open) : "";
  const attached =
    q?.sections.flatMap((id) => j.draft?.sections.find((p) => p.id === id)?.title ?? []) ?? [];
  const blocking = open.filter((c) => c.level === "blocking").length;
  const score = `<div class="toolbar decision-total"><h2>${open.length ? count(open.length, "open decision") : answered ? "Decisions reviewed" : "Recommendation"}</h2>
 <div class="buttons">${blocking ? tag(`${blocking} blocking`, "amber") : ""}${answered ? btn(`${answered} answered`, "answers", "", "link") : ""}${btn("View draft ↓", "jump", "", "link")}</div></div>`;
  return `<section id="decisions">${score}${context}
 <div class="selection ${open.length > 3 ? "many" : ""}">
 ${q ? caseList(open, q) : ""}
 <div class="callout ${q || overall?.recommend === "Watch" || j.choice?.review || j.draftError ? "" : "clear"}">
 <div class="kicker">${esc(subtitle)}</div>
 <h2>${esc(title)}</h2><p>${esc(reason)}</p>
 ${q && !q.opinion ? `<p><b>${esc(q.question)}</b></p>` : ""}
 ${opinion ? reasoning(opinion) : q ? `<p><b>Risk</b> · ${esc(primary ? q.why : "The response depends on an unconfirmed answer.")}</p><small>${j.writing ? "The decision analyst is weighing alternatives." : "No verified tradeoff analysis yet. Check the source before committing."}</small>` : ""}
 ${attached.length ? `<small class="impact-note">Affects ${esc(attached.join(" · "))}</small>` : ""}
 ${late && !q && !overall ? evidence(j, bidDeadline(b.events)?.claimIds ?? [], s.demo) : deepDive(j, s, q, opinion)}
 ${q && opinion ? `<p class="prompt"><b>${esc(q.question)}</b></p>` : ""}
 ${actions}
 </div></div></section>`;
}
export function answerHistory(j: Item) {
  return decisions(j)
    .filter((c) => Object.hasOwn(j.answers, c.question))
    .map(
      (c) =>
        `<div class="line"><b>${esc(c.question)}</b><p>${esc(j.answers[c.question])}</p>${btn("Change answer", "answer", c.question, "link")}</div>`,
    )
    .join("");
}
