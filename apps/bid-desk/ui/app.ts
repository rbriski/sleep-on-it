import type { Brief } from "../desk/brief.ts";
import type { Command, Item, State } from "../host/protocol.ts";

declare global {
  interface Window {
    deck: { state(): Promise<State | undefined>; send(command: Command): Promise<void> };
  }
}
const root = document.querySelector("#root") as HTMLElement;
const notice = document.querySelector("#notice") as HTMLElement;
const dialog = document.querySelector("dialog") as HTMLDialogElement;
const esc = (s: unknown) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
let state: State;
let page = "Today",
  selected = "",
  filter = "",
  query = "",
  serialized = "",
  sending = false,
  version = 0;
const pages = ["Today", "Bid briefs", "Decisions", "Operations"];
const btn = (label: string, action: string, id = "", style = "") =>
  `<button class="${style}" data-action="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
const tag = (label: string, style = "") => `<span class="tag ${style}">${esc(label)}</span>`;
const time = (ms?: number) =>
  ms
    ? new Date(ms).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Never";
const field = (label: string, name: string, value = "", type = "text", required = true) =>
  `<label>${esc(label)}<input type="${type}" name="${name}" value="${esc(value)}" ${required ? "required" : ""} maxlength="500"/></label>`;
const area = (label: string, name: string, value = "", required = false) =>
  `<label>${esc(label)}<textarea name="${name}" rows="3" ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
const pick = (label: string, name: string, items: string[], value = "") =>
  `<label>${label}<select name="${name}">${items.map((t) => `<option ${t === value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const empty = (text: string) => `<p class="empty">${esc(text)}</p>`;
const current = () => state.jobs.find((j) => j.id === selected);
const status = (j: Item) =>
  j.pending
    ? "Checking"
    : j.stopped
      ? "Archived"
      : j.choice?.review
        ? "Review"
        : (j.choice?.action ?? "New");
const questions = (j: Item) => j.brief?.open.filter((o) => !j.answers[o.question]) ?? [];
function message(text: string) {
  const n = ++version;
  const target = dialog.open ? (dialog.querySelector("output") ?? notice) : notice;
  target.textContent = text;
  notice.hidden = dialog.open;
  setTimeout(() => {
    if (version === n) notice.hidden = true;
  }, 7500);
}
function modal(title: string, action: string, body: string, label: string, id = "") {
  dialog.innerHTML = `<form data-form="${action}" data-id="${esc(id)}"><header><h2>${esc(title)}</h2>${btn("Close", "close", "", "link")}</header>${body}<output></output><button class="primary" type="submit">${esc(label)}</button></form>`;
  dialog.showModal();
}
function setup() {
  const s = state.settings;
  modal(
    "Company settings",
    "profile",
    `<p>Set up the local company workspace. The manager passphrase controls policy changes on this device.</p>
 ${field("Primary estimator", "owner", s.owner)}${field("Backup owner", "backup", s.backup)}
 ${field("Territory", "territory", s.territory)}${field("Bidding role", "role", s.role)}
 ${field("Trades, separated by commas", "trades", s.trades.join(", "))}
 <small>Trades and role are fixed after your first check.</small>
 ${area("Known qualifications, sources and expiry dates", "credentials", s.credentials)}
 <div class="pair">${field("Reminder lead (days)", "lead", String(s.lead), "number")}${field("Budget per check (minutes)", "budget", String(s.budget), "number")}</div>
 ${field(state.configured ? "New manager passphrase (optional)" : "Manager passphrase · 10+ characters", "password", "", "password", !state.configured)}`,
    "Save settings",
  );
}
function packet(j?: Item, url = "", title = "") {
  modal(
    j ? "Update packet" : "Check a bid",
    "packet",
    `<p>Use one packet per procurement. List public PDF links from oldest to newest. Keep unrelated jobs separate, even if they share a number.</p>
 ${field("Project name", "title", j?.title ?? title)}${field("Owner", "owner", j?.owner ?? state.settings.owner)}
 ${area(j ? "Additional PDF links, one per line" : "Public PDF links, one per line", "urls", url)}
 <label class="inline"><input type="checkbox" name="attach"/> Choose local PDFs on submission</label>
 ${area("Reference links only · excluded from checks", "references", j?.references?.join("\n"))}
 ${pick("Repeat while Bid Deck is running", "frequency", ["once", "nightly", "four hours"], j?.frequency)}
 <small>Nightly checks start at midnight Pacific. Checking sends document text to your AI account. Only attach documents you can share.</small>`,
    "Check now",
    j?.id,
  );
}
function jobRow(j: Item) {
  const b = j.brief,
    e = j.event;
  return `<button class="job" data-action="job" data-id="${esc(j.id)}">
 <span class="date">${e ? esc(new Date(`${e.when.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })) : "—"}<small>${esc(e?.when.slice(11))}</small></span>
 <span><strong>${esc(j.title)}</strong><small>${esc([b?.solicitation.district, b?.sites[0]?.name, b?.scope[0]?.work].filter(Boolean).join(" · ") || j.error || j.doing || "Awaiting check")}</small></span>
 <span>${esc(e?.name ?? "No upcoming date")}<small>${e?.mandatory ? "Mandatory · " : ""}${esc(j.owner)}</small></span>
 <span class="tags">${tag(status(j), j.choice?.review ? "amber" : "")}${j.error || b?.coverage === "partial" ? tag("Gap", "amber") : j.changed ? tag("Changed", "blue") : ""}</span></button>`;
}
function rows() {
  const list = state.jobs.filter(
    (j) =>
      (page !== "Today" || !j.stopped) &&
      (!filter || status(j) === filter) &&
      [
        j.title,
        j.owner,
        j.brief?.solicitation.district,
        j.brief?.sites.map((s) => s.name).join(" "),
        state.settings.role,
        state.settings.territory,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return list.map(jobRow).join("") || empty("No matching bids.");
}
function list() {
  const count = state.jobs.filter((j) => !j.stopped).length;
  const gaps = state.jobs.filter(
    (j) => !j.stopped && (j.error || j.brief?.coverage === "partial"),
  ).length;
  const waiting = state.jobs.reduce(
    (n, j) => n + (j.stopped ? 0 : questions(j).length + Number(!!j.choice?.review)),
    0,
  );
  return `${
    page === "Today"
      ? `<div class="stats">${[
          ["Active bids", count],
          ["Open decisions", waiting],
          ["Source gaps", gaps],
        ]
          .map(([name, n]) => `<div><span>${name}</span><b>${n}</b></div>`)
          .join("")}</div>`
      : ""
  }
 ${state.boards
   .filter((b) => b.error || b.next < Date.now())
   .map((b) => `<p class="alert">${esc(b.title)} · ${esc(b.error ?? "Board check overdue")}</p>`)
   .join("")}
 <section><header><h2>${page === "Today" ? "Upcoming deadlines" : "All packets"}</h2>${!state.demo ? (state.busy ? tag("Checking…") : btn("Check watchlist", "checkAll")) : ""}</header>
 <div class="filter"><input id="search" placeholder="Search jobs, districts or owners" aria-label="Search bids" value="${esc(query)}"><select id="filter" aria-label="Filter status">${["", "New", "Checking", "Review", "Pursue", "Watch", "Pass", "Archived"].map((t) => `<option value="${t}" ${filter === t ? "selected" : ""}>${t || "All statuses"}</option>`).join("")}</select></div>
 <div id="rows">${rows()}</div></section>${boards()}`;
}
function boards() {
  if (state.demo) return "";
  return `<section><header><h2>District boards</h2>${btn("Watch board", "board")}</header>
 <p>Review discovered links before adding them to a bid. Boards refresh nightly.</p>
 ${state.boards
   .map(
     (
       b,
     ) => `<details><summary>${esc(b.title)} · ${b.links.length} links</summary><small>Last success ${time(b.last)} · Next ${time(b.next)}</small>${btn("Refresh", "refresh", b.url)}${btn("Stop watching", "unwatch", b.url)}${b.error ? empty(b.error) : ""}
 ${b.links.map((l) => `<div class="line">${btn(l.title || l.url, "lead", l.url, "link")}<small>${esc(l.url)}</small></div>`).join("")}</details>`,
   )
   .join("")}</section>`;
}
function evidence(j: Item, ids: string[]) {
  return ids.length
    ? `<details class="evidence"><summary>${ids.length} source passage${ids.length === 1 ? "" : "s"}</summary>${ids
        .map((id) => {
          const s = j.sources[id];
          if (!s) return empty("Source unavailable.");
          const label = `${s.title} · p. ${s.page}`;
          return `<blockquote>${esc(s.quote)}<br>${state.demo ? esc(label) : btn(label, "source", id, "link")}</blockquote>`;
        })
        .join("")}</details>`
    : "";
}
function factRows(b: Brief, j: Item) {
  return (["events", "scope", "requirements", "changes", "missing", "sites"] as const)
    .map((key) => {
      const names = {
        events: "Key dates",
        scope: "Scope of work",
        requirements: "Estimator checklist",
        changes: "Changes",
        missing: "Named but not checked",
        sites: "Sites",
      };
      return `<section><h2>${names[key]}</h2>${
        b[key]
          .map(
            ({ claimIds, ...row }) =>
              `<div class="line">${Object.values(row)
                .filter(Boolean)
                .map((v) => (v === true ? tag("Mandatory", "amber") : esc(v)))
                .join(" · ")}${evidence(j, claimIds)}</div>`,
          )
          .join("") || empty("No verified items.")
      }</section>`;
    })
    .join("");
}
function decisionRows(j: Item) {
  return `${j.choice?.review ? `<p class="alert">The ${esc(j.choice.basis)} changed. Review the ${esc(j.choice.action)} decision. ${btn("Review", "choice", j.id)}</p>` : ""}
 ${j.brief?.open.map((o) => `<div class="line"><strong>${esc(o.question)}</strong><p>${esc(o.why)}</p>${evidence(j, o.claimIds)}${j.answers[o.question] ? esc(j.answers[o.question]) : btn("Record answer", "answer", o.question)}</div>`).join("") ?? ""}
 ${j.situations.map((s, i) => `<div class="line">${esc(s.facts.work)} · ${esc(s.facts.from)} → ${esc(s.facts.to)} ${btn("Assign review", "assign", String(i))}</div>`).join("")}
 ${state.tasks
   .filter((t) => t.jobId === j.id)
   .map(
     (t) =>
       `<p>${esc(t.action.to)} · ${esc(t.status)} ${t.rule ? esc(`${t.rule.id} · ${t.rule.approver}`) : "Assigned by estimator"} ${t.rule && t.status === "open" ? btn("Override", "override", t.id) : ""}</p>`,
   )
   .join("")}`;
}
function detail(j: Item) {
  const b = j.brief;
  return `<header>${btn("← All bids", "nav", "Bid briefs", "link")}<div>
 ${state.demo ? "" : j.pending ? btn("Stop", "stop", j.id) : btn("Update packet", "packet", j.id) + btn("Check now", "check", j.id) + btn(j.stopped ? "Restore" : "Archive", j.stopped ? "restore" : "archive", j.id)}
 ${b ? btn("Export", "export", j.id) : ""}</div></header>
 <h1>${esc(j.title)}</h1><p>${esc(b?.solicitation.district)} · ${esc(b?.solicitation.number)} · ${esc(j.owner)} ${tag(status(j))}</p>
 ${j.pending ? empty(`Checking · ${j.steps} steps · ${j.doing}`) : ""}
 ${j.error ? `<p class="alert">${esc(j.error)}. Any brief below is from an earlier completed check or a partial result.</p>` : ""}
 ${
   b
     ? `<section class="recommend"><small>RECOMMENDATION</small><h2>${esc(b.recommendation.action)}</h2>${esc(b.recommendation.reason)}${evidence(j, b.recommendation.claimIds)}
 <header><span>${j.choice ? esc(`${j.choice.action} · ${j.choice.why}`) : "No decision recorded"}</span>${btn("Record decision", "choice", j.id, "primary")}</header></section>
 <section><h2>Questions & assignments</h2>${decisionRows(j) || empty("Nothing outstanding.")}</section>
 ${j.previous ? `<section><header><h2>Version comparison</h2>${j.changed ? btn("Mark reviewed", "seen", j.id) : ""}</header><details><summary>Compare the previous and current evidence</summary><div class="pair"><div><h3>Previous</h3>${factRows(j.previous, j)}</div><div><h3>Current</h3>${factRows(b, j)}</div></div></details></section>` : ""}
 ${b.gaps.map((g) => `<p class="alert">${esc(`${g.file} · ${g.problem}`)}</p>`).join("")}
 ${state.settings.credentials ? `<details><summary>Company qualifications to compare with the checklist</summary><p>${esc(state.settings.credentials)}</p><small>Company notes · Check proof and expiration before bidding.</small></details>` : ""}
 ${factRows(b, j)}`
     : ""
 }
 <section><h2>Check receipt</h2><p>${esc(b?.coverage)} · ${j.steps} steps · ${esc(j.frequency)}</p>
 <p>Last attempt ${time(j.last)} · Last success ${time(j.success)} · Next ${j.next && !j.stopped ? time(j.next) : "Manual"}</p>
 ${j.files.map((f) => `<div class="line">${state.demo ? esc(f.title) : btn(f.title, "file", f.id, "link")} · ${esc(f.status)} · ${f.pages} pages · ${time(f.fetchedMs)}<small>${esc(f.supplied ? "Attached locally" : f.url)}</small></div>`).join("")}
 ${j.references?.map((url) => `<p>Reference only · ${esc(url)}</p>`).join("") ?? ""}</section>`;
}
function operations() {
  return `<section><header><h2>Policy review</h2>${btn(state.manager ? "Lock manager" : "Unlock manager", state.manager ? "lock" : "unlock")}</header>
 <p>Only the manager may approve standing rules. Assignments keep cost and eligibility questions open.</p>
 ${
   state.proposals
     .map(
       (
         p,
       ) => `<div class="line"><strong>${esc(`${p.action.kind} → ${p.action.to}`)}</strong><p>${esc(p.reason)} · ${esc(p.conditions.trade)} · ${esc(Object.values(p.conditions.facts).join(" · "))}</p>
 ${[...p.decisionIds, ...p.contrary]
   .map((id) => {
     const d = state.decisions.find((one) => one.id === id);
     if (!d) return "";
     const job = state.jobs.find((one) => one.id === d.jobId);
     return job
       ? `<details><summary>${p.contrary.includes(id) ? "Exception" : "Precedent"} · ${esc(job.title)}</summary><p>${esc(d.by)} → ${esc(d.action.to)} · ${esc(d.words)}</p>${d.evidence.map((key) => (job.sources[key] ? `<blockquote>${esc(job.sources[key].quote)} · ${esc(job.sources[key].title)} p. ${job.sources[key].page}</blockquote>` : "")).join("")}${btn("Open brief", "job", job.id, "link")}</details>`
       : "";
   })
   .join("")}
 ${p.preview.map((r) => `<p>${esc(state.jobs.find((j) => j.id === r.jobId)?.title)} · ${r.matches ? (r.changes ? "Would change" : "Matches") : "No match"}</p>`).join("")}
 ${state.manager ? (p.contrary.length && !p.explained ? btn("Explain exception", "explain", p.id) : btn("Approve", "approve", p.id, "primary")) + btn("Reject", "reject", p.id) : ""}</div>`,
     )
     .join("") || empty("No proposed rules.")
 }</section>
 <section><h2>Standing rules</h2>${state.rules.map((r) => `<p>${esc(`${r.action.kind} → ${r.action.to} · ${r.status} · ${r.rationale}`)} ${state.manager && r.status !== "withdrawn" ? btn("Withdraw", "withdraw", r.id) : ""}</p>`).join("") || empty("No standing rules.")}</section>
 <section><h2>Assignments</h2>${state.decisions.map((d) => `<div class="line">${esc(`${d.by} · ${d.action.to} · ${d.reason}`)} ${d.invalidated ? "Corrected" : d.kind === "human" ? btn("Correct", "correct", d.id) : ""}</div>`).join("")}</section>
 <section><h2>Activity</h2>${state.history.map((h) => `<p>${time(h.atMs)} · ${esc(`${h.who} · ${h.what} · ${state.jobs.find((j) => j.id === h.about)?.title ?? h.about}`)}</p>`).join("")}</section>`;
}
function render() {
  const j = current();
  const unready = !state.demo && (!state.configured || !state.connected);
  const intro = `<section class="welcome"><small>ESTIMATOR WORKSPACE</small><h1>Review your first bid</h1><p>Set up your company and connect ChatGPT to check a real packet. Or explore three fictional school projects without signing in.</p>
 <div>${state.configured ? tag("Company ready") : btn("Set up company", "setup", "", "primary")}${state.connected ? tag("Connected") : btn("Connect ChatGPT", "connect", "", state.configured ? "primary" : "")}</div>
 ${btn("Explore demo →", "demo", "", "link")}</section>`;
  const panel =
    page === "Operations"
      ? operations()
      : page === "Decisions"
        ? state.jobs
            .filter(
              (job) =>
                !job.stopped &&
                (questions(job).length || job.choice?.review || job.situations.length),
            )
            .map(
              (job) =>
                `<section>${btn(job.title, "job", job.id, "link")}<p>${esc(job.owner)} · ${esc(job.event?.when || "No upcoming deadline")}</p>${questions(
                  job,
                )
                  .map((q) => `<p>${esc(q.question)}</p>`)
                  .join(
                    "",
                  )}${job.choice?.review ? tag("Decision needs review", "amber") : ""}${job.situations.length ? tag("Assignment", "blue") : ""}</section>`,
            )
            .join("") || empty("No pending decisions.")
        : list();
  root.innerHTML = `<aside><div class="brand"><i></i>Bid Deck</div><nav>${pages.map((p) => btn(p, "nav", p, page === p ? "active" : "")).join("")}</nav>
 <footer>${state.demo ? `${tag("Demo · Fictional data", "amber")}${btn("Company workspace", "company")}` : `${btn("Company settings", "setup")}${btn("Explore demo", "demo")}${btn(state.connected ? "Disconnect" : "Connect ChatGPT", state.connected ? "disconnect" : "connect")}`}<small>${state.manager ? "Manager" : "Estimator"} · ${esc(state.settings.territory)}</small></footer></aside>
 <main>${state.demo ? `<p class="alert">Demo workspace · Fictional bids · Changes stay here until you quit.</p>` : ""}
 ${j ? detail(j) : `<header><div><small>${esc(state.now.slice(0, 10))} · PACIFIC</small><h1>${page}</h1></div>${!unready && !state.demo ? btn("+ Check a bid", "packet", "", "primary") : ""}</header>${unready && page === "Today" ? intro : ""}${!unready || state.jobs.length || page !== "Today" ? panel : ""}`}</main>`;
}
function go(to: string, id = "") {
  selected = id;
  page = to;
  query = "";
  filter = "";
  render();
  window.scrollTo(0, 0);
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
      root.querySelector("details[open]"))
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
    if (c.type === "connect") message("Finish signing in with your browser.");
    await window.deck.send(c);
    dialog.close();
    if (["demo", "company", "packet", "profile"].includes(c.type)) {
      page = "Today";
      selected = "";
      query = "";
      filter = "";
    }
    await refresh(true);
    if (c.type === "unlock" && page !== "Operations") setup();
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
  const a = button.dataset.action ?? "",
    id = button.dataset.id ?? "",
    j = current();
  switch (a) {
    case "nav":
      return go(id);
    case "job":
      return go("Bid briefs", id);
    case "close":
      return dialog.close();
    case "setup":
      return state.configured && !state.manager
        ? modal(
            "Unlock Operations",
            "unlock",
            field("Manager passphrase", "password", "", "password"),
            "Unlock",
          )
        : setup();
    case "unlock":
      return state.demo
        ? send({ type: "unlock", password: "demo" })
        : modal(
            "Unlock Operations",
            "unlock",
            field("Manager passphrase", "password", "", "password"),
            "Unlock",
          );
    case "lead":
      return packet(undefined, id, button.textContent ?? "");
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
    case "choice":
      return modal(
        "Record your decision",
        "choice",
        pick("Next step", "action", ["Watch", "Pursue", "Pass"], j?.choice?.action) +
          field("Owner", "owner", j?.owner) +
          pick(
            "Reopen if these facts change",
            "basis",
            ["requirements", "events", "scope", "changes", "missing", "gaps", "open"],
            j?.choice?.basis,
          ) +
          area("Reason", "reason", "", true),
        "Save decision",
        id,
      );
    case "answer":
      return modal("Answer a question", "answer", area(id, "answer", "", true), "Save answer", id);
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
        area("Manager or estimator note", "why", "", true),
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
            attach: !!data.attach,
            urls: lines(data.urls),
            references: lines(data.references),
          }
        : type === "assign"
          ? { id: selected, index: Number(id) }
          : type === "answer"
            ? { id: selected, question: id }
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
