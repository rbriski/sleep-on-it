import { priorities, recommendationFor } from "../desk/decision.ts";
import type { Command, Item, State } from "../host/protocol.ts";
import { detail, isTab, type Tab } from "./brief.ts";
import { decisionPanel, decisionReason } from "./decision.ts";
import { btn, empty, esc, tag, time } from "./html.ts";
import {
  basisLabels,
  dateLabel,
  displayLabel,
  inbox,
  incomplete,
  openQuestions,
  requestText,
} from "./review.ts";

declare global {
  interface Window {
    deck: {
      copy(text: string): Promise<void>;
      state(): Promise<State | undefined>;
      send(command: Command): Promise<void>;
    };
  }
}
const root = document.querySelector("#root") as HTMLElement;
const notice = document.querySelector("#notice") as HTMLElement;
const dialog = document.querySelector("dialog") as HTMLDialogElement;
let tab: Tab = "decide",
  index = 0,
  done = false;
let state: State;
let setupRequested = false;
let page = "Decisions",
  selected = "",
  filter = "",
  query = "",
  serialized = "",
  sending = false,
  version = 0;

const field = (label: string, name: string, value = "", type = "text", required = true) =>
  `<label>${esc(label)}<input type="${type}" name="${name}" value="${esc(value)}" ${required ? "required" : ""} maxlength="500"/></label>`;
const area = (label: string, name: string, value = "", required = false) =>
  `<label>${esc(label)}<textarea name="${name}" rows="3" ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
const pick = (label: string, name: string, items: string[], value = "") =>
  `<label>${label}<select name="${name}">${items.map((t) => `<option ${t === value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;

const current = () => state.jobs.find((j) => j.id === selected);
const status = (j: Item) =>
  j.pending
    ? "Checking"
    : j.stopped
      ? "Archived"
      : j.choice?.review
        ? "Review"
        : (j.choice?.action ?? "New");

function message(text: string) {
  const n = ++version;
  const target = dialog.open ? (dialog.querySelector("output") ?? notice) : notice;
  target.textContent = text;
  notice.hidden = dialog.open;
  if (dialog.open) target.scrollIntoView({ block: "nearest" });
  setTimeout(() => {
    if (version === n) notice.hidden = true;
  }, 3500);
}
function modal(title: string, action: string, body: string, label: string, id = "") {
  dialog.innerHTML = `<form data-form="${action}" data-id="${esc(id)}"><header><h2>${esc(title)}</h2>${btn("Close", "close", "", "link")}</header>${body}<output></output><button class="primary" type="submit">${esc(label)}</button></form>`;
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog
    .querySelector<HTMLElement>("input:not([type=hidden]),textarea,select")
    ?.focus({ preventScroll: true });
}
function setup() {
  const s = state.settings;
  modal(
    "Company settings",
    "profile",
    `<p>Set up the local company workspace. The manager passphrase controls policy changes on this device.</p>
 <div class="pair">${field("Primary estimator", "owner", s.owner)}${field("Backup owner", "backup", s.backup)}</div>
 ${field("Territory", "territory", s.territory)}${field("Bidding role", "role", s.role)}
 ${field("Trades, separated by commas", "trades", s.trades.join(", "))}
 ${pick("What should the AI prioritize?", "priority", [...priorities], s.priority)}<small>Applies on the next check. Final decisions always come to you.</small>
 <small>Trades and role are fixed after your first check.</small>
 <details><summary>Qualifications, reminders and time limit</summary>${area("Known qualifications, sources and expiry dates", "credentials", s.credentials)}
 <div class="pair">${field("Remind me this many days ahead (0–120)", "lead", String(s.lead), "number")}${field("Minutes per check (5–720)", "budget", String(s.budget), "number")}</div></details>
 ${field(state.configured ? "New manager passphrase (optional)" : "Manager passphrase · 10+ characters", "password", "", "password", !state.configured)}`,
    "Save settings",
  );
}
function packet(j?: Item, url = "", title = "") {
  modal(
    j ? "Update bid and check again" : "Check a bid",
    "packet",
    `<p>Add one project at a time. Choose PDFs from your computer or paste links below, oldest first.</p>
 ${field("Project name", "title", j?.title ?? title)}${field("Owner", "owner", j?.owner ?? state.settings.owner)}
 ${area(j ? "Additional PDF links, one per line" : "Public PDF links, one per line", "urls", url)}

 <details ${j?.references?.length ? "open" : ""}><summary>Keep reference links separate</summary>${area("For your records only, one link per line", "references", j?.references?.join("\n"))}</details>
 ${pick("Repeat while Bid Deck is running", "frequency", ["once", "nightly", "four hours"], j?.frequency)}
 <small>Nightly checks start at midnight Pacific. Checking sends document text to your AI account. Only attach documents you can share.</small>`,
    j ? "Save and check again" : "Check links",
    j?.id,
  );
  const submit = dialog.querySelector('button[type="submit"]');
  submit?.insertAdjacentHTML(
    "beforebegin",
    '<button type="submit" data-attach="yes" class="primary">Choose PDFs and check…</button>',
  );
  submit?.classList.remove("primary");
}
function jobRow(j: Item) {
  const q = openQuestions(j).length;
  return `<button class="job" data-action="job" data-id="${esc(j.id)}">
 <span><strong>${esc(j.title)}</strong><small>${esc(displayLabel(j.brief?.solicitation.district) || j.owner)}</small></span>
 <span>${esc(j.event?.name || "No upcoming event")}<small>${esc(j.event && dateLabel(j.event.when))}</small></span>
 <span>${tag(status(j), j.choice?.review ? "amber" : "")}<small>${incomplete(j) && !j.pending ? "Check documents" : q ? `${q} open question${q === 1 ? "" : "s"}` : j.changed ? "Changes to review" : esc(j.owner)}</small></span><b>→</b></button>`;
}
function rows() {
  return (
    state.jobs
      .filter(
        (j) =>
          (!filter || filter === status(j)) &&
          [
            j.title,
            j.owner,
            displayLabel(j.brief?.solicitation.district),
            j.brief?.solicitation.number,
            ...(j.brief?.sites.map((s) => s.name) ?? []),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
      )
      .map(jobRow)
      .join("") || empty("No matching bids.")
  );
}
function allBids() {
  return `<section><div class="filter"><input id="search" placeholder="Search projects, districts or owners" aria-label="Search bids" value="${esc(query)}"><select id="filter" aria-label="Filter status">${["", "New", "Checking", "Review", "Pursue", "Watch", "Pass", "Archived"].map((t) => `<option value="${t}" ${filter === t ? "selected" : ""}>${t || "All statuses"}</option>`).join("")}</select></div><div id="rows">${rows()}</div>
 ${state.demo ? "" : state.busy ? tag("Checking…") : btn("Check active bids", "checkAll", "", "link")}</section>`;
}
function home() {
  const [j, ...rest] = inbox(state.jobs);
  const checking = state.jobs.filter((one) => one.pending);
  const tracked = state.jobs.filter(
    (one) =>
      !one.stopped &&
      !one.pending &&
      one.choice &&
      !one.choice.review &&
      !one.changed &&
      !one.error,
  );
  const waiting = tracked.filter(
    (job) => job.choice?.action === "Watch" && openQuestions(job).length,
  );
  const saved = tracked.filter((job) => !waiting.includes(job));
  const boardAlerts = state.boards.filter((b) => b.error || b.next < Date.now());
  return `${boardAlerts.length ? `<div class="alert">${btn("Review district boards", "nav", "District boards", "link")} · A check is overdue or failed.</div>` : ""}
 ${j ? decisionPanel(j, state) : checking.length || waiting.length ? "" : empty("No decisions waiting. Bid Deck will flag changes when it checks again.")}
 ${state.proposals.length ? `<div class="proposal">A repeated assignment could become automatic. ${btn("Review rule", "nav", "Workflow", "link")}</div>` : ""}
 ${rest.length ? `<section class="queue"><header><h2>More decisions</h2><small>Earliest event first · Pacific time</small></header>${rest.map(jobRow).join("")}</section>` : ""}
 ${checking.length ? `<section><h2>Checking documents</h2><p>Leave Bid Deck open. Choose a bid to see progress.</p>${checking.map(jobRow).join("")}</section>` : ""}
 ${waiting.length ? `<section><h2>Waiting for answers</h2><p>Select a bid to record a reply or revisit the decision.</p>${waiting.map(jobRow).join("")}</section>` : ""}
 ${saved.length ? `<section><header><h2>Saved decisions</h2>${btn("Bid history →", "nav", "Bid history", "link")}</header>${saved.slice(0, 5).map(jobRow).join("")}</section>` : ""}`;
}
function welcome() {
  const s = state.configured,
    c = state.connected;
  return `<section class="welcome"><div class="eyebrow">Get started</div><h1>Which bids need your judgment?</h1><p>Set your priorities once. Bid Deck checks the documents, recommends a next step and brings you the decisions it can’t make.</p>
 <ol>${[
   [s, "Set up the workflow", "Choose your trades, bidding role and decision priority."],
   [c, "Connect ChatGPT", "Use your account to read the documents."],
   [false, "Check your first bid", "Attach PDFs or paste public links."],
 ]
   .map(
     ([done, label, note], n) =>
       `<li><b>${done ? "✓" : n + 1}</b><div><strong>${label}</strong><small>${note}</small></div></li>`,
   )
   .join("")}</ol>
 <div class="buttons">${!s ? btn("Set up company", "setup", "", "primary") : !c ? btn("Connect ChatGPT", "connect", "", "primary") : btn("Check a bid", "packet", "", "primary")}${btn("Try a sample bid", "demo")}</div>
 <small>The demo is fictional and needs no sign-in.</small></section>`;
}

function boards() {
  if (state.demo) return "";
  return `<section><header><h2>District boards</h2>${btn("Watch board", "board")}</header>
 <p>Add a public district posting page. Each night, Bid Deck looks for links. Choose a PDF below to start a bid.</p>
 ${state.boards
   .map(
     (
       b,
     ) => `<details><summary>${esc(b.title)} · ${b.links.length} links</summary><small>Last success ${time(b.last)} · Next ${time(b.next)}</small>${btn("Refresh", "refresh", b.url)}${btn("Stop watching", "unwatch", b.url)}${b.error ? empty(b.error) : ""}
 ${b.links.map((l) => `<div class="line">${btn(l.title || l.url, "lead", l.url, "link")}<small>${esc(l.url)}</small></div>`).join("")}</details>`,
   )
   .join("")}</section>`;
}

function operations() {
  return `<section class="flow"><header><h2>How Bid Deck works</h2>${state.demo ? tag("Sample workflow") : btn("Edit workflow", "setup")}</header>
 <ol><li><b>Check the documents</b><p>${esc(state.settings.trades.join(", "))} · ${esc(state.settings.role)}</p></li>
 <li><b>Recommend a next step</b><p>Priority · ${esc(state.settings.priority || "Overall fit")}. Flag missing evidence and ask only for an answer that could change the recommendation.</p></li>
 <li><b>Route internal reviews</b><p>${state.rules.filter((r) => r.status === "active").length} active rules. Only a manager can authorize automatic assignments.</p></li>
 <li><b>Ask for your decision</b><p>You choose whether to pursue, watch or pass. A later check can reopen the decision when the facts you picked change.</p></li></ol></section>
 <section><header><h2>Suggested assignments</h2>${btn(state.manager ? "Lock manager" : "Unlock manager", state.manager ? "lock" : "unlock")}</header>
 <p>When two projects get the same review assignment for the same reason, a manager can make it automatic for future matches. The estimator still decides what to price.</p>
 ${
   state.proposals
     .map(
       (
         p,
       ) => `<div class="line"><strong>${esc(p.action.kind === "assign" ? `Assign the review to ${p.action.to}` : `${p.action.kind} ${p.action.to}`)}</strong><p>For ${esc(p.conditions.trade || "this trade")} bids as ${esc(p.conditions.role)}, apply this when responsibility for ${esc(p.conditions.facts.work === "power" ? "electrical power" : p.conditions.facts.work)} moves from ${esc(p.conditions.facts.from)} to ${esc(p.conditions.facts.to)}. ${p.conditions.facts["trade named"] === "no" ? "The documents must leave the trade unspecified." : "The documents must name the trade."}</p><p>Reason · ${esc(p.reason)}</p>
 ${[...p.decisionIds, ...p.contrary]
   .map((id) => {
     const d = state.decisions.find((one) => one.id === id);
     if (!d) return "";
     const job = state.jobs.find((one) => one.id === d.jobId);
     return job
       ? `<details><summary>${p.contrary.includes(id) ? "Exception" : "Earlier decision"} · ${esc(job.title)}</summary><p>${esc(d.by)} → ${esc(d.action.to)} · ${esc(d.words)}</p>${d.evidence.map((key) => (job.sources[key] ? `<blockquote>${esc(job.sources[key].quote)} · ${esc(job.sources[key].title)} p. ${job.sources[key].page}</blockquote>` : "")).join("")}${btn("Open brief", "job", job.id, "link")}</details>`
       : "";
   })
   .join("")}
 <details><summary>Which bids would this affect?</summary>${p.preview.map((r) => `<p>${esc(state.jobs.find((j) => j.id === r.jobId)?.title)} · ${r.matches ? (r.changes ? "Would change" : "Matches") : "No match"}</p>`).join("")}</details>
 ${state.manager ? (p.contrary.length && !p.explained ? btn("Explain exception", "explain", p.id) : btn("Approve", "approve", p.id, "primary")) + btn("Reject", "reject", p.id) : ""}</div>`,
     )
     .join("") || empty("No proposed rules.")
 }</section>
 <section><h2>Standing rules</h2>${state.rules.map((r) => `<p>${esc(`${r.action.kind} → ${r.action.to} · ${r.status} · ${r.rationale}`)} ${state.manager && r.status !== "withdrawn" ? btn("Withdraw", "withdraw", r.id) : ""}</p>`).join("") || empty("No standing rules.")}</section>
 <section><h2>Review assignments</h2>${state.decisions.map((d) => `<div class="line">${esc(state.jobs.find((j) => j.id === d.jobId)?.title)} · ${esc(d.action.to)}<small>${esc(d.by)} · ${esc(d.reason)}</small> ${d.invalidated ? "Corrected" : d.kind === "human" ? btn("Correct", "correct", d.id) : ""}</div>`).join("")}</section>
 <section><details><summary>Activity history</summary>${state.history.map((h) => `<p>${time(h.atMs)} · ${esc(`${h.who} · ${h.what} · ${state.jobs.find((j) => j.id === h.about)?.title ?? h.about}`)}</p>`).join("")}</details></section>`;
}
function render() {
  const j = current();
  const ready = state.demo || (state.configured && state.connected);
  const onboarding = !j && page === "Decisions" && !state.demo && !state.jobs.length;
  const alert =
    !ready && !onboarding
      ? `<p class="alert">${state.configured ? btn("Reconnect ChatGPT", "connect") : btn("Set up company", "setup")} to check bids.</p>`
      : "";
  const pages = [
    "Decisions",
    "Bid history",
    ...(state.demo ? [] : ["District boards"]),
    "Workflow",
  ];
  const panel = () =>
    page === "Workflow"
      ? operations()
      : page === "District boards"
        ? boards()
        : page === "Bid history"
          ? allBids()
          : home();
  root.innerHTML = `<div class="top"><div class="bar"><div class="brand"><i></i>Bid Deck</div><nav>${pages.map((p) => btn(p, "nav", p, page === p ? "active" : "")).join("")}</nav>
 ${state.demo ? btn("Exit demo", "company", "", "exit") : `<details class="account"><summary>Workspace</summary>${btn("Company settings", "setup")}${btn("Try a sample bid", "demo")}${btn(state.connected ? "Disconnect" : "Connect ChatGPT", state.connected ? "disconnect" : "connect")}</details>`}</div></div>
 <main>${state.demo && !j ? `<small class="demo">SAMPLE WORKSPACE &nbsp; / &nbsp; Fictional bids · Changes clear when you quit</small>` : ""}${alert}
 ${j ? detail(j, state, page, tab, index, done) : onboarding ? welcome() : `<header><h1>${page}</h1>${!state.demo && ready ? btn("+ Check a bid", "packet", "", "primary") : ""}</header>${panel()}`}</main>`;
}
function go(to: string, id = "") {
  page = to;
  selected = id;
  query = "";
  filter = "";
  tab = "decide";
  index = 0;
  done = false;
  redraw();
}
function redraw() {
  notice.hidden = true;
  render();
  window.scrollTo(0, 0);
  const h = root.querySelector<HTMLElement>("h1");
  if (h) {
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }
}

async function refresh(force = false) {
  const next = await window.deck.state();
  if (!next) return;
  const data = JSON.stringify(next);
  if (
    !force &&
    (data === serialized ||
      dialog.open ||
      document.activeElement?.matches("input,select,textarea") ||
      root.querySelector("main details[open]") ||
      root.querySelector(".account[open]"))
  )
    return;
  serialized = data;
  state = next;
  render();
}
async function send(c: Command) {
  if (sending) return;
  sending = true;
  try {
    if (c.type === "packet" && !c.id && !c.attach && !c.urls.length) {
      message("Paste a public PDF link or choose PDFs from your computer.");
      return;
    }
    if (
      c.type === "packet" &&
      [...c.urls, ...c.references].some(
        (link) => !/^https?:\/\//i.test(link) || !URL.canParse(link),
      )
    ) {
      message("Use one complete web address per line, starting with https:// or http://.");
      return;
    }
    if (
      c.type === "profile" &&
      (c.budget < 5 ||
        c.budget > 720 ||
        c.lead < 0 ||
        c.lead > 120 ||
        !Number.isInteger(c.budget) ||
        !Number.isInteger(c.lead))
    ) {
      message("Choose whole numbers from 5 to 720 minutes and 0 to 120 days.");
      return;
    }
    if (c.type === "connect") message("Finish signing in with your browser.");
    const before = state.jobs.map((j) => j.id);
    await window.deck.send(c);
    dialog.close();
    if (["demo", "company", "packet", "profile"].includes(c.type)) {
      page = "Decisions";
      selected = "";
      query = "";
      filter = "";
    }
    if (c.type === "answer" || c.type === "choice") selected = c.id;
    await refresh(true);
    if (["company", "demo", "profile"].includes(c.type)) redraw();
    if (c.type === "packet") {
      const job = state.jobs.find((j) => j.id === c.id || !before.includes(j.id));
      if (job) go("Decisions", job.id);
    }
    if (c.type === "choice") {
      done = true;
      tab = "decide";
      redraw();
    }
    if (c.type === "answer") {
      tab = "decide";
      done = false;
      index = 0;
      redraw();
      message("Answer saved.");
    }
    if (c.type === "assign") message("Review assigned. The question stays open.");
    if (c.type === "approve")
      message(
        state.demo
          ? "Rule approved. See the new assignment on Theater lighting retrofit."
          : "Rule approved for matching checks.",
      );
    if (c.type === "archive") go("Bid history");
    if (c.type === "unlock" && setupRequested) setup();
  } catch (e) {
    message(e instanceof Error ? e.message : "Action failed.");
  } finally {
    sending = false;
  }
}
document.addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-action]");
  if (!button) return;
  e.preventDefault();
  root.querySelector("details.account")?.removeAttribute("open");
  const a = button.dataset.action ?? "",
    id = button.dataset.id ?? "",
    j = current() ?? (button.closest(".decision") ? inbox(state.jobs)[0] : undefined);
  switch (a) {
    case "branch": {
      if (!j?.brief) return;
      const advice = recommendationFor(j.brief, j.answers);
      const path = advice.paths[Number(id)];
      if (path && advice.trigger)
        return send({
          type: "answer",
          id: j.id,
          question: advice.trigger.question,
          answer: path.answer,
        });
      return;
    }
    case "nav":
      return go(id);
    case "job":
      return go(page, id);
    case "back":
      selected = "";
      done = false;
      tab = "decide";
      return redraw();
    case "tab":
      if (isTab(id)) {
        if (j) selected = j.id;
        tab = id;
        index = 0;
        done = false;
        redraw();
      }
      return;
    case "question":
      index = Number(id);
      return redraw();
    case "copy": {
      const q = j && openQuestions(j)[Number(id)];
      if (q && j)
        void window.deck.copy(requestText(j, q)).then(
          () => message("Question and source copied. Paste them into your message."),
          () => message("Copy failed. Select the question and copy it manually."),
        );
      return;
    }

    case "close":
      return dialog.close();
    case "setup":
      setupRequested = true;
      return state.configured && !state.manager
        ? modal(
            "Unlock workflow settings",
            "unlock",
            field("Manager passphrase", "password", "", "password"),
            "Unlock",
          )
        : setup();
    case "unlock":
      setupRequested = false;
      return state.demo
        ? send({ type: "unlock", password: "demo" })
        : modal(
            "Unlock workflow settings",
            "unlock",
            field("Manager passphrase", "password", "", "password"),
            "Unlock",
          );
    case "lead":
      return packet(undefined, id, (button.textContent ?? "").slice(0, 500));
    case "packet":
      return packet(id ? j : undefined);
    case "board":
      return modal(
        "Watch a district board",
        "board",
        field("District", "title") + field("Public posting page", "url", "", "url"),
        "Check links",
      );
    case "unwatch":
      return send({ type: "unwatch", url: id });
    case "refresh":
      return send({ type: "refresh", url: id });
    case "choice": {
      if (!j) return;
      const basis =
        j.choice?.basis ??
        (incomplete(j) ? "gaps" : j.brief?.open.length ? "open" : "requirements");
      return modal(
        `${id} · ${j.title}`,
        "choice",
        `<input type="hidden" name="action" value="${esc(id)}">` +
          field("Who owns this decision?", "owner", j.owner) +
          area(
            "Why are you choosing this?",
            "reason",
            j.choice?.action === id && !j.choice.review ? j.choice.why : decisionReason(j, id),
            true,
          ) +
          `<label>Ask me to review again if this changes<select name="basis">${Object.entries(
            basisLabels,
          )
            .map(
              ([key, label]) =>
                `<option value="${key}" ${key === basis ? "selected" : ""}>${label}</option>`,
            )
            .join(
              "",
            )}</select></label><small>Bid Deck compares this part of the next document check with today’s brief.</small>`,
        "Save decision",
        j.id,
      );
    }
    case "answer":
      return modal(
        "Record an answer",
        "answer",
        `<input type="hidden" name="id" value="${esc(j?.id)}">${area(id, "answer", j?.answers[id], true)}<small>Include who confirmed it and when. This note stays with the bid.</small>`,
        "Save answer",
        id,
      );

    case "assign":
      return modal(
        "Assign review",
        "assign",
        field("Assign to", "to") + field("Reason", "why"),
        "Assign",
        id,
      );
    case "approve":
    case "reject":
    case "withdraw":
    case "explain":
    case "correct":
    case "override":
      return modal(
        "Record a reason",
        a,
        area("Why are you making this change?", "why", "", true),
        a[0].toUpperCase() + a.slice(1),
        id,
      );
    case "source": {
      const s = j?.sources[id];
      if (s) return send({ type: "source", id: s.file, page: s.page });
      return;
    }
    case "file":
      return send({ type: "source", id, page: 1 });
    case "demo":
    case "company":
    case "connect":
    case "disconnect":
    case "lock":
    case "checkAll":
      return send({ type: a });
    case "check":
    case "stop":
    case "archive":
    case "restore":
    case "seen":
      return send({ type: a, id });
  }
});
dialog.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const type = form.dataset.form ?? "",
    id = form.dataset.id ?? "";
  const lines = (s: string) =>
    s
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean);
  const extra =
    type === "profile"
      ? { budget: Number(data.budget), lead: Number(data.lead) }
      : type === "packet"
        ? {
            id: id || undefined,
            attach: event.submitter?.hasAttribute("data-attach") ?? false,
            urls: lines(data.urls),
            references: lines(data.references),
          }
        : type === "assign"
          ? { id: selected, index: Number(id) }
          : type === "answer"
            ? { id: data.id, question: id }
            : { id };
  void send({ ...data, type, ...extra } as Command);
});
root.addEventListener("input", (event) => {
  const box = event.target as HTMLInputElement;
  if (box.id === "search") query = box.value;
  else if (box.id === "filter") filter = box.value;
  else return;
  const list = document.getElementById("rows");
  if (list) list.innerHTML = rows();
});
setInterval(() => {
  if (!sending) void refresh().catch((e) => message(e.message));
}, 2500);
void refresh(true);
