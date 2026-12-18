import type { DecisionCase } from "../desk/cases.ts";
import type { Item, State } from "../host/protocol.ts";
import { decisionPanel, pending, selectedDecision } from "./decision.ts";
import { btn, esc, tag } from "./html.ts";
import { icon } from "./icons.ts";
import { draftPages, review } from "./response.ts";
import { bidDeadline, dateLabel, displayLabel, incomplete } from "./review.ts";
import { count, type Stage, stages } from "./stages.ts";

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
function insight(j: Item | undefined, c: Stage, selected?: DecisionCase) {
  if (!j || c.status === "waiting" || c.status === "skipped") return "";
  if (j.pending || c.status === "running") {
    const a = j.activity[c.id];
    if (!a) return "";
    return `<p class="result">${a.done} finished · ${a.running} in progress${a.failed ? ` · ${a.failed} interrupted` : ""}</p>`;
  }
  const b = j.brief,
    d = j.draft;
  if (!b) return "";
  const facts: Partial<Record<Stage["id"], string[]>> = {
    find: [j.origin || "Public listing"],
    match: b.scope.map((k) => k.work),
    collect: j.files.map((f) => `${f.title} · ${count(f.pages, "page")}`),
    screen: [`${j.totals.sorted} sorted, ${j.totals.readable} readable`],
    read: b.scope.map((k) => k.work),
    check: [`${j.totals.supported} supported · ${j.totals.rejected} rejected`],
    compare: b.changes.map((k) => k.text),
    brief: [b.recommendation.reason],
    scope: b.scope.map((k) => k.work),
    qualifications: b.requirements.map((k) => k.text),
    terms: b.changes.map((k) => k.text),
    estimating: d?.sections.find((p) => p.id === "pricing")?.text.split("\n"),
    assess: d?.opinion ? [d.opinion.stance] : [],
    write: d?.sections.filter((p) => p.text).map((p) => p.title),
    verify: c.verified,
    audit: d?.audit,
    discuss: d?.comments.map((c) => c.question),
  };
  const affected = d?.sections.filter((p) => p.clerk === c.id);
  const linked = pending(j).filter((k) => affected?.some((p) => k.sections.includes(p.id)));
  const decisions = c.id === "assess" ? pending(j) : linked;
  const links = decisions
    .sort(
      (a, b) =>
        Number(b.question === selected?.question) - Number(a.question === selected?.question),
    )
    .slice(0, 3)
    .map((k) => btn(k.title, "focusCase", k.question, "link"))
    .join("");
  const sent = affected?.filter((p) => p.findings) ?? [];
  const notes =
    sent
      .map(
        (p) => `<div class="clerk-note">
    ${sent.length > 1 ? `<b>${esc(p.title)}</b>` : btn(p.title, "section", p.id, "link")}
    <p>${esc(p.findings?.text)}</p>${p.findings?.missing ? `<p class="need">${esc(p.findings.missing)}</p>` : ""}</div>`,
      )
      .join("") +
    (sent.length > 1 ? btn(`View ${count(sent.length, "section")}`, "handoff", c.id, "link") : "");
  const answers = links
    ? `<div class="clerk-questions"><b>${count(decisions.length, "open decision")}</b>${links}${decisions.length > 3 ? btn("All decisions", "allCases", "", "link") : ""}</div>`
    : "";
  if (notes || (answers && c.id === "assess")) return notes + answers;
  return (
    answers +
    (facts[c.id] ?? [])
      .slice(0, c.id === "estimating" ? 5 : 3)
      .map((t) => `<p class="result">${esc(t)}</p>`)
      .join("")
  );
}
function clerk(c: Stage, focus: string, j?: Item, selected?: DecisionCase) {
  const linked =
    c.status === "attention" && selected
      ? j?.draft?.sections.find((p) => p.clerk === c.id && selected.sections.includes(p.id))
      : undefined;
  const connected = !!linked && !c.stale;
  const note =
    connected && selected
      ? (selected.primary ? linked.findings?.label : undefined) || selected.title
      : c.note;
  const expanded = c.id === focus;
  const glyph =
    c.status === "done" || c.status === "reused"
      ? icon("check")
      : c.status === "attention" || c.status === "failed"
        ? "!"
        : c.status === "skipped"
          ? "–"
          : "";
  return `<div class="node ${c.status} ${connected ? "responding" : ""} ${expanded ? "expanded" : ""}"><button type="button" data-action="clerk" data-id="${c.id}" aria-expanded="${expanded}" title="${esc(note)}">
 <span class="orb" aria-hidden="true">${glyph}</span><span><b>${esc(c.name)}</b><small>${esc(note)}</small></span>${icon("next")}</button>
 ${expanded ? `<div class="handoff"><strong>${labels[c.status]}</strong><p>${esc(c.task)}</p>${insight(j, c, selected)}<p><b>Passes to</b><br>${esc(c.handoff)}</p></div>` : ""}</div>`;
}
function rail(list: Stage[], focus: string, j?: Item, question = "") {
  const selected = j && selectedDecision(j, question);
  const n = list.filter((c) => c.status === "running").length;
  return `<aside class="rail" aria-label="Clerk workflow"><div class="toolbar"><h2>Clerks</h2>${n ? tag(`${n} working`, "blue") : ""}</div>${list.map((c) => clerk(c, focus, j, selected)).join("")}</aside>`;
}
function welcome(s: State) {
  const setup = !s.configured;
  return `<div class="welcome">
 <div class="kicker">Bid Deck &nbsp; / &nbsp; Your workflow</div>
 <h1>${setup ? "Start with your business." : `Find work for ${esc(s.settings.business?.name || "your business")}.`}</h1>
 <p>${setup ? "Load a business profile so the clerks know what you offer, where you work and what could rule out a bid." : "The clerks can look for public opportunities or get started with a bid you already have."}</p>
 <div class="buttons">${setup ? btn("Load business profile", "setup", "", "primary") : s.connected ? btn("Find bids", "nav", "find", "primary") + btn("Add bid", "packet") : btn("Connect ChatGPT", "connect", "", "primary")}</div>
 <div class="sample-intro"><div class="kicker">Fictional walkthrough · No account needed</div><h2>Who pays for the wiring?</h2><p>Watch the clerks find an $8,000 decision in an addendum, then see your answer change three parts of the response.</p>
 <div class="mini"><div><b>Scope clerk</b><small>Page 5 · Addendum 1</small></div>${icon("right")}<div><b>Estimator</b><small>$8,000 at stake</small></div>${icon("right")}<div><b>Writer</b><small>6 response sections</small></div></div>
 ${btn("Try a sample bid", "demo")}</div></div>`;
}
function underway(j: Item, list: Stage[]) {
  const running = list.filter((c) => c.status === "running");
  return `<section class="progress"><div class="kicker">Document check</div><h2>${j.error ? "Check interrupted" : running.length ? `${count(running.length, "clerk")} working` : "Preparing the documents"}</h2>
 ${running.map((c) => `<div class="running-task">${icon("flow")}<b>${esc(c.name)}</b><span>${esc(c.note)}</span></div>`).join("")}
 <p>${j.error ? esc(j.error) : "Keep Bid Deck open. As the evidence is checked, the writer will start your response."}</p>
 <div class="buttons">${btn("Check documents", "tab", "files") + (j.pending ? btn("Stop check", "stop", j.id) : btn("Retry", "check", j.id))}</div></section>`;
}
function header(j: Item, s: State) {
  const due = bidDeadline(j.brief?.events ?? []);
  const who = [
    displayLabel(j.brief?.solicitation.district),
    displayLabel(j.brief?.solicitation.number),
  ].filter(Boolean);
  const event = due ?? j.event;
  return `<header class="project"><div><small>${esc(who.join("  /  ") || "Bid documents")}</small>
 <h1>${esc(j.title)}</h1>${event ? `<small>${due ? "Bid due" : esc(event.name)} · ${esc(dateLabel(event.when))} PT</small>` : ""}</div>
 <div class="buttons">${s.demo ? btn("Replay clerks", "play", "", "link") : ""}${j.brief && !j.pending ? btn("Bid details", "tab", "overview") : ""}${btn("Documents", "tab", "files")}</div></header>`;
}
function alerts(s: State, j: Item) {
  const stale = !s.demo && (j.profileVersion ?? 0) !== (s.settings.revision ?? 0);
  const gap = j.error || j.brief?.gaps[0]?.problem || j.brief?.missing[0]?.document;
  return [
    !s.demo && !s.connected
      ? `Reconnect to continue AI checks. ${btn("Connect ChatGPT", "connect", "", "link")}`
      : "",
    stale ? `The profile changed. ${btn("Recheck this bid", "check", j.id, "link")}` : "",
    incomplete(j)
      ? `${esc(gap || "Some pages are missing.")} ${btn("Review documents", "tab", "files", "link")}`
      : "",
    j.draftError ? `${esc(j.draftError)} ${btn("Retry", "draft", j.id, "link")}` : "",
    j.choice?.review ? "Review your earlier decision. The evidence or an answer changed." : "",
    j.refreshDraft ? "Answer saved. The writer will apply it when this check finishes." : "",
  ]
    .filter(Boolean)
    .map((text) => `<p class="alert">${text}</p>`)
    .join("");
}

// The sample replay reveals saved fictional content. Live progress comes only from the ledger.
function playback(s: State, j: Item, list: Stage[], frame: number, focus: string, paused: boolean) {
  const steps = [
    [
      "Matching clerk",
      "Find the work",
      `The Bid finder found the district posting. Matching identified ${j.brief?.scope[0]?.work.toLowerCase() ?? "a service"} in the company's profile.`,
      0,
    ],
    [
      "Reader and Checker",
      "Check the wording",
      "The Reader found a change to electrical work. The Checker is comparing it with page 5.",
      0,
    ],
    [
      "Briefer",
      "Identify the pricing risk",
      "The prime must provide the connections. The addendum leaves the subcontractor unnamed.",
      0,
    ],
    [
      "Response writer",
      "Draft supported sections",
      "The writer can describe the work while the Estimator checks the cost of the connections.",
      3,
    ],
    [
      "Estimator",
      "Check the estimate",
      "The wiring allowance affects scope, pricing and terms. The other sections can proceed.",
      4,
    ],
    [
      "Final reviewer",
      "Hand decisions to you",
      "Six sections are drafted. The reviewer checks for conflicts and missing information before you decide.",
      6,
    ],
  ] as const;
  const [name, title, body, n] = steps[frame];
  const active: Partial<Record<Stage["id"], string>>[] = [
    { find: "District posting", match: j.brief?.scope[0]?.work || "Matching services" },
    {
      collect: "Reading the PDF",
      screen: "Sorting by topic",
      read: "Electrical connections",
      check: "Page 5 · Addendum 1",
    },
    { brief: "Who prices the wiring?" },
    {
      scope: "Connection limits",
      qualifications: "Mandatory site walk",
      terms: "Addendum 1",
      estimating: "Checking wiring costs",
      assess: "Cost and risk",
      write: `${n} sections drafted`,
    },
    {
      estimating: j.id === "sample-0" ? "Quote Q-17 · $8,000" : "Supplier quote needed",
      assess: "Pricing alternatives",
      write: `${n} sections drafted`,
      verify: "Dates and scope",
    },
    { verify: "Price and exceptions", audit: "Checking for omissions" },
  ];
  const visible = list.map((c): Stage => {
    const note = active[frame][c.id];
    if (note) return { ...c, status: "running", note };
    if (active.slice(frame + 1).some((set) => set[c.id]) || (c.id === "compare" && frame < 2))
      return { ...c, note: "Waiting", status: "waiting" };
    return c;
  });
  const draft = j.draft;
  const preview = {
    ...j,
    draft: draft
      ? {
          ...draft,
          sections: draft.sections.map((p, i) =>
            i < n
              ? p
              : {
                  ...p,
                  findings: undefined,
                  text: "",
                  status: "waiting" as const,
                  reason: "Awaiting the writer",
                },
          ),
        }
      : undefined,
  };
  return `<div class="layout replay">${rail(visible, focus, preview)}<div class="board">
 <div class="callout clear"><div class="kicker">Fictional replay · ${frame + 1} of 6 · ${name}</div><h2>${title}</h2><p>${esc(body)}</p>
 <div class="buttons">${btn("Next", "advance", "", "primary") + btn(paused ? "Resume" : "Pause", "pause") + btn("Skip to decisions", "finish", "", "link")}</div></div>
 <div inert>${draftPages(s, preview)}</div></div></div>`;
}
export function workflow(
  s: State,
  j?: Item,
  focus = "",
  decision = "",
  frame = -1,
  paused = false,
) {
  const list = stages(s, j);
  if (!j) return `<div class="layout intro">${rail(list, focus)}${welcome(s)}</div>`;
  if (s.demo && frame >= 0 && frame < 6)
    return header(j, s) + playback(s, j, list, frame, focus, paused);
  const contents =
    !j.brief || j.pending || j.error
      ? underway(j, list)
      : alerts(s, j) +
        decisionPanel(j, s, decision) +
        draftPages(s, j, selectedDecision(j, decision)) +
        review(s, j);
  return (
    header(j, s) +
    `<div class="layout">${rail(list, focus, j, decision)}<div class="board">${contents}</div></div>`
  );
}
