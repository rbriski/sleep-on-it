import { type DecisionCase, forSection, reviewNotes } from "../desk/cases.ts";
import type { Part } from "../desk/response.ts";
import type { Item, State } from "../host/protocol.ts";
import { bidChoices, evidence, sourceIds } from "./decision.ts";
import { findings } from "./handoff.ts";
import { btn, esc, tag, time } from "./html.ts";
import { dateLabel, displayLabel } from "./review.ts";
import { clerkName, count, pageChecks } from "./stages.ts";

const labels = {
  waiting: "Waiting",
  writing: "Writing",
  checking: "Checking",
  checked: "Verified",
  review: "Review",
  blocked: "Needs input",
};
const row = (label: string, value: string, narrative = false) =>
  `<span class="doc-row${narrative ? " narrative" : ""}"><span>${esc(label)}</span><b>${esc(value)}</b></span>`;
function snippet(p: Part, j: Item, demo: boolean) {
  if (!p.text)
    return `<span class="skeleton" aria-hidden="true"><i></i><i></i><i></i></span><span class="placeholder">${esc(p.reason)}</span>`;
  if (demo && !p.manual && p.history.length) {
    const lines = p.text.split("\n");
    const base = p.history[0].text.split("\n").length;
    const extra = lines.slice(base);
    const before = p.history.at(-1)?.text.split("\n") ?? [];
    const addition = extra.find((line) => !before.includes(line)) ?? extra.at(-1);
    return (
      preview({ ...p, text: lines.slice(0, base).join("\n") }, j, demo) +
      (addition ? `<span class="doc-change">${esc(addition)}</span>` : "")
    );
  }
  return preview(p, j, demo);
}
function columns(text: string, limit?: number) {
  if (!/[ \t]{2,}/.test(text)) return "";
  const items = text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [label, ...values] = line.trim().split(/[ \t]{2,}/);
      return [label, values.join(" · ")];
    });
  if (!items.every(([label, value]) => label && value)) return "";
  const narrative = (label: string, value: string) =>
    !!limit && (label.length > 22 || value.length > 28 || label.length + value.length > 40);
  const shown =
    limit && items.slice(0, limit).some(([l, v]) => narrative(l, v)) ? Math.min(3, limit) : limit;
  return items
    .slice(0, shown)
    .map(([label, value]) => row(label, value, narrative(label, value)))
    .join("");
}
function wording(p: Part) {
  const rows = !p.manual && p.id === "pricing" && columns(p.text);
  return rows
    ? `<div class="quote">${rows}</div>`
    : `<div class="prose">${esc(p.text || "Waiting for the writer.")}</div>`;
}
function preview(p: Part, j: Item, demo: boolean) {
  const text = `<span class="excerpt">${esc(p.text)}</span>`;
  if (p.manual) return text;
  const tabular = ["pricing", "schedule", "submission", "qualifications"].includes(p.id);
  if (tabular && (!demo || p.id === "pricing")) {
    const rows = columns(p.text, 5);
    if (rows) return rows;
  }
  if (demo && p.id === "qualifications")
    return (
      row("AV installations", "14") +
      row("School projects", "8") +
      row("Lead technician", "CTS") +
      (p.text.includes("confirmed site walk")
        ? row("Prime", "Attended")
        : p.text.includes("eligible prime")
          ? row("Prime", "Needed")
          : "")
    );
  if (demo && p.id === "schedule")
    return (
      `<span class="doc-row lead-date">Site walk<b>${esc(dateLabel(j.brief?.events[0]?.when ?? "", j.brief?.events[0]?.zone))}</b></span>` +
      ["Order", "Install", "Test"]
        .map(
          (t, i) => `<span class="doc-row">${t}<span class="timeline t${i}"><i></i></span></span>`,
        )
        .join("") +
      (p.text.includes("Crew available")
        ? row("Crew", "Available")
        : p.text.includes("Alternate dates")
          ? row("Crew", "Reschedule")
          : "")
    );
  if (demo && p.id === "submission")
    return (
      row(
        "Site walk",
        p.text.includes("attendance confirmed")
          ? "Confirmed"
          : p.text.includes("Find an eligible")
            ? "New prime"
            : "Pending",
      ) +
      row("Addendum 1", "Required") +
      row("Signature", "By bidder")
    );
  if (tabular && p.text.includes("\n")) {
    const lines = p.text.split("\n").filter(Boolean);
    return lines
      .slice(0, 4)
      .map((t) => `<span class="doc-line">${esc(t)}</span>`)
      .join("");
  }
  return text;
}
function status(p: Part, open: DecisionCase[], updating: boolean) {
  if (updating) return "Updating";
  if (p.proposal) return "Compare revision";
  if (open.length && ["blocked", "checked", "review"].includes(p.status))
    return p.text ? "Drafted" : "Needs input";
  return labels[p.status];
}
function page(j: Item, p: Part, n: number, s: State, stale: boolean, selected?: DecisionCase) {
  const d = j.draft;
  if (!d) return "";
  const open = forSection(d, j.answers, p.id);
  const active = selected?.sections.includes(p.id);
  const updating = !!j.writing && ((p.status === "waiting" && !!p.text) || stale);
  const label = stale && !updating ? "Recheck" : status(p, open, updating);
  const color = active
    ? "needs"
    : updating || ["writing", "checking"].includes(p.status)
      ? "live"
      : stale
        ? "review"
        : p.status === "checked" && !open.length
          ? "ok"
          : p.status === "waiting"
            ? "blank"
            : open.length
              ? "partial"
              : "review";
  const links = open.length
    ? `<button type="button" class="link" data-action="related" data-id="${esc(p.id)}" aria-label="${count(open.length, "open decision")} affecting ${esc(p.title)}">${open.length} open</button>`
    : "";
  const site =
    j.brief && j.brief.sites.length > 1
      ? count(j.brief.sites.length, "site")
      : displayLabel(j.brief?.sites[0]?.name) ||
        displayLabel(j.brief?.solicitation.number) ||
        j.title;
  return `<div class="page ${color}"><button class="sheet" type="button" data-action="section" data-id="${esc(p.id)}" aria-label="Open ${esc(p.title)} · ${label}${open.length ? ` · ${open.length} open` : ""}">
 <span class="page-index">0${n + 1} / ${esc(site)}</span><strong>${esc(p.title)}</strong>
 <span class="preview">${snippet(p, j, s.demo)}</span></button>
 <div class="page-caption"><span>${label}</span>${links}</div></div>`;
}
export function answerUpdate(s: State, j: Item, titles: string[]) {
  if (!titles.length) return "Answer saved";
  const action = s.demo
    ? "Revised"
    : j.draftError
      ? "Awaiting a recheck"
      : j.refreshDraft
        ? "Queued for recheck"
        : j.writing
          ? "Rechecking"
          : pageChecks(s, j).stale.size
            ? "Awaiting a recheck"
            : "Rechecked";
  return `Answer saved · ${action} · ${titles.join(" · ")}`;
}
export function draftPages(s: State, j: Item, q?: DecisionCase) {
  const d = j.draft;
  if (!d)
    return j.pending || j.error
      ? ""
      : `<div class="blank-draft" id="draft"><h2>Response draft</h2><p>The writer can start with the evidence in this bid.</p>${btn("Prepare response", "draft", j.id, "primary")}</div>`;
  const checks = pageChecks(s, j);
  const ready = checks.verified.size;
  const drafted = d.sections.filter((p) => p.text.trim()).length;
  const hasCopy = drafted > 0;
  const writing = j.writing ? ` · ${j.refreshDraft ? "Answer queued" : "In progress"}` : "";
  return `<section id="draft"><div class="toolbar"><h2>Response draft</h2><span>${drafted} drafted · ${ready} of ${d.sections.length} sections verified${writing}</span></div>
 <div id="response-update" role="status"></div>
 <div class="pages">${d.sections.map((p, n) => page(j, p, n, s, checks.stale.has(p.id), q)).join("")}</div>
 <div class="toolbar draft-actions"><div class="buttons">${(hasCopy ? btn("Read full draft", "full") : "") + (j.writing ? btn("Stop", "stop", j.id) : s.demo ? "" : btn("Refresh draft", "draft", j.id, "link"))}</div>
 ${hasCopy && !j.writing && !j.error && !j.draftError && !checks.stale.size ? btn("Export draft", "exportDraft", j.id, "link") : ""}</div></section>`;
}
export function review(s: State, j: Item) {
  const d = j.draft;
  const issues = reviewNotes(d, j.answers) ?? [];
  return `<section class="final"><div class="toolbar"><h2>Final review</h2><small>${j.choice ? esc(j.choice.action) + (j.choice.review ? " · Review again" : " · Recorded") : "You decide"}</small></div>
 ${
   issues.length
     ? `<div class="audit">${issues
         .slice(0, 3)
         .map((item) => `<p>${esc(item)}</p>`)
         .join("")}</div>`
     : `<p>${d?.audit ? "No additional issues flagged. Verify the final price and signature." : "The final reviewer checks the complete draft. You can record your intent at any time."}</p>`
 }
 ${d?.audit?.length ? btn("See the final reviewer’s findings", "clerk", "audit", "link") : ""}
 ${j.choice ? `<p><b>${j.choice.review ? "Review your choice" : "Your decision"}</b> · ${esc(j.choice.why)}</p>` : ""}
 ${!j.error ? bidChoices(j, s.now) : ""}<small>These choices stay in Bid Deck. Nothing is submitted.</small></section>
 ${!s.demo && d ? discussion(j, s) : ""}`;
}
function discussion(j: Item, s: State) {
  const enabled =
    s.connected &&
    !j.pending &&
    !j.error &&
    !j.writing &&
    !j.draftError &&
    !pageChecks(s, j).stale.size;
  const comments = j.draft?.comments ?? [];
  if (!enabled && !comments.length) return "";
  const lines = comments.map((c, i) => {
    const running =
      j.writing && (j.writing === c.run || j.activity.discuss?.running) && comments.at(-1) === c;
    const retry = !c.earlier && !c.answer && enabled;
    return `<div class="line">${c.earlier ? "<small>Earlier packet or business profile</small>" : ""}<b>${esc(c.question)}</b>
      <p>${esc(c.answer || (running ? "Revisiting the evidence…" : "The follow-up did not finish."))}</p>
      ${retry ? btn("Retry question", "retryDiscussion", String(i), "link") : ""}
      ${evidence(j, sourceIds(j, c.sources), false)}</div>`;
  });
  return `<section class="discussion"><div class="toolbar"><h2>Ask the analyst</h2>${enabled ? btn("Ask a follow-up", "discuss") : ""}</div>
 ${lines.join("") || "<p>Challenge a recommendation or ask what would change it.</p>"}</section>`;
}

export function related(j: Item, id: string) {
  const open = j.draft ? forSection(j.draft, j.answers, id) : [];
  if (!open.length) return "";
  const rows = open
    .map(
      (c) => `<button type="button" class="link" data-action="case" data-id="${esc(c.question)}">
    <span><b>${esc(c.title)}</b><small>${esc(c.opinion?.stance || c.why)}</small></span>
    ${c.level === "blocking" ? tag("Blocking", "amber") : ""}</button>`,
    )
    .join("");
  return `<div class="links decisions-for-section"><b>${count(open.length, "open decision")}</b>${rows}</div>`;
}
export function section(s: State, j: Item, p: Part) {
  const canEdit = !j.pending && !j.writing;
  const article = `<article class="section-detail"${canEdit ? "" : ` data-updating="${esc(p.id)}"`}>`;
  const stale = pageChecks(s, j).stale.has(p.id);
  const open = j.draft ? forSection(j.draft, j.answers, p.id).length : 0;
  const clerk = clerkName(p.clerk);
  // Before the writer finishes, this section opens on the current handoff.
  // Earlier copy can remain available without presenting it as today's draft.
  if (j.writing && !stale && p.findings && (p.status === "waiting" || p.status === "writing"))
    return `${article}<div class="kicker">${esc(clerk)} → Response writer</div>
    <p>Waiting for new wording.</p>${findings(j, p, s.demo)}
    ${p.text ? `<details><summary>Earlier wording</summary><div class="prose">${esc(p.text)}</div></details>` : ""}</article>`;
  const clerkSources = new Set(p.findings?.sources);
  const unique = [...p.sources, ...(p.proposal?.sources ?? [])].filter(
    (id) => !clerkSources.has(id),
  );
  const reference =
    p.references.length || unique.length
      ? `<details><summary>Draft sources</summary>${p.references.map((t) => `<p>${esc(t)}</p>`).join("")}${evidence(j, sourceIds(j, unique), s.demo)}</details>`
      : "";
  return `${article}
 <p class="status-line">${stale ? "Earlier wording. Recheck this section before using it." : open ? btn(count(open, "open decision"), "related", p.id, "link") : esc(p.reason)}</p>
 ${wording(p)}
 <div class="buttons">${canEdit ? btn("Edit section", "edit", p.id) : "<small>Editing opens when the check finishes.</small>"}
 ${p.findings && !stale ? btn(`See ${clerk} findings`, "clerk", p.clerk, "link") : ""}</div>
 ${p.proposal ? `<h3>Suggested revision</h3><div class="prose">${esc(p.proposal.text)}</div><p>${esc(p.proposal.reason)}</p>${canEdit ? btn("Use this revision", "accept", p.id, "primary") : ""}` : ""}
 ${reference}
 ${
   p.history.length
     ? `<details><summary>Earlier versions · ${p.history.length}</summary>${[...p.history]
         .reverse()
         .map(
           (h) =>
             `<div class="line"><small>${time(h.at)} · ${h.manual ? "Your edit" : "Response writer"}</small><div class="prose">${esc(h.text)}</div></div>`,
         )
         .join("")}</details>`
     : ""
 }</article>`;
}
export function fullDraft(j: Item) {
  const d = j.draft;
  if (!d) return "";
  const links = (p: Part) => {
    const n = forSection(d, j.answers, p.id).length;
    return n
      ? btn(`${count(n, "open decision")} affecting ${p.title}`, "related", p.id, "link")
      : `<small>${esc(p.reason)}</small>`;
  };
  const notes = [...d.basis.gaps, ...(reviewNotes(d, j.answers) ?? ["Final check pending."])];
  return `<div class="reading"><small>Draft for review · ${esc(d.basis.business.name)}</small>${d.sections.map((p) => `<h3>${esc(p.title)}</h3>${wording(p)}${links(p)}`).join("")}
 ${notes.length ? `<h3>Review notes</h3>${notes.map((issue) => `<p>${esc(issue)}</p>`).join("")}` : ""}</div>`;
}
