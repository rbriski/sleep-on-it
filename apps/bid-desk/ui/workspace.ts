import type { Lead, Search } from "../desk/discovery.ts";
import type { Item, State } from "../host/protocol.ts";
import { pending } from "./decision.ts";
import { btn, esc, tag, time } from "./html.ts";
import { icon, logo } from "./icons.ts";
import {
  bidDeadline,
  dateLabel,
  deadlinePassed,
  displayLabel,
  guidance,
  inbox,
  projectName,
} from "./review.ts";
import { count } from "./stages.ts";

export type Screen = "workflow" | "bids" | "find";
export function top(s: State, screen: Screen) {
  const link = (a: Screen, title: string, glyph: "book" | "flow" | "search") =>
    `<button type="button" data-action="nav" data-id="${a}" ${a === screen ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${title}</span></button>`;
  const example = s.settings.id === "demo" && s.jobs.length > 0 && screen !== "find";
  const tools = s.starting
    ? ""
    : s.demo
      ? `<div class="demo-tag">Fictional sample</div>${btn("Exit sample", "company", "", "link")}`
      : `${example ? '<div class="demo-tag">Example profile</div>' : ""}<button type="button" data-action="settings">${icon("settings")}<span>Settings</span></button>`;
  return `<div class="top"><nav aria-label="Main"><button class="brand" type="button" data-action="nav" data-id="workflow">${logo}Bid Deck</button>
 ${link("find", "Find bids", "search")}${link("workflow", "Workflow", "flow")}${link("bids", "Bids", "book")}
 <div class="spacer"></div>${tools}</nav></div>`;
}

export function firstJob(s: State) {
  return inbox(s.jobs)[0] ?? s.jobs.find((j) => !j.stopped);
}
function listEntry(j: Item, now: string) {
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
            : j.choice?.action || (open.length ? "" : "Reviewed");
  const summary = open.length ? count(open.length, "open decision") : "";
  const expired =
    j.brief && deadlinePassed(j.brief.events, now) ? bidDeadline(j.brief.events) : undefined;
  const detail = expired
    ? `Deadline passed · ${dateLabel(expired.when, expired.zone)}`
    : j.event
      ? `${j.event.name} · ${dateLabel(j.event.when, j.event.zone)}`
      : "";
  const note =
    j.error ||
    j.draftError ||
    j.doing ||
    open[0]?.title ||
    j.draft?.opinion?.stance ||
    guidance(j).title;
  return `<button class="record" type="button" data-action="job" data-id="${esc(j.id)}">
 <span><small>${esc(displayLabel(j.brief?.solicitation.district) || "Bid documents")}</small><strong>${esc(projectName(j))}</strong><small>${esc(detail)}</small></span>
 <span>${esc(note)}</span><span>${tag(status || summary, j.choice?.review || j.error || open.length ? "amber" : "")}<small>${status && summary}</small></span>${icon("next")}</button>`;
}
export function bids(s: State) {
  const live = s.jobs.filter((j) => !j.stopped);
  const archived = s.jobs.filter((j) => j.stopped);
  return `<section class="workspace"><header class="project"><div><small>${s.demo ? "Sample projects" : "Business history"}</small><h1>Bids</h1></div>
 ${s.demo ? "" : btn("Add bid", "packet", "", "primary")}</header>
 ${
   s.jobs.length
     ? `<label class="search">${icon("search")}<input type="search" id="bid-search" placeholder="Find a bid or buyer" aria-label="Find a bid or buyer"></label><div class="records">${live.map((j) => listEntry(j, s.now)).join("")}</div>
 ${archived.length ? `<details><summary>Archived · ${archived.length}</summary>${archived.map((j) => listEntry(j, s.now)).join("")}</details>` : ""}<p class="no-results" hidden>No matching bids.</p>`
     : `<p>No bids yet. The clerks can find opportunities and check the documents for you.</p>${btn("Find bids", "nav", "find")}`
 }</section>`;
}
function controls(s: State, result?: Search) {
  if (s.demo) return "";
  if (s.starting)
    return `<p role="status">Live search is starting. You can explore a sample now.</p>${btn("Try a sample bid", "demo", "", "primary")}`;
  if (!s.connected)
    return `<p>Connect ChatGPT to search public listings and check them against the profile.</p>
      <div class="buttons">${btn("Connect ChatGPT", "connect", "", "primary")}${s.settings.id === "demo" && !result ? btn("Try a sample bid", "demo") : ""}</div>`;
  if (result?.running) return "";
  const sources = s.settings.business?.sources.length ?? 0;
  return `<section class="search-setup">
    <div><b>${esc(s.settings.trades.join(" · "))}</b><small>${esc(s.settings.territory || "Any region")} · ${esc(s.settings.role)}</small>
    ${
      sources
        ? `<label class="check"><input id="web" type="checkbox" ${result?.web === false ? "" : "checked"}>Also search the public web using your offers and region</label>
      <label class="check"><input id="auto" type="checkbox">Automatically check up to three matching PDFs on your listed sites</label>`
        : "<p>Search the public web using your offers and region.</p>"
    }
    </div>${btn(result ? "Search again" : "Search for bids", "discover", "", "primary")}</section>`;
}

function sources(s: State, result?: Search) {
  const rows =
    result?.sources ??
    (result
      ? []
      : (s.settings.business?.sources.map((url) => ({ url, status: "queued", added: 0 })) ?? []));
  const reading = result?.running && result.phase === "pages";
  const names = rows
    .map((r) => {
      const url = new URL(r.url);
      const state =
        r.status === "read"
          ? r.added
            ? count(r.added, "listing")
            : "No additional listings"
          : r.status === "failed"
            ? "Could not read"
            : result && !result.running
              ? "Interrupted"
              : r.status === "reading"
                ? "Reading…"
                : result
                  ? "Queued"
                  : "Ready";
      return `<li class="${r.status}"><span>${esc(url.hostname + url.pathname)}</span><b>${state}</b></li>`;
    })
    .join("");
  if (!names && !result?.web) return "";
  const web = result?.web
    ? `<li><span>Public web</span><b>${result.running && result.phase !== "match" ? (reading ? "Queued" : "Searching…") : count(result.leads.filter((l) => l.origin === "Web search").length, "listing")}</b></li>`
    : "";
  const label = rows.length ? count(rows.length, "public listing page") : "";
  return `<details class="sources" ${reading || (s.demo && rows.length <= 3) ? "open" : ""}><summary>${[label, result?.web && "Public web"].filter(Boolean).join(" · ")}</summary><ul>${names}${web}</ul></details>`;
}
function pipeline(result: Search | undefined, linked: Map<string, Item>) {
  const find = result?.running && result.phase !== "match";
  const match = result?.running && !find;
  const complete = result && !result.running;
  const leads = result?.leads ?? [];
  const likely = leads.filter((l) => l.match === "Likely").length;
  const byTitle = leads.filter((l) => l.assessed === false).length;
  const other = leads.length - likely;
  const jobs = [...new Set(linked.values())];
  const checked = jobs.filter((j) => j.brief && !j.error && !j.pending).length;
  const checking = jobs.filter((j) => j.pending).length;
  const failed = jobs.filter((j) => j.error && !j.pending).length;
  const finder = find
    ? result.phase === "web"
      ? "Searching the web…"
      : "Reading listings…"
    : result
      ? count(leads.length, "listing")
      : "Find postings";
  const fit = match
    ? "Comparing listings…"
    : find
      ? "Waiting"
      : complete
        ? count(likely, "likely match", "likely matches")
        : "Check fit";
  const comparison = byTitle
    ? byTitle === leads.length
      ? "Based on titles only"
      : `${byTitle} by title only`
    : leads.some((l) => l.assessed)
      ? "By work, region and role"
      : "";
  const detail = complete
    ? [comparison, other && `${other} for review`].filter(Boolean).join(" · ") ||
      (leads.length ? "See the match details below." : "No listings to compare.")
    : "Compare the work, region and your role.";
  const collector = result?.running
    ? "Waiting"
    : checking
      ? `${count(checking, "bid")} in progress`
      : checked
        ? `${count(checked, "bid")} checked`
        : failed
          ? "Check interrupted"
          : complete
            ? leads.length
              ? "Choose documents"
              : "No documents"
            : "Get documents";
  const next = failed
    ? count(failed, "interrupted check")
    : checking
      ? checked
        ? `${count(checked, "bid")} checked`
        : "Checking the selected documents."
      : checked
        ? "Passed the PDFs to the Sorter."
        : result?.auto && result.running
          ? "Up to three matching PDFs."
          : "Open selected PDFs for the Sorter.";
  const step = (name: string, title: string, text: string, live = false) =>
    `<li class="${live ? "active" : ""}"><span>${name}</span><strong>${esc(title)}</strong><small>${esc(text)}</small></li>`;
  return `<ol class="pipeline" aria-label="How bids reach the workflow" aria-live="polite">
  ${step("Bid finder", finder, find ? `${count(leads.length, "listing")} collected` : "Read public pages for bid links.", find)}
  ${step("Matching clerk", fit, detail, match)}
  ${step("Collector", collector, next, !!checking)}
  </ol>`;
}
function row(s: State, lead: Lead, j?: Item) {
  const pdf = /\.pdf(?:[?#]|$)/i.test(lead.url);
  const open = j && pending(j).length;
  const label =
    j?.pending || j?.error || j?.stopped || !open
      ? "View workflow"
      : `Review ${count(open, "decision")}`;
  const title = s.demo
    ? (j?.brief?.solicitation.district ??
      s.jobs.find((x) => x.listing?.origin === lead.origin)?.brief?.solicitation.district)
    : undefined;
  const start = s.demo && j?.id === "sample-0";
  const ready = !s.demo && s.connected;
  const attached = lead.attachments ?? [];
  const check = ready
    ? btn(
        attached.length ? `Check ${1 + attached.length} PDFs` : pdf ? "Check PDF" : "Add documents",
        "lead",
        lead.url,
      )
    : "";
  return `<article class="lead-row"><div>
    ${tag(lead.match === "Likely" ? "Likely match" : "Needs review", lead.match === "Likely" ? "green" : "")}
    <small>${esc(title || new URL(lead.url).hostname)} · ${pdf ? "PDF" : "Posting"}${lead.assessed === false ? " · Title only" : ""}</small>
    <h3>${esc(lead.title)}</h3>${attached.length ? `<small>Bid documents · ${attached.map((l) => esc(l.title.split(/\s+[-–—·|]\s+/).at(-1))).join(" · ")}</small>` : ""}<p>${esc(lead.why)}</p>
  </div><div class="lead-actions">
    ${j ? btn(label, "job", j.id, start ? "primary" : "") : check}
    ${s.demo ? (start ? btn("Watch the walkthrough", "play", j.id, "link") : "") : btn("Open posting", "posting", lead.url, "link")}
  </div></article>`;
}
function listings(s: State, leads: Lead[], linked: Map<string, Item>) {
  if (!leads.length) return "<p>No public listings found. Try another source or add a bid.</p>";
  const render = (l: Lead) => row(s, l, linked.get(l.url));
  const visible = (l: Lead) => l.match === "Likely" || linked.has(l.url);
  const rest = leads.filter((l) => !visible(l));
  if (s.demo || rest.length <= 5 || rest.length === leads.length) return leads.map(render).join("");
  return `${leads.filter(visible).map(render).join("")}<details class="sources"><summary>${rest.length} other listings for review</summary>${rest.map(render).join("")}</details>`;
}
export function discover(s: State) {
  const result = s.search;
  const linked = new Map<string, Item>();
  const links = new Set(result?.leads.map((l) => l.url));
  for (const j of s.jobs) {
    for (const url of [j.listing?.url, ...j.documents.map((d) => d.url), ...(j.references ?? [])]) {
      if (url && links.has(url) && !linked.has(url)) linked.set(url, j);
    }
  }
  const name = s.settings.business?.name;
  const subtitle = [
    s.demo ? "Fictional search" : s.settings.id === "demo" ? "Example profile" : "",
    name,
  ]
    .filter(Boolean)
    .join(" · ");
  const stale =
    result?.profileVersion != null && result.profileVersion !== (s.settings.revision ?? 0);
  return `<section class="workspace find">
    <header class="project"><div><small>${esc(subtitle)}</small><h1>Find bids</h1></div>
    ${!s.demo && s.connected ? btn("Add a bid", "packet") : ""}</header>
    ${s.demo ? '<p class="tour-note">Start with the auditorium bid or watch how the clerks found an $8,000 wiring decision. The walkthrough uses saved examples and leaves your answers alone.</p>' : controls(s, result)}
    ${pipeline(result, linked)}${sources(s, result)}
    ${stale ? '<p class="alert">These results used an earlier profile. Search again to check the fit.</p>' : ""}
    ${result?.errors.map((t) => `<p class="alert">${esc(t)}</p>`).join("") ?? ""}
    ${
      result && !result.running
        ? `<div class="toolbar"><h2>Opportunities</h2><small>${s.demo ? "Sample results" : time(result.at)}</small></div>
      ${listings(s, result.leads, linked)}`
        : ""
    }
  </section>`;
}
