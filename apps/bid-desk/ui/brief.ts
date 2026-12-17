import type { Brief } from "../desk/brief.ts";
import type { Item, State } from "../host/protocol.ts";
import { decisionPanel, evidence } from "./decision.ts";
import { btn, empty, esc, tag, time } from "./html.ts";
import {
  basisLabels,
  bidDeadline,
  dateLabel,
  displayLabel,
  incomplete,
  openQuestions,
  topic,
} from "./review.ts";

const tabs = {
  decide: "Recommendation",
  overview: "Supporting brief",
  questions: "Questions",

  files: "Documents",
};
export type Tab = keyof typeof tabs;
export const isTab = (s: string): s is Tab => Object.hasOwn(tabs, s);

function facts(b: Brief, j: Item, demo: boolean) {
  const groups = [
    [
      "Dates and deadlines",
      b.events.map((e) =>
        [e.name, dateLabel(e.when), e.mandatory ? "Required" : ""].filter(Boolean).join(" · "),
      ),
      b.events,
    ],
    [
      "Work to price",
      b.scope.map((s) => [s.work, s.site, s.basis, s.by].filter(Boolean).join(" · ")),
      b.scope,
    ],
    [
      "Bid requirements",
      b.requirements.map((r) => [r.text, r.binds, r.when].filter(Boolean).join(" · ")),
      b.requirements,
    ],
    ["Changes", b.changes.map((c) => c.text), b.changes],
    ["Locations", b.sites.map((s) => s.name), b.sites],
    [
      "Missing documents",
      b.missing.map((m) => [m.document, m.where].filter(Boolean).join(" · ")),
      b.missing,
    ],
  ] as const;
  return groups
    .map(
      ([label, lines, rows]) =>
        `<details class="group"><summary>${label}<span>${lines.length}</span></summary>${lines.map((line, i) => `<div class="line">${esc(line)}${evidence(j, rows[i].claimIds, demo)}</div>`).join("") || empty("No verified items. Check the original bid before relying on this.")}</details>`,
    )
    .join("");
}

function overview(j: Item, b: Brief, state: State) {
  const due = bidDeadline(b.events);
  const next = j.event;

  const source = (ids: string[]) => evidence(j, ids, state.demo);

  const events: [string, typeof next][] = [["Bid deadline", due]];
  if (next && (next.name !== due?.name || next.when !== due.when))
    events.unshift(["Next event", next]);
  const past =
    due && (due.when.length === 10 ? due.when < state.now.slice(0, 10) : due.when < state.now);
  return `<section class="sheet">
 <div class="lead"><div class="eyebrow">Document recommendation</div>
 <h2>${esc(b.recommendation.action)}</h2><p>${esc(b.recommendation.reason)}</p>
 ${source(b.recommendation.claimIds)}
 ${b.changes[0] ? `<p><strong>Change</strong> · ${esc(b.changes[0].text)}</p>${source(b.changes[0].claimIds)}` : ""}
 </div>
 <div class="dates">${events.map(([title, e]) => `<div><small>${title} · Pacific time ${past && title === "Bid deadline" ? tag("Past date", "amber") : ""}</small><strong>${e ? esc(dateLabel(e.when)) : "Verify in the bid documents"}</strong><p>${esc(e?.name)} ${e?.mandatory ? tag("Required", "amber") : ""}</p>${e ? source(e.claimIds) : ""}</div>`).join("")}</div>
 </section>
 <h2>Bid details</h2><section class="compact">${facts(b, j, state.demo)}
 ${state.settings.credentials ? `<details><summary>Compare company qualifications</summary><p>${esc(state.settings.credentials)}</p><small>Company notes. Confirm proof and expiration dates.</small></details>` : ""}
 ${j.previous ? `<details><summary>Compare versions</summary><div class="pair"><div><h3>Previous</h3>${facts(j.previous, j, state.demo)}</div><div><h3>Current</h3>${facts(b, j, state.demo)}</div></div></details>` : ""}
 ${j.changed ? btn("Mark changes reviewed", "seen", j.id, "link") : ""}</section>`;
}
function questionGroups(remaining: Brief["open"]) {
  const groups = new Map<string, string[]>();
  remaining.forEach((one, n) => {
    const label = topic(one.question);
    const entries = groups.get(label) ?? [];
    entries.push(`<div class="line">${btn(one.question, "question", String(n), "link")}</div>`);
    groups.set(label, entries);
  });
  return `<section class="compact">${Array.from(groups, ([label, buttons]) => `<details class="group"><summary>${label}<span>${buttons.length}</span></summary>${buttons.join("")}</details>`).join("")}</section>`;
}
function questions(j: Item, b: Brief, state: State, index: number) {
  const remaining = openQuestions(j);
  const i = index < remaining.length ? index : 0;
  const q = remaining[i];
  const answered = b.open.filter((one) => Object.hasOwn(j.answers, one.question));
  const tasks = state.tasks.filter((t) => t.jobId === j.id);
  return `<section class="sheet"><div class="lead">
 ${
   q
     ? `<header><div class="eyebrow">${topic(q.question)} · ${i + 1} of ${remaining.length} open</div>${remaining.length > 1 ? btn("Next question →", "question", String((i + 1) % remaining.length), "link") : ""}</header>
 <h2>${esc(q.question)}</h2><p>${esc(q.why)}</p>${evidence(j, q.claimIds, state.demo)}
 <div class="buttons">${btn("Copy question", "copy", String(i), "primary")}${btn("Record answer", "answer", q.question)}</div>
 <small>${state.demo ? "Ask the prime contractor before you price the connections." : "Paste the question into your own message."} Bid Deck sends nothing.</small>`
     : `<h2>${answered.length ? "All answers recorded" : "No open questions listed"}</h2><p>Check the requirements and any gaps before you decide.</p>`
 }
 </div><div class="next">These questions support the recommendation. You can decide without answering every one. ${btn("Back to recommendation", "tab", "decide")}</div></section>
 ${remaining.length > 1 ? questionGroups(remaining) : ""}
 ${answered.length ? `<section><h2>Answers from your team</h2>${answered.map((one) => `<div class="line"><b>${esc(one.question)}</b><p>${esc(j.answers[one.question])}</p>${btn("Edit answer", "answer", one.question, "link")}</div>`).join("")}</section>` : ""}
 ${
   tasks.length || j.situations.length
     ? `<section><h2>Internal review</h2><p>Track who is checking the cost. Assigning someone leaves the question open.</p>
 ${tasks.map((t) => `<p>${esc(t.action.to)} · ${esc(t.status)} ${t.rule ? esc(`Assigned by rule approved by ${t.rule.approver}`) : ""} ${t.rule && t.status === "open" ? btn("Override", "override", t.id) : ""}</p>`).join("")}
 ${j.situations.map((s, k) => `<div class="line">${esc(s.facts.work === "power" ? "Electrical connections" : s.facts.work)} ${btn("Assign review", "assign", String(k), "link")}</div>`).join("")}</section>`
     : ""
 }`;
}

function files(j: Item, state: State) {
  const b = j.brief;
  return `<section><header><h2>Bid documents</h2>${state.demo ? "" : j.pending ? btn("Stop check", "stop", j.id) : `<div>${btn("Add documents", "packet", j.id, "primary")}${btn("Check again", "check", j.id)}</div>`}</header>
 ${b?.gaps.map((g) => `<p class="alert">${esc(g.file)} · ${esc(g.problem)}</p>`).join("") ?? ""}
 ${b?.missing.map((m) => `<div class="line"><b>Find this document</b><p>${esc(m.document)} ${esc(m.where)}</p>${evidence(j, m.claimIds, state.demo)}</div>`).join("") ?? ""}
 ${j.files.map((f) => `<div class="line">${state.demo ? esc(f.title) : btn(f.title, "file", f.id, "link")} · ${esc(f.status)} · ${f.pages} pages · ${time(f.fetchedMs)}<small>${esc(f.supplied ? "Attached locally" : f.url)}</small></div>`).join("")}
 ${j.references?.map((url) => `<p>Reference only · ${esc(url)}</p>`).join("") ?? ""}
 ${b && !j.pending ? btn("Back to recommendation", "tab", "decide", "link") : ""}</section>
 <section><h2>Check history</h2><p>${esc(b?.coverage)} · ${j.steps} steps · ${esc(j.frequency)}</p>
 <p>Last attempt ${time(j.last)} · Last success ${time(j.success)} · Next ${j.next && !j.stopped ? time(j.next) : "Manual"}</p>
 ${state.demo || j.pending ? "" : btn("Edit schedule", "packet", j.id) + btn(j.stopped ? "Restore" : "Archive", j.stopped ? "restore" : "archive", j.id)}</section>`;
}
export function detail(
  j: Item,
  state: State,
  page: string,
  tab: Tab,
  index: number,
  done: boolean,
) {
  const b = j.brief;
  const active = j.pending || !b ? "files" : tab;
  if (active === "decide")
    return `<header>${btn(`← ${page}`, "back", "", "link")}${btn("Export brief", "export", j.id)}</header>${decisionPanel(j, state, done)}`;
  return (
    `<header class="project">` +
    `${btn(`← ${page}`, "back", "", "link")}<h1>${esc(j.title)}</h1>${b ? btn("Export brief", "export", j.id) : ""}</header><p>${esc([displayLabel(b?.solicitation.district), displayLabel(b?.solicitation.number), j.owner].filter(Boolean).join(" · "))}</p>
 ${j.pending ? `<p class="alert">Checking documents · ${j.steps} steps · ${esc(j.doing)}. Keep Bid Deck open.</p>` : ""}
 ${j.error ? `<p class="alert">${esc(j.error)} Any earlier results may be out of date.</p>` : ""}
 ${
   b && !j.pending
     ? `<nav class="steps">${Object.entries(tabs)
         .map(([key, label]) => btn(label, "tab", key, active === key ? "active" : ""))
         .join("")}</nav>
 ${incomplete(j) && active !== "files" ? `<div class="alert">Some documents or pages need review. ${btn("Review documents", "tab", "files", "link")}</div>` : ""}
 ${j.choice?.review ? `<div class="alert">Review your ${esc(j.choice.action)} decision. ${esc(basisLabels[j.choice.basis])} changed.</div>` : ""}`
     : ""
 }
 ${!b || active === "files" ? files(j, state) : active === "overview" ? overview(j, b, state) : questions(j, b, state, index)}`
  );
}
