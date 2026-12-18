import { exampleBusiness } from "../desk/profile.ts";
import type { Command, State } from "../host/protocol.ts";
import { detail, isTab, type Tab } from "./brief.ts";
import { answerHistory, decisions, pending } from "./decision.ts";
import {
  answer,
  ask,
  choice,
  editForm,
  modal,
  packet,
  preview,
  settings,
  setup,
  submit,
} from "./forms.ts";
import { answerUpdate, fullDraft, related, section } from "./response.ts";
import { openQuestions, requestText } from "./review.ts";
import { workflow } from "./workflow.ts";
import { bids, discover, firstJob, type Screen, top } from "./workspace.ts";

declare global {
  interface Window {
    deck: {
      choose(): Promise<string | undefined>;
      copy(text: string): Promise<void>;
      state(): Promise<State | undefined>;
      send(command: Command): Promise<void>;
    };
  }
}
const root = document.querySelector("#root") as HTMLElement;
const notice = document.querySelector("#notice") as HTMLElement;
const dialog = document.querySelector("dialog") as HTMLDialogElement;
let state: State;
let impact: { id: string; titles: string[] } | undefined;
let screen: Screen = "workflow",
  tab: Tab = "decide",
  selected = "",
  clerk = "",
  decision = "",
  index = 0,
  frame = -1;
let sending = false,
  serialized = "",
  version = 0,
  request = 0,
  paused = false,
  timer = 0;
const current = () => state?.jobs.find((j) => j.id === selected);
function message(value: unknown) {
  const n = ++version;
  const target = dialog.open ? (dialog.querySelector("output") ?? notice) : notice;
  target.textContent =
    value instanceof Error
      ? value.message.replace(/^Error invoking remote method '[^']+': Error: /, "")
      : String(value);
  notice.hidden = dialog.open;
  if (dialog.open) target.scrollIntoView({ block: "nearest" });
  setTimeout(() => {
    if (version === n) notice.hidden = true;
  }, 5000);
}
function showMoreDecisions() {
  const list = root.querySelector(".issues");
  const more = root.querySelector<HTMLButtonElement>("#more-decisions");
  if (!list || !more) return;
  more.hidden = list.scrollHeight <= list.clientHeight + 1;
  more.textContent =
    list.scrollTop + list.clientHeight < list.scrollHeight - 1
      ? "More decisions ↓"
      : "Scroll to top ↑";
}
window.addEventListener("resize", showMoreDecisions);
function filter(box: HTMLInputElement) {
  const query = box.value.trim().toLowerCase();
  const cases = box.id === "decision-search";
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(cases ? ".pick" : ".record")];
  for (const b of buttons) b.hidden = !`${b.textContent} ${b.title}`.toLowerCase().includes(query);
  for (const div of root.querySelectorAll<HTMLElement>(".impact"))
    div.hidden = !div.querySelector(".pick:not([hidden])");
  const none = root.querySelector<HTMLElement>(".no-results");
  if (none) none.hidden = !buttons.every((b) => b.hidden);
  if (cases) showMoreDecisions();
}
function currentClerk() {
  return (
    root.querySelector<HTMLElement>(".node.running button[data-id=write]") ??
    root.querySelector<HTMLElement>(".node.responding button, .node.running button")
  );
}
function redraw(keep = false) {
  const lastClerk = currentClerk()?.dataset.id;
  const before = document.activeElement;
  const active =
    before instanceof HTMLInputElement && before.type === "search" ? before : undefined;
  const positions = [".issues", ".rail", "#clerk-report"].map((selector) => {
    const el = root.querySelector(selector);
    return { selector, top: el?.scrollTop, left: el?.scrollLeft };
  });
  const sections = [
    ".board details",
    ".support details",
    ".workspace details",
    "#clerk-report details",
  ];
  const disclosures = sections.map((selector) => ({
    selector,
    open: [...root.querySelectorAll<HTMLDetailsElement>(selector)].map((d) => d.open),
  }));
  const checks = [...root.querySelectorAll<HTMLInputElement>('[type="checkbox"]')].map(
    (b) => b.checked,
  );
  const query = root.querySelector<HTMLInputElement>('input[type="search"]');
  const j = current();
  const content =
    screen === "bids"
      ? bids(state)
      : screen === "find"
        ? discover(state)
        : j && tab !== "decide"
          ? `<div class="support">${detail(j, state, "Workflow", tab, index, false)}</div>`
          : workflow(state, j, clerk, decision, frame, paused);
  root.innerHTML = `${top(state, screen)}<main>${content}</main>`;
  const update = root.querySelector("#response-update");
  if (update && j && impact?.id === j.id)
    update.textContent = answerUpdate(state, j, impact.titles);
  const panel = root.querySelector<HTMLDialogElement>("#clerk-report");
  if (panel) {
    panel.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeReport();
    });
    panel.showModal();
  }
  if (keep) {
    for (const { selector, open } of disclosures)
      root.querySelectorAll<HTMLDetailsElement>(selector).forEach((d, i) => {
        if (open[i] != null) d.open = open[i];
      });
    root.querySelectorAll<HTMLInputElement>('[type="checkbox"]').forEach((b, i) => {
      b.checked = checks[i] ?? b.checked;
    });
    if (query?.value) {
      const box = root.querySelector<HTMLInputElement>(`#${query.id}`);
      if (box) {
        box.value = query.value;
        filter(box);
        if (active) {
          box.focus({ preventScroll: true });
          box.setSelectionRange(active.selectionStart, active.selectionEnd);
        }
      }
    }
    if (before instanceof HTMLButtonElement)
      Array.from(root.querySelectorAll<HTMLButtonElement>("button"))
        .find(
          (b) =>
            b.dataset.action === before.dataset.action &&
            b.dataset.id === before.dataset.id &&
            b.textContent === before.textContent,
        )
        ?.focus({ preventScroll: true });
  }
  for (const { selector, top, left } of positions) {
    const el = root.querySelector(selector);
    if (el && top != null && left != null) {
      el.scrollTop = top;
      el.scrollLeft = left;
    }
  }
  root.querySelector(".issues")?.addEventListener("scroll", showMoreDecisions);
  showMoreDecisions();
  // Never scroll the entire window when a clerk changes on a narrow screen.
  const activeClerk = currentClerk();
  const rail = root.querySelector(".rail");
  if (
    rail &&
    rail.scrollWidth > rail.clientWidth &&
    activeClerk &&
    lastClerk !== activeClerk.dataset.id
  ) {
    const x = activeClerk.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    rail.scrollLeft += x - (rail.clientWidth - activeClerk.clientWidth) / 2;
  }
}
function closeReport() {
  const id = clerk;
  clerk = "";
  root.querySelector<HTMLDialogElement>("#clerk-report")?.close();
  redraw(true);
  root
    .querySelector<HTMLElement>(`.node button[data-id="${CSS.escape(id)}"]`)
    ?.focus({ preventScroll: true });
}
function stopPlayback() {
  clearTimeout(timer);
  paused = false;
  frame = -1;
}
function go(to: Screen = "workflow", id = selected) {
  notice.hidden = true;
  stopPlayback();
  tab = "decide";
  impact = undefined;
  screen = to;
  selected = id;
  clerk = "";
  decision = "";
  index = 0;
  if (dialog.open) dialog.close();
  redraw();
  window.scrollTo(0, 0);
}
function advance() {
  clearTimeout(timer);
  frame++;
  if (frame >= 6) frame = -1;
  redraw();
  if (frame >= 0 && !paused) timer = window.setTimeout(advance, 4200);
}
function showDecision(question: string, answered = false) {
  clerk = "";
  if (dialog.open) dialog.close();
  stopPlayback();
  tab = "decide";
  decision = question;
  redraw(true);
  const pick = root.querySelector<HTMLElement>(".pick[aria-pressed=true]");
  const search = root.querySelector<HTMLInputElement>("#decision-search");
  if (search && pick?.hidden) {
    search.value = "";
    filter(search);
  }
  pick?.scrollIntoView({ block: "nearest" });
  const target = root.querySelector("#decisions");
  if (answered) {
    const heading = target?.querySelector("h2");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  if (target) {
    const y =
      target.getBoundingClientRect().top - (root.querySelector(".top")?.clientHeight ?? 0) - 12;
    if (y < 0 || (answered && y > window.innerHeight / 3)) window.scrollBy(0, y);
  }
}
// Only the read-only handoff follows changes. A form or manual edit always stays put.
function updating() {
  return dialog.open ? dialog.querySelector<HTMLElement>(".section-detail[data-updating]") : null;
}
function updateSection(view: HTMLElement) {
  const j = current();
  const p = j?.draft?.sections.find((p) => p.id === view.dataset.updating);
  if (!j || !p) return dialog.close();
  const template = document.createElement("template");
  template.innerHTML = section(state, j, p);
  const next = template.content.firstElementChild;
  if (!next) return;
  const shown = new Set(
    [...view.querySelectorAll("details[open] > summary")].map((el) => el.textContent),
  );
  for (const d of next.querySelectorAll("details")) {
    if (shown.has(d.querySelector("summary")?.textContent ?? "")) d.open = true;
  }
  if (view.isEqualNode(next)) return;
  const y = dialog.scrollTop;
  view.replaceWith(next);
  dialog.scrollTop = y;
}
async function refresh(force = false) {
  const token = ++request;
  const next = await window.deck.state();
  const view = updating();
  if (!next || token !== request || (!force && ((dialog.open && !view) || sending))) return;
  const json = JSON.stringify(next);
  if (json === serialized && !force) return;
  const first = !state || state.demo !== next.demo;
  state = next;
  serialized = json;
  if (first || !current()) selected = firstJob(state)?.id ?? "";
  redraw(!first && !force);
  if (view) updateSection(view);
}
async function send(c: Command) {
  if (sending) return;
  sending = true;
  const prev = state.jobs.map((j) => j.id);
  const chosen = current();
  const last =
    c.type === "answer"
      ? decisions(chosen ?? state.jobs[0]).find((d) => d.question === c.question)
      : undefined;
  const first =
    c.type === "answer"
      ? pending(chosen ?? state.jobs[0]).find((x) => x.question !== c.question)
      : undefined;
  try {
    if (c.type === "connect") message("Finish signing in in your browser.");
    await window.deck.send(c);
    if (["source", "posting", "export", "exportDraft"].includes(c.type)) return;
    if (dialog.open) dialog.close();
    await refresh(true);
    switch (c.type) {
      case "demo":
        go("find", firstJob(state)?.id ?? "");
        break;
      case "company":
        go("workflow", firstJob(state)?.id ?? "");
        break;
      case "packet": {
        const job = c.id || state.jobs.find((j) => !prev.includes(j.id))?.id;
        if (job) go("workflow", job);
        break;
      }
      case "unlock":
        setup(dialog, state);
        break;
      case "business":
        go("find");
        message("Business profile saved.");
        break;
      case "connect":
        if (state.configured && !chosen) go("find");
        message("ChatGPT connected.");
        break;
      case "answer": {
        const earlier = chosen?.writing && impact?.id === c.id ? impact.titles : [];
        const changes =
          chosen?.draft?.sections
            .filter((p) => !last?.sections.length || last.sections.includes(p.id))
            .map((p) => p.title) ?? [];
        impact = { id: c.id, titles: [...new Set([...earlier, ...changes])] };
        showDecision(first?.question || "", true);
        if (!root.querySelector("#response-update")) message("Answer saved.");
        break;
      }
      case "edit":
        message("Section saved.");
        break;
      case "choice":
        go("workflow");
        message("Decision saved. No bid was submitted.");
        break;
      case "check":
      case "restore":
        go("workflow", c.id);
        break;
      case "archive":
        go("bids", firstJob(state)?.id ?? "");
        break;
      case "discuss":
        root.querySelector(".discussion")?.scrollIntoView();
        break;
    }
  } catch (e) {
    message(e);
  } finally {
    sending = false;
  }
}

async function click(el: HTMLButtonElement) {
  const a = el.dataset.action ?? "",
    id = el.dataset.id ?? "",
    j = current();
  switch (a) {
    case "nav":
      return go(id as Screen);
    case "job":
      return go("workflow", id);
    case "back":
      return go("workflow");
    case "tab":
      if (isTab(id)) {
        tab = id;
        index = 0;
        stopPlayback();
        redraw();
        window.scrollTo(0, 0);
      }
      return;
    case "play":
      if (!state.demo || !state.jobs.some((j) => j.id === id)) return;
      go("workflow", id);
      paused = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      advance();
      return;
    case "pause":
      paused = !paused;
      clearTimeout(timer);
      redraw();
      if (!paused) timer = window.setTimeout(advance, 4200);
      return;
    case "advance":
      return advance();
    case "finish":
      stopPlayback();
      return redraw();
    case "question":
      index = Number(id);
      return redraw();
    case "clerk":
      if (dialog.open) dialog.close();
      if (frame >= 0) {
        clearTimeout(timer);
        paused = true;
      }
      clerk = id;
      redraw(true);
      return;
    case "closeClerk":
      return closeReport();
    case "locate": {
      closeReport();
      const page = root.querySelector<HTMLElement>(`.sheet[data-id="${CSS.escape(id)}"]`);
      page?.focus({ preventScroll: true });
      page?.scrollIntoView({ block: "center" });
      return;
    }
    case "moreDecisions": {
      const list = root.querySelector(".issues");
      if (list)
        list.scrollTop =
          list.scrollTop + list.clientHeight < list.scrollHeight - 1
            ? list.scrollTop + list.clientHeight - 24
            : 0;
      return;
    }
    case "allCases":
      showDecision("");
      root.querySelector("#decisions")?.scrollIntoView();
      return;
    case "focusCase":
    case "case":
      return showDecision(id);
    case "nextCase": {
      if (!j) return;
      const open = pending(j);
      return showDecision(
        open[(open.findIndex((q) => q.question === id) + 1) % open.length]?.question ?? "",
      );
    }
    case "branch": {
      if (!j) return;
      const item = decisions(j).find((c) => c.question === el.dataset.question);
      const path = item?.options[Number(id)];
      if (!item || !path || path.answer !== el.dataset.answer)
        return message("The choices changed. Reopen this decision to review the latest options.");
      return send({
        type: "answer",
        id: j.id,
        question: item.question,
        answer: path.answer,
        evidence: item.claimIds,
      });
    }
    case "jump":
      return root.querySelector("#draft")?.scrollIntoView();
    case "related": {
      const part = j?.draft?.sections.find((p) => p.id === id);
      if (j && part) return modal(dialog, `${part.title} decisions`, related(j, id));
      return;
    }
    case "section": {
      if (clerk) closeReport();
      const p = j?.draft?.sections.find((p) => p.id === id);
      if (p && j) return modal(dialog, p.title, section(state, j, p));
      return;
    }
    case "full":
      if (j) return modal(dialog, j.title, fullDraft(j));
      return;
    case "edit":
      if (j) return editForm(dialog, j, id);
      return;
    case "accept":
      if (j?.draft)
        return send({
          type: "edit",
          section: id,
          id: j.id,
          run: j.draft.run,
          text: "",
          accept: true,
        });
      return;
    case "choice":
      if (j) return choice(dialog, j, id, state.now);
      return;
    case "answer":
      if (j) return answer(dialog, j, id);
      return;
    case "answers":
      if (j) return modal(dialog, "Confirmed answers", answerHistory(j));
      return;
    case "retryDiscussion": {
      const c = j?.draft?.comments[Number(id)];
      if (j && c && !c.earlier && !c.answer)
        return send({ type: "discuss", id: j.id, question: c.question });
      return;
    }
    case "discuss":
      if (j) return ask(dialog, j);
      return;
    case "copy":
    case "copyCase": {
      if (!j) return;
      const q =
        a === "copy" ? openQuestions(j)[Number(id)] : decisions(j).find((c) => c.question === id);
      if (q) {
        await window.deck.copy(requestText(j, q));
        message("Question and source copied.");
      }
      return;
    }
    case "close":
      return dialog.close();
    case "settings":
      return settings(dialog, state);
    case "setup":
      return setup(dialog, state);
    case "choose": {
      const text = await window.deck.choose();
      if (text != null) preview(dialog, text);
      return;
    }
    case "template":
      await window.deck.copy(JSON.stringify(exampleBusiness, null, 2));
      return message("Example profile copied. Replace the sample details with your own.");
    case "discover": {
      const web =
        root.querySelector<HTMLInputElement>("#web")?.checked ??
        !state.settings.business?.sources.length;
      if (!web && !state.settings.business?.sources.length)
        return message("Select web search or add a listing page to your profile.");
      return send({
        type: "discover",
        web,
        auto: root.querySelector<HTMLInputElement>("#auto")?.checked ?? false,
      });
    }
    case "lead":
    case "packet":
      if (!state.configured) return setup(dialog, state);
      if (!state.connected) return settings(dialog, state);
      return packet(dialog, state, a === "packet" && id ? j : undefined, a === "lead" ? id : "");
    case "posting":
    case "unwatch":
      return send({ type: a, url: id });
    case "file":
      return send({ type: "source", id, page: 1 });
    case "source": {
      const source = j?.sources[id];
      if (source) return send({ type: "source", id: source.file, page: source.page });
      return;
    }
    case "demo":
    case "company":
    case "connect":
    case "disconnect":
      return send({ type: a });
    case "draft":
    case "exportDraft":
    case "export":
    case "check":
    case "stop":
    case "archive":
    case "restore":
    case "seen":
      return send({ type: a, id });
  }
}
document.addEventListener("click", (e) => {
  const el = (e.target as Element).closest<HTMLButtonElement>("[data-action]");
  if (!el) return;
  e.preventDefault();
  if (!sending || el.dataset.action === "close") void click(el).catch(message);
});
dialog.addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    void send(
      submit(
        e.target as HTMLFormElement,
        e.submitter?.hasAttribute("data-attach") ?? false,
        state,
        current(),
      ),
    );
  } catch (err) {
    message(err);
  }
});
dialog.addEventListener("input", (e) => {
  if ((e.target as HTMLInputElement).name === "profile") {
    const div = dialog.querySelector("#profile-preview");
    if (div) div.textContent = "";
  }
});
root.addEventListener("input", (e) => {
  const box = e.target as HTMLInputElement;
  if (box.type === "search") filter(box);
});
setInterval(() => {
  if (!sending && (!dialog.open || updating()) && frame < 0) void refresh().catch(message);
}, 1250);
void refresh(true).catch(message);
