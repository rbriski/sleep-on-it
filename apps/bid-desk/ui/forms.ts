import { priorities } from "../desk/decision.ts";
import { business, businessOf } from "../desk/profile.ts";
import type { Command, Item, State } from "../host/protocol.ts";
import { decisionReason, decisions, pending } from "./decision.ts";
import { btn, esc } from "./html.ts";
import { basisLabels, incomplete } from "./review.ts";
import { count } from "./stages.ts";

const hidden = (name: string, value: string) =>
  `<input type="hidden" name="${name}" value="${esc(value)}">`;
const field = (label: string, name: string, value = "", kind = "text") =>
  `<label>${esc(label)}<input name="${name}" type="${kind}" value="${esc(value)}" maxlength="500" required></label>`;
const area = (label: string, name: string, value = "", max = 500, required = true) =>
  `<label>${esc(label)}<textarea name="${name}" rows="${name === "text" ? 12 : 3}" maxlength="${max}" ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
const options = (items: readonly string[], value?: string) =>
  items.map((k) => `<option ${k === value ? "selected" : ""}>${esc(k)}</option>`).join("");
export function modal(
  dialog: HTMLDialogElement,
  title: string,
  body: string,
  type = "",
  label = "",
  id = "",
) {
  dialog.innerHTML = `<form data-form="${esc(type)}" data-id="${esc(id)}"><header><h2 id="dialog-title">${esc(title)}</h2>${btn("Close", "close", "", "link")}</header>${body}<output role="status"></output>${label ? `<button class="primary" type="submit">${esc(label)}</button>` : ""}</form>`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector<HTMLElement>("textarea:not([hidden]),input:not([type=hidden])")?.focus();
}
export function setup(dialog: HTMLDialogElement, s: State) {
  if (s.protected && !s.manager)
    return modal(
      dialog,
      "Unlock your saved profile",
      field("Passphrase", "password", "", "password"),
      "unlock",
      "Unlock",
    );
  const value = s.settings.id === "demo" ? "" : JSON.stringify(businessOf(s.settings), null, 2);
  modal(
    dialog,
    "Business profile",
    `<p>Choose a JSON file with a business name and a list of products or services. Check your profile before saving.</p>
 <div class="buttons">${btn("Choose JSON file", "choose", "", "primary")}${btn("Copy example", "template", "", "link")}</div>
 <div id="profile-preview"></div>
 <details><summary>Paste or edit JSON</summary><textarea aria-label="Business profile JSON" name="profile" spellcheck="false" rows="9">${esc(value)}</textarea></details>
 <details><summary>Review settings</summary><label>Focus the recommendation on<select name="priority">${options(priorities, s.settings.priority)}</select></label><label>Minutes per check<input name="budget" type="number" min="5" max="720" value="${s.settings.budget}" required></label></details>
 <small>Keep passwords and private links out of this file. The clerks use the profile when reviewing bids. Public web searches use only offers and region.</small>`,
    "business",
    "Save profile",
  );
}
export function preview(dialog: HTMLDialogElement, value: string) {
  const target = dialog.querySelector<HTMLElement>("#profile-preview");
  const field = dialog.querySelector<HTMLTextAreaElement>("[name=profile]");
  if (!target || !field) return;
  field.value = value;
  target.textContent = "";
  const b = parseProfile(value);
  target.innerHTML = `<div class="note"><b>${esc(b.name)}</b><p>${esc(b.offers.join(" · "))}</p><small>${esc(b.region)} · ${esc(b.role)} · ${count(b.sources.length, "listing page")}</small></div>`;
}
function parseProfile(text: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw Error("Choose a JSON file or paste valid JSON first.");
  }
  const r = business.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    throw Error(`Check ${first.path.join(" → ") || "the profile"} · ${first.message}`);
  }
  return r.data;
}
export function packet(dialog: HTMLDialogElement, s: State, j?: Item, url = "") {
  const lead = s.search?.leads.find((l) => l.url === url);
  const pdf = /\.pdf(?:[?#]|$)/i.test(url);
  const pdfs = [url, ...(lead?.attachments ?? []).map((l) => l.url)].join("\n");
  const refs = j?.references?.join("\n") || (!pdf ? url : "");
  modal(
    dialog,
    j ? "Bid documents" : "Check a bid",
    field("Bid title", "title", j?.title || lead?.title || "") +
      (j
        ? `<p>Keeping ${count(j.documents.length, "existing document")}. Add any revisions below.</p>`
        : "") +
      area("Public PDF links · one per line", "urls", pdf ? pdfs : "", 15000, false) +
      `<label>Check for revisions<select name="frequency">${["once", "nightly", "four hours"].map((key, i) => `<option value="${key}" ${key === j?.frequency ? "selected" : ""}>${["Just this once", "Nightly", "Every four hours"][i]}</option>`).join("")}</select></label>
 <details ${refs ? "open" : ""}><summary>Posting links for reference</summary>${area("These pages are saved separately. Attach the documents to check them.", "references", refs, 15000, false)}</details>
 <p>ChatGPT will analyze the bid documents, profile and relevant prior decisions. Keep Bid Deck open while the clerks work.</p>
 <button type="submit" data-attach>Choose PDFs and check</button>`,
    "packet",
    j ? "Save and recheck" : "Check PDF links",
    j?.id,
  );
}
export function choice(dialog: HTMLDialogElement, j: Item, action: string, now: string) {
  const basis =
    j.choice?.basis ?? (incomplete(j) ? "gaps" : pending(j).length ? "open" : "requirements");
  modal(
    dialog,
    `${action} · ${j.title}`,
    hidden("action", action) +
      area(
        "Reason for this decision",
        "reason",
        j.choice?.action === action && !j.choice.review
          ? j.choice.why
          : decisionReason(j, action, now),
      ) +
      `<label>Revisit when this changes<select name="basis">${Object.entries(basisLabels)
        .map(([k, v]) => `<option value="${k}" ${basis === k ? "selected" : ""}>${v}</option>`)
        .join("")}</select></label>
 <small>${pending(j).length ? `${count(pending(j).length, "decision")} still open. ` : ""}This records your intent. No bid will be submitted.</small>`,
    "choice",
    "Record decision",
    j.id,
  );
}
export function answer(dialog: HTMLDialogElement, j: Item, question: string) {
  const q =
    decisions(j).find((c) => c.question === question) ??
    j.brief?.open.find((c) => c.question === question);
  if (!q) return;
  const options = decisions(j).find((c) => c.question === question)?.options ?? [];
  modal(
    dialog,
    "Your answer",
    `<h3>${esc(q.question)}</h3><p>${esc(q.why)}</p>
 ${options.map((p, i) => `<div class="line"><button class="link" type="button" data-action="branch" data-answer="${esc(p.answer)}" data-question="${esc(q.question)}" data-id="${i}">${esc(p.answer)}</button><small>${esc(p.effect)}</small></div>`).join("")}` +
      area("Confirmed information", "answer", j.answers[q.question] || "") +
      hidden("evidence", JSON.stringify(q.claimIds)) +
      "<small>Save only confirmed information. The writer will revisit affected sections.</small>",
    "answer",
    "Save answer",
    question,
  );
}
export function ask(dialog: HTMLDialogElement, j: Item) {
  modal(
    dialog,
    "Ask the decision analyst",
    area("What would you like the analyst to reconsider?", "question", "", 2000) +
      "<small>This rechecks the evidence and keeps your answers unchanged.</small>",
    "discuss",
    "Ask analyst",
    j.id,
  );
}
export function editForm(dialog: HTMLDialogElement, j: Item, id: string) {
  const p = j.draft?.sections.find((p) => p.id === id);
  if (!p || !j.draft) return;
  modal(
    dialog,
    `Edit ${p.title}`,
    area("Draft wording", "text", p.text, 25000) +
      hidden("section", p.id) +
      hidden("run", j.draft.run) +
      "<small>The writer will preserve your changes and show any later suggestions alongside them.</small>",
    "edit",
    "Save changes",
    j.id,
  );
}
export function submit(form: HTMLFormElement, attach: boolean, s: State, j?: Item): Command {
  const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const type = form.dataset.form,
    id = form.dataset.id ?? "";
  const lines = (t: string) =>
    t
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean);
  const owner = j?.owner || s.settings.owner || "You";
  if (type === "business")
    return {
      type,
      business: parseProfile(data.profile),
      priority: priorities.find((p) => p === data.priority) ?? "Overall fit",
      budget: Number(data.budget),
    };
  if (type === "packet") {
    const urls = lines(data.urls),
      references = lines(data.references);
    if (!id && !attach && !urls.length)
      throw Error("Add a public PDF link or choose a PDF to check.");
    for (const url of [...urls, ...references])
      if (!URL.canParse(url) || !/^https?:\/\//i.test(url))
        throw Error("Use a full http or https link.");
    return {
      type,
      id: id || undefined,
      owner,
      urls,
      references,
      attach,
      title: data.title,
      frequency: data.frequency as Item["frequency"],
    };
  }
  if (type === "answer" && j)
    return {
      type,
      id: j.id,
      answer: data.answer,
      question: id,
      evidence: JSON.parse(data.evidence),
    };
  return { type, id, ...data, ...(type === "choice" ? { owner } : {}) } as Command;
}

export function settings(dialog: HTMLDialogElement, s: State) {
  const active = s.settings.business?.name || "Prepared business profile";
  modal(
    dialog,
    "Settings",
    `
    <section class="setting"><div><h3>${esc(active)}</h3><p>${s.settings.id === "demo" ? "The clerks are using this example profile to find bids and draft responses." : "The clerks use this profile to match listings and prepare your response."}</p></div>
    ${btn("Change profile", "setup")}</section>
    <section class="setting"><div><h3>ChatGPT · ${s.connected ? "Connected" : "Disconnected"}</h3><p>Analysis uses your bid documents, profile and relevant past decisions. Public web searches use your offers and region.</p></div>
    ${s.connected ? btn("Disconnect", "disconnect") : btn("Connect ChatGPT", "connect")}</section>
    ${s.boards.length ? `<h3>Watched pages</h3>${s.boards.map((b) => `<div class="setting"><div><b>${esc(b.title)}</b><small>${esc(b.url)}</small></div>${btn("Stop watching", "unwatch", b.url)}</div>`).join("")}` : ""}
    <div class="buttons">${btn("Try a sample bid", "demo", "", "link")}</div>`,
  );
}
