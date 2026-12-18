import type { DecisionCase } from "../desk/cases.ts";
import type { Part } from "../desk/response.ts";
import type { Item, State } from "../host/protocol.ts";
import { evidence, pending, sourceIds } from "./decision.ts";
import { btn, esc, tag } from "./html.ts";
import { icon } from "./icons.ts";
import { count, type Stage } from "./stages.ts";

const labels = {
  preview: "Preview",
  done: "Finished",
  reused: "Reused",
  attention: "Review",
  running: "Working",
  waiting: "Waiting",
  failed: "Interrupted",
  skipped: "Skipped",
};

export function findings(j: Item, p: Part, demo: boolean) {
  const f = p.findings;
  if (!f) return "";
  return `<div class="finding"><p>${esc(f.text)}</p>
  ${f.missing ? `<p class="need">${esc(f.missing)}</p>` : ""}
  ${evidence(j, sourceIds(j, f.sources), demo)}</div>`;
}

export function listingSource(j: Item) {
  const lead = j.listing;
  if (!lead) return `<p class="result">${esc(j.origin)}</p>`;
  const kind = /\.pdf(?:[?#]|$)/i.test(lead.url) ? "Bid PDF" : "Posting";
  return `<dl class="origin"><div><dt>${lead.origin === "Web search" ? "Search" : "Public listing page"}</dt><dd>${esc(lead.origin)}</dd></div>
  <div><dt>${kind}</dt><dd>${esc(lead.url)}</dd></div>
  ${(lead.attachments ?? []).map((file) => `<div><dt>Related PDF</dt><dd>${esc(file.url)}</dd></div>`).join("")}</dl>`;
}

function assignment(j: Item, c: Stage) {
  const b = j.brief;
  if (c.id === "find") return listingSource(j);
  if (c.id === "match" && j.listing)
    return `<div class="result"><b>${j.listing.match === "Likely" ? "Likely match" : "Needs review"}${j.listing.assessed === false ? " · Title only" : ""}</b><p>${esc(j.listing.why)}</p></div>`;
  if (c.status === "running" || j.pending) {
    const a = j.activity[c.id];
    return `<div class="result"><b>${esc(c.note)}</b>${a ? `<p>${a.done} finished · ${a.running} in progress${a.failed ? ` · ${a.failed} interrupted` : ""}</p>` : ""}</div>`;
  }
  if (!b) return "";
  const d = j.draft;
  const facts: Partial<Record<Stage["id"], string[]>> = {
    match: b.scope.map((k) => k.work),
    collect: j.files.map((f) => `${f.title} · ${count(f.pages, "page")}`),
    screen: [`${j.totals.sorted} sorted, ${j.totals.readable} readable`],
    read: b.scope.map((k) => k.work),
    check: [`${j.totals.supported} supported · ${j.totals.rejected} rejected`],
    compare: b.changes.map((k) => k.text),
    brief: [b.recommendation.reason],
    write: d?.sections.filter((p) => p.text).map((p) => p.title),
    verify: c.verified,
    audit: d?.audit,
    discuss: d?.comments.map((c) => c.question),
  };
  const rows = facts[c.id];
  if (!rows?.length) return `<p class="result">${esc(c.note)}</p>`;
  return `<ul class="result">${rows.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
}

function links(j: Item, c: Stage, selected?: DecisionCase) {
  const parts = j.draft?.sections.filter((p) => p.clerk === c.id);
  const open = pending(j).filter(
    (k) => c.id === "assess" || parts?.some((p) => k.sections.includes(p.id)),
  );
  if (!open.length) return "";
  const actions = open
    .sort(
      (a, b) =>
        Number(b.question === selected?.question) - Number(a.question === selected?.question),
    )
    .slice(0, 3)
    .map((k) => btn(k.title, "focusCase", k.question, "link"))
    .join("");
  return `<div class="clerk-questions"><b>${count(open.length, "open decision")}</b>${actions}${open.length > 3 ? btn("All decisions", "allCases", "", "link") : ""}</div>`;
}

function work(s: State, j: Item, c: Stage, selected?: DecisionCase) {
  if (c.status === "waiting" || c.status === "skipped" || c.stale)
    return `<p class="result">${esc(c.note)}</p>`;
  if (c.status === "failed")
    return `<p class="alert">${esc(j.error || j.draftError || c.note)}</p>`;
  const sent = j.pending
    ? []
    : (j.draft?.sections.filter((p) => p.clerk === c.id && p.findings) ?? []);
  const notes = sent
    .map(
      (p) => `<section class="clerk-note">
    <div class="toolbar"><h3>${esc(p.title)}</h3>
    ${sent.length > 1 ? btn("Show in draft", "locate", p.id, "link") : btn(`Open ${p.title}`, "section", p.id, "link")}</div>
    ${findings(j, p, s.demo)}
    </section>`,
    )
    .join("");
  const decisions = links(j, c, selected);
  return (notes || (decisions && c.id === "assess" ? "" : assignment(j, c))) + decisions;
}

export function handoff(s: State, c: Stage, j?: Item, selected?: DecisionCase) {
  const tint =
    c.status === "attention" || c.status === "failed"
      ? "amber"
      : c.status === "done"
        ? "green"
        : "blue";
  return `<dialog id="clerk-report" aria-labelledby="clerk-name">
    <header><div><h2 id="clerk-name">${esc(c.name)}</h2>${tag(labels[c.status], tint)}</div>${btn("Close", "closeClerk", "", "link")}</header>
    <div class="route"><span>Passes to</span>${icon("right")}<b>${esc(c.handoff)}</b></div>
    <p class="assignment">${esc(c.task)}</p>
    ${j ? work(s, j, c, selected) : ""}
  </dialog>`;
}
