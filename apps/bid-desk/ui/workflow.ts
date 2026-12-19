import type { DecisionCase } from "../desk/cases.ts";
import type { Item, State } from "../host/protocol.ts";
import { decisionPanel, selectedDecision } from "./decision.ts";
import { handoff, listingSource } from "./handoff.ts";
import { btn, esc, tag } from "./html.ts";
import { icon } from "./icons.ts";
import { draftPages, review } from "./response.ts";
import { bidDeadline, dateLabel, displayLabel, incomplete, projectName } from "./review.ts";
import { count, type Stage, stages } from "./stages.ts";

function clerk(c: Stage, focus: string, j?: Item, selected?: DecisionCase) {
  const linked =
    c.status === "attention" && selected
      ? j?.draft?.sections.find((p) => p.clerk === c.id && selected.sections.includes(p.id))
      : undefined;
  const connected = !!linked && !c.stale;
  const note =
    connected && selected
      ? (selected.primary ? linked.findings?.label : undefined) || selected.title
      : c.status === "running" && j?.pending
        ? ((
            {
              screen: `${j.totals.sorted} of ${j.totals.readable} sorted`,
              read: count(j.totals.claims, "claim"),
              check: `${j.totals.supported} verified`,
            } as Partial<Record<Stage["id"], string>>
          )[c.id] ?? c.note)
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
  return `<div class="node ${c.status} ${connected ? "responding" : ""} ${expanded ? "expanded" : ""}"><button type="button" data-action="clerk" data-id="${c.id}" aria-expanded="${expanded}" aria-haspopup="dialog" title="${esc(note)}">
 <span class="orb" aria-hidden="true">${glyph}</span><span><b>${esc(c.name)}</b><small>${esc(note)}</small></span>${icon("next")}</button>
</div>`;
}
function rail(s: State, list: Stage[], focus: string, j?: Item, question = "") {
  const selected = j && selectedDecision(j, question);
  const chosen = list.find((c) => c.id === focus);
  const n = list.filter((c) => c.status === "running").length;
  return `<aside class="rail" aria-label="Clerk workflow"><div class="toolbar"><h2>Clerks</h2>${n ? tag(`${n} working`, "blue") : ""}</div>${list.map((c) => clerk(c, focus, j, selected)).join("")}${chosen ? handoff(s, chosen, j, selected) : ""}</aside>`;
}
function welcome(s: State) {
  const example = s.settings.id === "demo";
  const sampleFirst = example && !s.connected;
  const profile = example
    ? `<div class="kicker">Example profile</div>
       <h1>${esc(s.settings.business?.name)}</h1>
       <p>You’re bidding for a fictional California subcontractor that installs stage rigging, curtains, lighting and AV systems in schools and community theaters.</p>
       <p class="capacity">One installation crew &nbsp;·&nbsp; Typical bids under $100,000</p>`
    : `<div class="kicker">Your workflow</div>
       <h1>Find work for ${esc(s.settings.business?.name || "your business")}.</h1>
       <p>The clerks can look for public opportunities or get started with a bid you already have.</p>`;
  const live = s.starting
    ? '<small role="status">The sample is ready. Live search and PDF review are starting…</small>'
    : s.connected
      ? btn("Find bids", "nav", "find", "primary") + btn("Add a bid", "packet")
      : btn("Connect ChatGPT", "connect", "", sampleFirst ? "" : "primary");
  const sample = `<section class="sample-intro">
    <div class="kicker">Sample bid · No sign-in needed</div>
    <h2>Who pays for the wiring?</h2>
    <p>A school needs the stage wired. Has the electrician already priced that work? See how your answer changes the scope, price and terms of the bid.</p>
    <div class="mini"><div><b>Scope clerk</b><small>Page 5 · Addendum 1</small></div>${icon("right")}<div><b>Estimator</b><small>$8,000 at stake</small></div>${icon("right")}<div><b>Writer</b><small>6 response sections</small></div></div>
    ${btn("Try a sample bid", "demo", "", sampleFirst ? "primary" : "")}</section>`;
  const actions = `<div class="buttons">${live}${sampleFirst && !s.starting ? "<small>Search real listings or check a PDF using Northline’s profile.</small>" : ""}</div>`;
  return `<div class="welcome">${profile}${example ? sample + actions : actions + sample}</div>`;
}
function underway(j: Item, list: Stage[]) {
  const running = list.filter((c) => c.status === "running");
  const next = running.at(-1)?.handoff;
  const t = j.totals;
  const counts =
    j.pending && t.readable
      ? [
          `${t.sorted} of ${t.readable} pages sorted`,
          t.claims && `${t.supported + t.rejected} of ${t.claims} claims checked`,
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
  return `<section class="progress"><div class="kicker">Document check</div><h2>${j.error ? "Check interrupted" : running.length ? `${count(running.length, "clerk")} working` : counts ? "Checking the documents" : "Preparing the documents"}</h2>
 ${counts ? `<small>${counts}</small>` : ""}
 ${running.map((c) => `<div class="running-task">${icon("flow")}<b>${esc(c.name)}</b><span>${esc(c.note)}</span></div>`).join("")}
 <p>${j.error ? esc(j.error) : next ? `Next → ${esc(next)}. Keep Bid Deck open while the clerks work.` : "Keep Bid Deck open. As the evidence is checked, the writer will start your response."}</p>
 <div class="buttons">${j.pending ? btn("Stop check", "stop", j.id) : btn("Retry", "check", j.id)}</div></section>`;
}
function header(j: Item) {
  const due = bidDeadline(j.brief?.events ?? []);
  const who = [
    displayLabel(j.brief?.solicitation.district),
    displayLabel(j.brief?.solicitation.number),
  ].filter(Boolean);
  const event = due ?? j.event;
  return `<header class="project"><div><small>${esc(who.join("  /  ") || "Bid documents")}</small>
 <h1>${esc(projectName(j))}</h1>${event ? `<small>${due ? "Bid due" : esc(event.name)} · ${esc(dateLabel(event.when, event.zone))}</small>` : ""}</div>
 <div class="buttons"> ${j.brief && !j.pending ? btn("Bid details", "tab", "overview") : ""}${btn("Documents", "tab", "files")}</div></header>`;
}
function alerts(s: State, j: Item) {
  const stale = !s.demo && (j.profileVersion ?? 0) !== (s.settings.revision ?? 0);
  const missing = j.brief?.missing[0]?.document;
  const gap = j.error || j.brief?.gaps[0]?.problem || (missing && `Could not verify “${missing}”.`);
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
      `The Bid finder read the public listings from ${j.brief?.solicitation.district || "the buyer"}. The Matching clerk flagged ${j.brief?.scope[0]?.work.toLowerCase() ?? "a service"} and passed the PDF to the Collector.`,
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
    { find: "Reading public bid pages", match: j.brief?.scope[0]?.work || "Matching services" },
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
          cases: [],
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
  return `<div class="layout replay">${rail(s, visible, focus, preview)}<div class="board">
 <div class="callout clear"><div class="kicker">Fictional replay · ${frame + 1} of 6 · ${name}</div><h2>${title}</h2><p>${esc(body)}</p>
 <div class="buttons">${btn("Next", "advance", "", "primary") + btn(paused ? "Resume" : "Pause", "pause") + btn("Skip to decisions", "finish", "", "link")}</div></div>
 ${frame === 0 ? listingSource(j) : `<div inert>${draftPages(s, preview)}</div>`}</div></div>`;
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
  if (!j) return `<div class="layout intro">${rail(s, list, focus)}${welcome(s)}</div>`;
  if (s.demo && frame >= 0 && frame < 6)
    return header(j) + playback(s, j, list, frame, focus, paused);
  const contents =
    !j.brief || j.pending || j.error
      ? underway(j, list)
      : alerts(s, j) +
        decisionPanel(j, s, decision) +
        draftPages(s, j, selectedDecision(j, decision)) +
        review(s, j);
  return (
    header(j) +
    `<div class="layout">${rail(s, list, focus, j, decision)}<div class="board">${contents}</div></div>`
  );
}
