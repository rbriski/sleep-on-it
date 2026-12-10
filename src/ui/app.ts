import type { AppState, Command, RunView } from "../host/protocol.ts";
import { clock, day, duration, h, money, plural } from "./format.ts";
import { renderMarkdown } from "./markdown.ts";

declare global {
  interface Window {
    sleepOnIt: {
      send(command: Command): Promise<void>;
      state(): Promise<AppState | undefined>;
      onState(callback: (state: AppState) => void): void;
    };
  }
}

const app = document.getElementById("app") as HTMLElement;
let state: AppState | undefined;
let screen = "";
let stopping = "";
const shown = new Map<string, string>();

const examples = [
  "Which heat pump should I buy for a 1,900 sq ft house in a cold climate, and what will it really cost to run?",
  "Is it worth moving my small business from QuickBooks to Xero?",
  "Plan four days in Lisbon in March for two people who love food and hate queues.",
];

const statusWords = {
  running: "Thinking",
  waiting: "Needs you",
  done: "Done",
  failed: "Stopped",
} as const;

const failures: Record<string, string> = {
  "out-of-credit":
    "Your OpenRouter credit, or the spend limit on this app's key, ran out. Add credit or connect again, then ask once more. The notes I had gathered are below.",
  "not-signed-in": "OpenRouter did not accept the key. Connect again, then ask once more.",
  interrupted: "This run was interrupted before it could write anything up.",
};

/** Replaces one region of the screen, and only when its content has changed. */
function set(id: string, html: string) {
  if (shown.get(id) === html) return;
  shown.set(id, html);
  const region = document.getElementById(id);
  if (region) region.innerHTML = html;
}

function send(command: Command) {
  window.sleepOnIt.send(command).catch((error: Error) => {
    set("notice", h(error.message));
  });
}

const connectScreen = `
  <section class="connect">
    <div class="moon"></div>
    <h1>Sleep On It</h1>
    <p class="lede">Give it a question at night. Read the answer in the morning.</p>
    <p>The thinking is done by a low-cost AI model, paid for from your own
      <strong>OpenRouter</strong> account. A night usually costs well under a dollar.</p>
    <p>Connecting opens OpenRouter in your browser. Sign in or create an account, add a few
      dollars of credit if you have none, and approve. The key it creates for this app can
      spend at most $10 unless you change that on the page.</p>
    <div id="connect"></div>
    <p id="notice" class="notice"></p>
  </section>`;

const askScreen = `
  <section class="ask">
    <h1>What should I sleep on?</h1>
    <p class="lede">Ask something that deserves more than a quick search. I'll research it
      while you rest and have a report waiting.</p>
    <textarea id="question" rows="4" placeholder="Your question, with whatever detail matters"></textarea>
    <div class="chips">
      ${examples.map((text, i) => `<button data-action="example" data-example="${i}">${h(text)}</button>`).join("")}
    </div>
    <div class="options">
      <label><input type="radio" name="mode" value="nap" checked /> A nap <small>15 minutes</small></label>
      <label><input type="radio" name="mode" value="overnight" /> Overnight <small>ready by 7am</small></label>
      <label class="cap">Spend at most
        <select id="budget">
          <option value="0.5">$0.50</option>
          <option value="1" selected>$1</option>
          <option value="2">$2</option>
          <option value="5">$5</option>
        </select>
      </label>
    </div>
    <button class="primary" data-action="start">Sleep on it</button>
    <p id="notice" class="notice"></p>
  </section>
  <section id="past" class="past"></section>
  <footer id="account"></footer>`;

const runScreen = `
  <nav><button class="link" data-action="home">← Ask something else</button></nav>
  <header id="heading"></header>
  <section id="status"></section>
  <p id="notice" class="notice"></p>
  <section id="decisions"></section>
  <article id="report" class="report"></article>
  <details class="log"><summary>What I did, step by step</summary><ol id="log"></ol></details>`;

function statusHtml(run: RunView): string {
  const { receipt } = run;
  if (run.status === "running") {
    return `
      <div class="thinking">
        <div class="moon"></div>
        <div>
          <p class="big">Thinking it over. Ready by ${h(clock(run.deadlineMs))}.</p>
          <progress max="${run.budgetUsd}" value="${receipt.costUsd}"></progress>
          <p>${money(receipt.costUsd)} of ${money(run.budgetUsd)} spent · ${plural(receipt.steps, "step")}
            · ${receipt.searches} ${receipt.searches === 1 ? "search" : "searches"}</p>
          <p class="quiet">You can close the lid. I'll pick up where I left off when it opens.</p>
          <button data-action="stop" ${stopping === run.id ? "disabled" : ""}>
            ${stopping === run.id ? "Writing up what I have…" : "Wake up early and write it up"}</button>
        </div>
      </div>`;
  }
  const took = duration((receipt.finishedMs ?? Date.now()) - receipt.startedMs);
  const rows: [string, string][] = [
    ["Steps", String(receipt.steps)],
    ["Retries", String(receipt.retries)],
    ["Sleeps survived", String(receipt.sleeps)],
    ["Searches", String(receipt.searches)],
    ["Sources read", String(receipt.sources)],
    ["Took", took],
    ["Cost", money(receipt.costUsd)],
  ];
  const problem =
    run.status === "failed"
      ? `<p class="problem">${h(failures[run.failure ?? ""] ?? `Something went wrong: ${run.failure}`)}</p>`
      : "";
  return `${problem}
    <div class="receipt">
      <h2>The night's receipt</h2>
      <dl>${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${h(value)}</dd></div>`).join("")}</dl>
      ${run.report ? `<button data-action="export">Save the report…</button>` : ""}
    </div>`;
}

function decisionsHtml(run: RunView): string {
  if (run.parked.length === 0) return "";
  if (run.status === "running") {
    return `<div class="later"><h2>I'll ask you about this in the morning</h2>
      <ul>${run.parked.map((p) => `<li>${h(p.question)}</li>`).join("")}</ul></div>`;
  }
  const open = run.status === "waiting";
  const unanswered = run.parked.filter((p) => p.answer === null).length;
  const cards = run.parked
    .map((p) => {
      const options = p.options
        .map((option) => {
          const chosen =
            p.answer === option || (!open && p.answer === null && option === p.assumption);
          const assumed = option === p.assumption ? `<small>what I assumed</small>` : "";
          return `<button data-action="answer" data-parked="${h(p.id)}" data-answer="${h(option)}"
            class="${chosen ? "chosen" : ""}" ${open && p.answer === null ? "" : "disabled"}>${h(option)} ${assumed}</button>`;
        })
        .join("");
      return `<div class="decision"><h3>${h(p.question)}</h3>
        ${p.why ? `<p>${h(p.why)}</p>` : ""}<div class="choices">${options}</div></div>`;
    })
    .join("");
  let heading = "Decisions in this report";
  let foot = "";
  if (open && unanswered > 0) {
    heading = `${plural(unanswered, "thing")} I need you to decide`;
    foot = `<button class="link" data-action="finish">Go with what you assumed</button>`;
  } else if (open) {
    heading = "Finishing the report with your decisions…";
  }
  return `<div class="decisions"><h2>${heading}</h2>${cards}${foot}</div>`;
}

function showRun(run: RunView) {
  set(
    "heading",
    `<p class="eyebrow">${h(day(run.createdMs))} · ${statusWords[run.status]}</p><h1>${h(run.question)}</h1>`,
  );
  set("status", statusHtml(run));
  set("decisions", decisionsHtml(run));
  const draft =
    run.report && !run.reportIsFinal ? `<p class="draft">Draft, using my assumptions</p>` : "";
  set("report", run.report ? draft + renderMarkdown(run.report) : "");
  set(
    "log",
    run.steps
      .map((step) => {
        const tries = step.attempts > 1 ? ` <small>took ${step.attempts} tries</small>` : "";
        return `<li class="${step.status}">${h(step.label)}${tries}</li>`;
      })
      .join(""),
  );
}

function showAsk(current: AppState) {
  set(
    "past",
    current.runs.length === 0
      ? ""
      : `<h2>Earlier questions</h2><ul>${current.runs
          .map(
            (run) => `<li><button data-action="show" data-run="${h(run.id)}">
              <span>${h(run.question)}</span>
              <small class="${run.status}">${statusWords[run.status]} · ${h(day(run.createdMs))}</small>
            </button></li>`,
          )
          .join("")}</ul>`,
  );
  const left =
    current.keyRemainingUsd === null
      ? ""
      : ` · ${money(current.keyRemainingUsd)} left on this app's limit`;
  set(
    "account",
    `Connected to OpenRouter${left} · <button class="link" data-action="disconnect">Disconnect</button>`,
  );
}

function render() {
  if (!state) return;
  const next = !state.connected ? "connect" : state.run ? `run:${state.run.id}` : "ask";
  if (next !== screen) {
    screen = next;
    shown.clear();
    app.innerHTML = next === "connect" ? connectScreen : next === "ask" ? askScreen : runScreen;
    document.body.className = "";
    window.scrollTo(0, 0);
  }
  const mood = state.run?.status === "running" ? "night" : state.run ? "morning" : "dusk";
  if (document.body.className !== mood) {
    document.body.className = mood;
    // The step log is the main thing to watch at night, and a footnote in the morning.
    const log = document.querySelector<HTMLDetailsElement>("details.log");
    if (log) log.open = mood === "night";
  }
  if (state.notice !== null || shown.has("notice")) set("notice", h(state.notice ?? ""));
  if (!state.connected) {
    set(
      "connect",
      state.signingIn
        ? `<button class="primary" disabled>Waiting for you in the browser…</button>`
        : `<button class="primary" data-action="connect">Connect OpenRouter</button>`,
    );
  } else if (state.run) {
    showRun(state.run);
  } else {
    showAsk(state);
  }
}

app.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-action]");
  if (!button || !state) return;
  const runId = state.run?.id ?? "";
  switch (button.dataset.action) {
    case "connect":
      return send({ type: "connect" });
    case "disconnect":
      return send({ type: "disconnect" });
    case "example": {
      const box = document.getElementById("question") as HTMLTextAreaElement;
      box.value = examples[Number(button.dataset.example)];
      return box.focus();
    }
    case "start": {
      const question = (document.getElementById("question") as HTMLTextAreaElement).value.trim();
      if (question.length < 3) return set("notice", "Type a question first.");
      const mode = document.querySelector<HTMLInputElement>('input[name="mode"]:checked')?.value;
      const budgetUsd = Number((document.getElementById("budget") as HTMLSelectElement).value);
      return send({
        type: "start",
        question,
        mode: mode === "overnight" ? "overnight" : "nap",
        budgetUsd,
      });
    }
    case "show":
      return send({ type: "show", runId: button.dataset.run ?? null });
    case "home":
      return send({ type: "show", runId: null });
    case "stop":
      stopping = runId;
      render();
      return send({ type: "stop", runId });
    case "answer":
      return send({
        type: "answer",
        runId,
        parkedId: button.dataset.parked ?? "",
        answer: button.dataset.answer ?? "",
      });
    case "finish":
      return send({ type: "finish", runId });
    case "export":
      return send({ type: "export", runId });
  }
});

window.sleepOnIt.onState((next) => {
  state = next;
  render();
});
void window.sleepOnIt.state().then((first) => {
  if (first && !state) {
    state = first;
    render();
  }
});
