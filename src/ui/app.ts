import type { AppState, Command, RunView } from "../host/protocol.ts";
import { clock, day, duration, h, money, plural } from "./format.ts";
import { graphSvg, stages } from "./graph.ts";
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
  "usage-limit":
    "ChatGPT's usage limit was still in the way when I ran out of time to wait. Ask again later.",
  "not-signed-in": "ChatGPT did not accept the sign-in. Sign in again, then ask once more.",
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
    <p>The thinking is done by ChatGPT, on the account you already have. Nothing extra to
      buy and no keys to copy.</p>
    <p>Signing in opens ChatGPT's own page in your browser. This app never sees your
      password, and everything it finds stays on this computer.</p>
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
  <section class="graph">
    <h2 id="graph-title"></h2>
    <p class="quiet">Each dot is one step. Steps side by side ran at the same time; hover for what each one did.</p>
    <div id="graph"></div>
  </section>
  <details class="log"><summary>What I did, step by step</summary><ol id="log"></ol></details>`;

function statusHtml(run: RunView): string {
  const { receipt } = run;
  if (run.status === "running") {
    return `
      <div class="thinking">
        <div class="moon"></div>
        <div>
          <p class="big">Thinking it over. Ready by ${h(clock(run.deadlineMs))}.</p>
          <p>${plural(receipt.steps, "step")} so far
            · ${receipt.searches} ${receipt.searches === 1 ? "search" : "searches"}
            · ${plural(receipt.sources, "source")} read</p>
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
  ];
  // A ChatGPT subscription has no price per step, so cost only shows when there is one.
  if (receipt.costUsd > 0) rows.push(["Cost", money(receipt.costUsd)]);
  const problem =
    run.status === "failed"
      ? `<p class="problem">${h(failures[run.failure ?? ""] ?? unexplained(run))}</p>`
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

/** A failure with no wording of its own: say what the last failed step reported. */
function unexplained(run: RunView): string {
  const last = run.steps.findLast((step) => step.error)?.error;
  return last
    ? `I could not finish. The last thing that went wrong: ${last}`
    : "Something went wrong and I could not finish.";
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
    "graph-title",
    run.status === "running" ? "How I'm working through it" : "How I worked through it",
  );
  set("graph", graphSvg(stages(run)));
  set(
    "log",
    run.steps
      .map((step) => {
        const count =
          step.status === "running" ? `try ${step.attempts}` : `took ${step.attempts} tries`;
        const tries = step.attempts > 1 ? ` <small>${count}</small>` : "";
        const why = step.error ? `<span class="why">${h(step.error)}</span>` : "";
        return `<li class="${step.status}">${h(step.label)}${tries}${why}</li>`;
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
  set(
    "account",
    `Signed in with ChatGPT · <button class="link" data-action="disconnect">Sign out</button>`,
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
        : `<button class="primary" data-action="connect">Sign in with ChatGPT</button>`,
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
      return send({
        type: "start",
        question,
        mode: mode === "overnight" ? "overnight" : "nap",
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
