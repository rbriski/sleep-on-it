import { businessOf } from "../desk/profile.ts";
import type { Item, State } from "../host/protocol.ts";
import { pending } from "./decision.ts";
import { btn, esc, tag, time } from "./html.ts";
import { icon, logo } from "./icons.ts";
import { dateLabel, displayLabel, guidance, inbox } from "./review.ts";
import { count } from "./stages.ts";

export type Screen = "workflow" | "bids" | "find" | "profile";
export function top(s: State, screen: Screen) {
  const name = s.settings.business?.name || "Business profile";
  const link = (a: Screen, title: string, glyph: "book" | "flow" | "search" | "profile") =>
    `<button type="button" data-action="nav" data-id="${a}" ${a === screen ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${esc(title)}</span></button>`;
  return `<div class="top"><nav><button class="brand" type="button" data-action="nav" data-id="workflow">${logo}Bid Deck</button>
 ${link("workflow", "Workflow", "flow")}${link("bids", "Bids", "book")}${!s.demo ? link("find", "Find bids", "search") : ""}
 <div class="spacer"></div>${s.demo ? `<div class="demo-tag">Fictional bid</div>${btn("Exit sample", "company", "", "link")}` : ""}
 ${link("profile", name, "profile")}</nav></div>`;
}
export function firstJob(s: State) {
  return inbox(s.jobs)[0] ?? s.jobs.find((j) => !j.stopped);
}
function listEntry(j: Item) {
  const open = pending(j);
  const status = j.pending
    ? "Checking"
    : j.error
      ? "Interrupted"
      : j.stopped
        ? "Archived"
        : j.choice?.review
          ? "Review again"
          : j.writing
            ? "Drafting"
            : j.choice?.action || "Reviewed";
  const detail = j.event ? `${j.event.name} · ${dateLabel(j.event.when)}` : "";
  const note =
    j.error ||
    j.draftError ||
    j.doing ||
    open[0]?.title ||
    j.draft?.opinion?.stance ||
    guidance(j).title;
  return `<button class="record" type="button" data-action="job" data-id="${esc(j.id)}">
 <span><small>${esc(displayLabel(j.brief?.solicitation.district) || "Bid documents")}</small><strong>${esc(j.title)}</strong><small>${esc(detail)}</small></span>
 <span>${esc(note)}</span><span>${tag(status, j.choice?.review || j.error ? "amber" : "")}<small>${open.length ? count(open.length, "open decision") : ""}</small></span>${icon("next")}</button>`;
}
export function bids(s: State) {
  const live = s.jobs.filter((j) => !j.stopped);
  const archived = s.jobs.filter((j) => j.stopped);
  return `<section class="workspace"><header class="project"><div><small>${s.demo ? "Sample projects" : "Business history"}</small><h1>Bids</h1></div>
 ${s.demo ? "" : btn("Add bid", "packet", "", "primary")}</header>
 ${
   s.jobs.length
     ? `<label class="search">${icon("search")}<input type="search" id="bid-search" placeholder="Find a bid or buyer" aria-label="Find a bid or buyer"></label><div class="records">${live.map(listEntry).join("")}</div>
 ${archived.length ? `<details><summary>Archived · ${archived.length}</summary>${archived.map(listEntry).join("")}</details>` : ""}<p class="no-results" hidden>No matching bids.</p>`
     : `<p>No bids yet. The clerks can find opportunities and check the documents for you.</p>${btn("Find bids", "nav", "find")}`
 }</section>`;
}
export function profile(s: State) {
  const b = s.configured ? businessOf(s.settings) : undefined;
  const fields = b
    ? [
        ["Products and services", b.offers.join(" · ")],
        ["Region", b.region],
        ["Role", b.role],
        ["Good fit", b.preferences],
        ["Qualifications", b.qualifications],
        ["Capacity", b.capacity],
        ["Pricing", b.pricing],
        ["Risk", b.risk],
        ["Experience", b.references],
        ["Public listing pages", b.sources.join("\n")],
      ]
    : [];
  return `<section class="workspace"><header class="project"><div><small>${s.demo ? "Example business profile" : "Business profile"}</small><h1>${esc(b?.name || "Tell the clerks where to start")}</h1></div>
 ${s.demo ? "" : btn(b ? "Update profile" : "Load business profile", "setup", "", "primary")}</header>
 ${
   b
     ? `<div class="profile-list">${fields
         .filter(([, v]) => v)
         .map(([title, v]) => `<div><b>${esc(title)}</b><p>${esc(v)}</p></div>`)
         .join("")}</div>`
     : "<p>Import a prebuilt JSON file. The profile guides matching, the decision analyst and the response writer.</p>"
 }
 <div class="buttons tools">${btn("Copy example profile", "template")}${s.demo ? btn("Exit sample", "company") : b ? btn("Find bids", "nav", "find", "primary") : btn("Try a sample bid", "demo")}</div>
 ${s.demo ? "" : `<section class="final"><h2>ChatGPT</h2><p>${s.connected ? "Connected." : "Connect to run the AI clerks."} Bid documents, profile information and relevant past decisions are shared with the model for analysis. Public search queries use your offers and region.</p>${s.connected ? btn("Disconnect", "disconnect") : btn("Connect ChatGPT", "connect")}</section>`}
 ${s.boards.length ? `<h2>Watched pages</h2>${s.boards.map((b) => `<div class="line"><b>${esc(b.title)}</b><small>${esc(b.url)}</small>${btn("Stop watching", "unwatch", b.url)}</div>`).join("")}` : ""}</section>`;
}
export function discover(s: State) {
  const result = s.search;
  const has = s.settings.business?.sources.length;
  const ready = s.configured && s.connected;
  const n = result?.leads.filter((l) => l.match === "Likely").length ?? 0;
  return `<section class="workspace find"><header class="project"><div><small>Bid finder &nbsp; → &nbsp; Matching clerk</small><h1>Find bids</h1></div>${ready ? btn("Add a bid", "packet") : ""}</header>
 <section class="search-setup">
 ${s.configured ? `<h2>${esc(s.settings.trades.join(" · "))}</h2><p>${esc(s.settings.territory || "Any region")} · ${esc(s.settings.role)} · ${count(has ?? 0, "listing page")}</p>` : "<p>Load your business profile to tell the finder what to look for.</p>"}
 ${
   !s.configured
     ? btn("Load business profile", "setup", "", "primary")
     : !s.connected
       ? btn("Connect ChatGPT", "connect", "", "primary")
       : result?.running
         ? `<p role="status">Checking public listings and matching them to your business…</p>`
         : `<label class="check"><input id="web" type="checkbox" checked>Search the public web using your offers and region</label>
 ${has ? `<label class="check"><input id="auto" type="checkbox">Automatically check up to three matching PDFs hosted on your listed sites</label>` : ""}
 <div class="buttons tools">${btn(result ? "Search again" : "Search for bids", "discover", "", "primary")}${btn("Review profile", "nav", "profile", "link")}</div>`
 }</section>
 ${
   result
     ? `<div class="toolbar"><h2>${n} likely matches</h2><small>${time(result.at)} · ${result.leads.length} listings</small></div>
 ${result.errors.map((t) => `<p class="alert">${esc(t)}</p>`).join("")}
 ${
   result.leads
     .map((l) => {
       const j = s.jobs.find((j) => j.documents.some((d) => d.url === l.url));
       return `<div class="lead-row"><div>${tag(l.match, l.match === "Likely" ? "green" : "")} <small>${esc(new URL(l.url).hostname)}</small><h3>${esc(l.title)}</h3><p>${esc(l.why)}</p></div>
 <div class="buttons">${btn("Open posting", "posting", l.url, "link") + (j ? btn("View workflow", "job", j.id) : btn(/\.pdf(?:[?#]|$)/i.test(l.url) ? "Check PDF" : "Add documents", "lead", l.url))}</div></div>`;
     })
     .join("") ||
   (!result.running ? "<p>No leads found. Try a different source or attach a PDF.</p>" : "")
 }`
     : ""
 }</section>`;
}
