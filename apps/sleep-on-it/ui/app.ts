import type { AppState, Command, RunView } from "../host/protocol.ts";
import { clerksHtml } from "./clerks.ts";
import { clock, day, duration, h, money, plural } from "./format.ts";
import { graphSvg } from "./graph.ts";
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
/** What the run is to cover, as the owner has changed it before the start. */
let covering: { runId: string; texts: string[] } | null = null;
const covered = (run: RunView) => {
  if (covering?.runId !== run.id) {
    covering = { runId: run.id, texts: run.matters.map((matter) => matter.text) };
  }
  return covering.texts;
};

const examples = [
  "Which heat pump should I buy for a 1,900 sq ft house in a cold climate, and what will it really cost to run?",
  "Is it worth moving my small business from QuickBooks to Xero?",
  "Plan four days in Lisbon in March for two people who love food and hate queues.",
];

const statusWords = {
  running: "Thinking",
  asking: "Before I start",
  waiting: "Needs you",
  done: "Done",
  failed: "Stopped",
} as const;

const failures: Record<string, string> = {
  "usage-limit":
    "ChatGPT's usage limit ran out and would not lift in time, so I could not finish. What I found is kept; ask again once the limit resets.",
  "not-signed-in": "ChatGPT did not accept the sign-in. Sign in again, then ask once more.",
  interrupted: "This run was interrupted before it could write anything up.",
  updated:
    "The app was updated while this run was under way, and the new version could not carry it on. Ask again to start it afresh.",
};

/** Replaces one region of the screen, and only when its content has changed. */
function set(id: string, html: string) {
  if (shown.get(id) === html) return;
  shown.set(id, html);
  const region = document.getElementById(id);
  if (!region) return;
  // A box being typed in keeps its place when the markup around it is redrawn.
  const active = document.activeElement;
  const typing =
    active instanceof HTMLInputElement && active.dataset.own && region.contains(active)
      ? { own: active.dataset.own, at: active.selectionStart }
      : null;
  region.innerHTML = html;
  if (!typing) return;
  const box = [...region.querySelectorAll<HTMLInputElement>("input[data-own]")].find(
    (input) => input.dataset.own === typing.own,
  );
  box?.focus();
  box?.setSelectionRange(typing.at, typing.at);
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
    <textarea id="question" rows="4" placeholder="Your question, with whatever detail matters"></textarea>
    <details class="examples"><summary>Example questions</summary><div class="chips">
      ${examples.map((text, i) => `<button data-action="example" data-example="${i}">${h(text)}</button>`).join("")}
    </div></details>
    <div class="options">
      <label><input type="radio" name="mode" value="nap" checked /> A nap <small>15 minutes</small></label>
      <label><input type="radio" name="mode" value="overnight" /> Overnight <small>ready by 6am</small></label>
    </div>
    <p id="allowance" class="warning"></p>
    <p id="standing" class="quiet"></p>
    <button class="primary" data-action="start">Sleep on it</button>
    <p id="notice" class="notice"></p>
  </section>
  <section id="past" class="past"></section>
  <details class="who"><summary>Meet the research team</summary><div id="clerks"></div></details>
  <footer id="account"></footer>`;

const runScreen = `
  <div id="working" class="working" role="status"></div>
  <nav><button class="link" data-action="home">← Ask something else</button></nav>
  <header id="heading"></header>
  <section id="status"></section>
  <p id="notice" class="notice"></p>
  <details class="decisions" id="review" hidden>
    <summary id="review-title"></summary>
    <div id="choices"></div>
  </details>
  <section id="decisions"></section>
  <div class="tools" id="tools">
    <section id="coverage"></section>
    <details id="research">
      <summary>Research details</summary>
      <div id="receipt"></div>
      <details class="graph"><summary>Research graph</summary>
        <p class="quiet">Each dot is a step. Hover over one to see what it did.</p>
        <div id="graph"></div>
      </details>
      <details class="who"><summary>Who did the work</summary><div id="clerks"></div></details>
      <details class="log"><summary>Step log</summary><ol id="log"></ol></details>
    </details>
  </div>
  <article id="report" class="report"></article>`;

function statusHtml(run: RunView): string {
  const { receipt } = run;
  // Nothing has been researched yet: there is nothing to count.
  if (run.status === "asking") return "";
  const warning =
    receipt.searchJobs >= 3 && receipt.withoutNewPages * 2 >= receipt.searchJobs
      ? `<p class="problem">${receipt.withoutNewPages} of ${receipt.searchJobs} search jobs added no new pages. The evidence may be limited.</p>`
      : "";
  if (run.status === "running") {
    return `${warning}
      <div class="thinking">
        <div class="moon"></div>
        <div>
          <p class="big">Ready by ${h(clock(run.deadlineMs))}</p>
          <p>${plural(receipt.sources, "page")} read · ${plural(receipt.supported, "supported claim")}</p>
          <p class="quiet">Research resumes when you open the lid.</p>
          <button data-action="stop" ${stopping === run.id ? "disabled" : ""}>
            ${stopping === run.id ? "Writing up what I have…" : "Wake up early and write it up"}</button>
        </div>
      </div>`;
  }
  const problem =
    run.status === "failed"
      ? `<p class="problem">${h(failures[run.failure ?? ""] ?? unexplained(run))}</p>`
      : "";
  const save = run.report ? '<button data-action="export">Save report…</button>' : "";
  return `${problem}${warning}<div class="overview"><span>${plural(receipt.sources, "page")} read · ${plural(receipt.supported, "supported claim")}</span>${save}</div>`;
}

function receiptHtml({ receipt }: RunView): string {
  const took = duration((receipt.finishedMs ?? Date.now()) - receipt.startedMs);
  const rows: [string, string][] = [
    ["Steps", String(receipt.steps)],
    ["Retries", String(receipt.retries)],
    ["Sleeps survived", String(receipt.sleeps)],
    ["Search jobs", String(receipt.searchJobs)],
    ["Jobs adding no new pages", String(receipt.withoutNewPages)],
    ["Recorded web searches", String(receipt.searches)],
    ["Pages read", String(receipt.sources)],
    ["Claims checked", String(receipt.claims)],
    ["Held up", String(receipt.supported)],
    ["Contradictions found", String(receipt.conflicts)],
    ["Unbacked statements caught after writing", String(receipt.caught)],
    ...(receipt.matters > 0
      ? [
          ["Of what a full answer should cover", `${receipt.settled} of ${receipt.matters}`] as [
            string,
            string,
          ],
        ]
      : []),
    ["Times the report was written", String(receipt.cycles.length)],
    ...(receipt.allowanceUsed === null
      ? []
      : [
          ["Of your ChatGPT allowance", `${Math.max(0, Math.round(receipt.allowanceUsed))}%`] as [
            string,
            string,
          ],
        ]),
    ["Took", took],
  ];
  // A ChatGPT subscription has no price per step, so cost only shows when there is one.
  if (receipt.costUsd > 0) rows.push(["Cost", money(receipt.costUsd)]);
  return `    <div class="receipt">
      <h2>The night's receipt</h2>
      <dl>${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${h(value)}</dd></div>`).join("")}</dl>
    </div>`;
}

/** What the owner has picked on this screen and not yet sent, by decision. */
const picks = new Map<string, string>();
/** Answers the owner typed in their own words; one of these wins over an option picked. */
const typed = new Map<string, string>();
const own = (parkedId: string) => typed.get(parkedId)?.trim() ?? "";
const picked = (parkedId: string) => own(parkedId) || picks.get(parkedId);
const answers = (run: RunView | null) =>
  (run?.parked ?? []).flatMap((p) => {
    const answer = picked(p.id);
    return answer ? [{ parkedId: p.id, answer }] : [];
  });
const ownHtml = (p: RunView["parked"][number]) =>
  `<input class="own" type="text" maxlength="500" data-own="${h(p.id)}" value="${h(typed.get(p.id) ?? "")}"
    placeholder="Or answer in your own words" aria-label="Your own answer to: ${h(p.question)}">`;

/**
 * Before the research starts: what the run means to cover, which the owner can change,
 * and the few things it would like to know first. Nothing here has to be answered.
 */
function briefHtml(run: RunView): string {
  const covering = covered(run);
  const cards = run.parked
    .map((p) => {
      const options = p.options
        .map((option) => {
          const chosen = picked(p.id) === option;
          const assumed = option === p.assumption ? `<small>what I'll assume</small>` : "";
          return `<button data-action="pick" data-parked="${h(p.id)}" data-answer="${h(option)}"
            class="${chosen ? "chosen" : ""}" aria-pressed="${chosen}">${h(option)} ${assumed}</button>`;
        })
        .join("");
      return `<div class="decision"><h3>${h(p.question)}</h3>
        ${p.why ? `<p>${h(p.why)}</p>` : ""}<div class="choices">${options}</div>${ownHtml(p)}</div>`;
    })
    .join("");
  const questions =
    run.parked.length === 0
      ? ""
      : `<h3 class="part">${plural(run.parked.length, "quick question")}</h3>
         <p>Answer any you like. What you leave, I'll assume for now and ask again in the morning.</p>${cards}`;
  const list = covering
    .map(
      (text, index) =>
        `<li><span>${h(text)}</span><button class="link" data-action="drop" data-matter="${index}" aria-label="Remove ${h(text)}">Remove</button></li>`,
    )
    .join("");
  const handing =
    run.askedFor.length === 0
      ? ""
      : `<h3 class="part">What I'll hand you</h3>
         <ul class="matters">${run.askedFor.map((item) => `<li><span>${h(item)}</span></li>`).join("")}</ul>`;
  const starts = run.askingUntilMs
    ? ` I'll start on my own at ${h(clock(run.askingUntilMs))}.`
    : "";
  return `<div class="decisions brief"><h2>Before I start</h2>
    ${questions}
    ${handing}
    <h3 class="part">What I mean to cover</h3>
    <p>A full answer should settle each of these. Remove what does not matter to you, and add what I have missed.</p>
    <ul class="matters">${list}</ul>
    <div class="add"><input id="matter" type="text" maxlength="300" placeholder="Something else I should cover" aria-label="Something else I should cover">
      <button data-action="add">Add</button></div>
    <div class="send"><p>${starts}</p>
      <button class="primary" data-action="begin">Start researching</button></div></div>`;
}

/** How well the findings cover what the run set out to cover. */
function coverageHtml(run: RunView): string {
  if (run.status === "asking" || run.matters.length === 0) return "";
  const words = { settled: "Covered", thin: "Thin", missing: "Not covered" } as const;
  const judged = run.matters.filter((matter) => matter.coverage !== null);
  if (judged.length === 0) return "";
  const settled = judged.filter((matter) => matter.coverage === "settled").length;
  const rows = run.matters
    .map(
      (matter) =>
        `<li class="${matter.coverage ?? "unjudged"}"><span>${h(matter.text)}</span><small>${matter.coverage ? words[matter.coverage] : ""}</small></li>`,
    )
    .join("");
  return `<details class="coverage"><summary>Coverage · ${settled} of ${run.matters.length} settled</summary><ul class="matters">${rows}</ul></details>`;
}

function decisionsHtml(run: RunView, deciding: boolean): string {
  if (run.status === "asking") return briefHtml(run);
  if (run.parked.length === 0) return "";
  if (run.status === "running") {
    return `<details class="later"><summary>Questions for the morning</summary>
      <ul>${run.parked.map((p) => `<li>${h(p.question)}</li>`).join("")}</ul></details>`;
  }
  // Still to decide: the choices can be changed freely until they are sent together.
  const choice = (p: RunView["parked"][number]) => p.answer ?? picked(p.id) ?? p.assumption;
  const changed = run.parked.filter((p) => choice(p) !== p.assumption);
  const cards = run.parked
    .map((p) => {
      const options = p.options
        .map((option) => {
          const assumed = option === p.assumption ? `<small>what I assumed</small>` : "";
          return `<button data-action="pick" data-parked="${h(p.id)}" data-answer="${h(option)}"
            class="${choice(p) === option ? "chosen" : ""}" aria-pressed="${choice(p) === option}"
            ${deciding ? "" : "disabled"}>${h(option)} ${assumed}</button>`;
        })
        .join("");
      const outcome =
        run.status !== "done"
          ? ""
          : choice(p) === p.assumption
            ? `<p class="outcome">You went with what I had assumed, so nothing changed.</p>`
            : `<p class="outcome">I had assumed “${h(p.assumption)}”. You chose “${h(choice(p))}”, so I looked into what that changes and rewrote the report.</p>`;
      return `<div class="decision"><h3>${h(p.question)}</h3>
        ${p.why ? `<p>${h(p.why)}</p>` : ""}<div class="choices">${options}</div>${deciding ? ownHtml(p) : ""}${outcome}</div>`;
    })
    .join("");
  if (deciding) {
    const plan =
      changed.length === 0
        ? "The highlighted choices are what I assumed. Change any that are wrong for you. If they are all right, the report stands as it is."
        : `You changed ${plural(changed.length, "choice")}. I'll look into what that changes and rewrite the report, which takes a few minutes.`;
    return `${cards}
      <div class="send"><p>${plan}</p>
      <button class="primary" data-action="decide">${changed.length === 0 ? "These are right" : "Rewrite the report"}</button></div>`;
  }
  if (run.status !== "waiting")
    return `<details class="later"><summary>Your decisions</summary>${cards}</details>`;
  return `<details class="later"><summary>Decisions used in the rewrite</summary>${cards}</details>`;
}

/**
 * The findings are what the owner reads; the research behind them is attached, folded
 * away until asked for. The research layer writes this heading above it.
 */
function reportHtml(report: string): string {
  const [findings, ...support] = report.split(/^---\n\n## Supporting material\n/m);
  if (support.length === 0) return renderMarkdown(findings);
  return `${renderMarkdown(findings)}<details class="support"><summary>Supporting material: the research behind these findings</summary>${renderMarkdown(support.join(""))}</details>`;
}

/** A failure with no wording of its own: say what the last failed step reported. */
function unexplained(run: RunView): string {
  const last = run.steps.findLast((step) => step.error)?.error;
  return last
    ? `I could not finish. The last thing that went wrong: ${last}`
    : "Something went wrong and I could not finish.";
}

/** A bar that stays at the top of the window for as long as the run is at work. */
function workingHtml(run: RunView): string {
  if (!run.work) return "";
  const what =
    run.work === "rewriting" ? "Rewriting the report with your decisions" : "Researching";
  const doing =
    run.doing.length > 0 ? `<span class="doing">${h(run.doing.join(" · "))}</span>` : "";
  return `<div class="bar"><span class="pulse"></span><strong>${what}</strong>${doing}</div>
    <div class="track"><div></div></div>`;
}

function showRun(run: RunView) {
  set("working", workingHtml(run));
  // The page forbids styles written into the markup, so the bar's length is set here.
  const bar = document.querySelector<HTMLElement>("#working .track div");
  if (bar) bar.style.width = `${Math.round(run.progress * 100)}%`;
  const short =
    run.question.length > 120 ? `${run.question.slice(0, 117).trimEnd()}…` : run.question;
  set(
    "heading",
    `<p class="eyebrow">${h(day(run.createdMs))} · ${statusWords[run.status]}</p><h1>${h(short)}</h1>${short === run.question ? "" : `<details><summary>Full question</summary><p>${h(run.question)}</p></details>`}`,
  );
  set("status", statusHtml(run));
  const deciding = run.status === "waiting" && run.parked.some((p) => p.answer === null);
  const review = document.querySelector<HTMLDetailsElement>("#review");
  if (review) review.hidden = !deciding;
  set("review-title", `Review ${plural(run.parked.length, "decision")} to finish the report`);
  const decisions = decisionsHtml(run, deciding);
  set("choices", deciding ? decisions : "");
  set("decisions", deciding ? "" : decisions);
  set("coverage", coverageHtml(run));
  const early =
    run.stoppedEarly === "allowance"
      ? `<p class="draft">I stopped researching early, to keep within your ChatGPT allowance.</p>`
      : run.stoppedEarly === "limit"
        ? `<p class="draft">I stopped researching early: ChatGPT's usage limit ran out.</p>`
        : "";
  const draft =
    early +
    (run.report && !run.reportIsFinal ? `<p class="draft">Draft, using my assumptions</p>` : "");
  set("report", run.report ? draft + reportHtml(run.report) : "");
  const tools = document.getElementById("tools");
  if (tools) tools.hidden = run.status === "asking";
  set("receipt", receiptHtml(run));
  set("graph", graphSvg(run.stages));
  set("clerks", clerksHtml(run.clerks));
  set("log", logHtml(run.steps, run.earlierSteps));
}

/** The step log: what the host lists, with the finished steps before those counted. */
function logHtml(shown: RunView["steps"], hidden: number): string {
  const earlier =
    hidden > 0 ? `<li class="earlier">${plural(hidden, "earlier step")} finished</li>` : "";
  return (
    earlier +
    shown
      .map((step) => {
        const count =
          step.status === "running" ? `try ${step.attempts}` : `took ${step.attempts} tries`;
        const tries = step.attempts > 1 ? ` <small>${count}</small>` : "";
        const why = step.error ? `<span class="why">${h(step.error)}</span>` : "";
        return `<li class="${step.status}">${h(step.label)}${tries}${why}</li>`;
      })
      .join("")
  );
}

function showAsk(current: AppState) {
  set("clerks", clerksHtml(current.clerks));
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
  const used = current.allowance
    ? ` This account's allowance is ${Math.round(current.allowance.usedPercent)}% used and resets on ${h(day(current.allowance.resetAtMs))}.`
    : "";
  set(
    "allowance",
    current.freeAccount
      ? `You're signed in with a free ChatGPT account. One question will probably use all or most of its monthly allowance, and an overnight run will stop early when it runs out. A nap is the better choice.${used}`
      : "",
  );
  set(
    "standing",
    current.freeAccount || !current.allowance
      ? ""
      : `${used.trim()} A question stops researching once it has used a fifth of the allowance.`,
  );
  set(
    "account",
    `Signed in with ChatGPT${current.freeAccount ? " (free account)" : ""} · <button class="link" data-action="disconnect">Sign out</button>`,
  );
}

function render() {
  if (!state) return;
  const next = !state.connected ? "connect" : state.run ? `run:${state.run.id}` : "ask";
  if (next !== screen) {
    screen = next;
    shown.clear();
    picks.clear();
    typed.clear();
    app.innerHTML = next === "connect" ? connectScreen : next === "ask" ? askScreen : runScreen;
    document.body.className = "";
    window.scrollTo(0, 0);
  }
  const status = state.run?.status;
  const mood = status === "running" ? "night" : status && status !== "asking" ? "morning" : "dusk";
  if (document.body.className !== mood) {
    document.body.className = mood;
    for (const panel of app.querySelectorAll<HTMLDetailsElement>("#tools details"))
      panel.open = false;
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
      const examplesPanel = button.closest("details");
      if (examplesPanel) examplesPanel.open = false;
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
    case "pick":
      picks.set(button.dataset.parked ?? "", button.dataset.answer ?? "");
      typed.delete(button.dataset.parked ?? "");
      return render();
    case "drop":
      if (state.run) covered(state.run).splice(Number(button.dataset.matter), 1);
      return render();
    case "add": {
      const box = document.getElementById("matter") as HTMLInputElement;
      const text = box.value.trim();
      if (text && state.run) covered(state.run).push(text);
      return render();
    }
    case "begin":
      return send({
        type: "begin",
        runId,
        answers: answers(state.run),
        matters: state.run ? covered(state.run) : [],
      });
    case "decide":
      // The bar at the top is where the work now shows; bring it into view.
      window.scrollTo({ top: 0, behavior: "smooth" });
      return send({
        type: "decide",
        runId,
        answers: answers(state.run),
      });
    case "export":
      return send({ type: "export", runId });
  }
});

app.addEventListener("input", (event) => {
  const box = event.target as HTMLInputElement;
  if (!box.dataset?.own) return;
  typed.set(box.dataset.own, box.value);
  render();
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
