import type { Brief } from "../desk/brief.ts";
import { eventTime, timeSuffix } from "../desk/deadlines.ts";
import { recommendationFor } from "../desk/decision.ts";
import type { Item } from "../host/protocol.ts";

export const openQuestions = (j: Item) =>
  j.brief?.open.filter((q) => !Object.hasOwn(j.answers, q.question)) ?? [];
export const incomplete = (j: Item) =>
  !!j.error || !j.brief || j.brief.coverage !== "all identified files checked";
export function inbox(jobs: Item[]) {
  return jobs.filter(
    (j) => !j.stopped && !j.pending && (!j.choice || j.changed || j.choice.review || j.error),
  );
}
export function guidance(j: Item) {
  if (j.pending)
    return {
      action: "progress",
      title: "Checking documents",
      note: "You can leave this page. Keep Bid Deck open while the check runs.",
    };
  if (incomplete(j))
    return {
      action: "files",
      title: j.error ? "Check interrupted" : "Some information is missing",
      note:
        j.error ||
        j.brief?.gaps[0]?.problem ||
        j.brief?.missing[0]?.document ||
        "Check the original posting for missing documents.",
    };
  const q = j.brief && recommendationFor(j.brief, j.answers).blocker;
  if (q) return { action: "questions", title: q.question, note: q.why };
  return {
    action: "decide",
    title: j.choice?.review
      ? "Revisit your decision"
      : j.choice
        ? "Decision recorded"
        : "Choose your next step",
    note: j.choice?.review
      ? "The facts behind your decision changed."
      : j.choice?.why || "Review the work and dates, then decide whether to prepare an estimate.",
  };
}
/** Strip model bookkeeping from labels. Source quotes stay verbatim. */
export const displayLabel = (s?: string) =>
  /^\s*(?:not (?:stated|provided|specified|given|shown|listed|identified)|none|unknown|n\/?a)\b/i.test(
    s ?? "",
  )
    ? ""
    : s?.replace(/\s*\(claims? [\d, ]+\)$/i, "").trim();
export function projectName(j: Item) {
  // Keep the advertised deadline on the listing. Only a checked date belongs
  // beside the project name. Never shorten a name entered by the bidder.
  if (j.title !== j.listing?.title) return j.title;
  const match = j.title.match(
    /^(?:sealed )?(?:bids?|proposals?) (?:accepted until|due|received until) .{0,48}?\d{1,2}[-/]\d{1,2}[-/]\d{2,4} for (.{6,})$/i,
  );
  return match?.[1] ?? j.title;
}
export function requestText(j: Item, q: Brief["open"][number]) {
  const b = j.brief;
  const project = [
    j.title,
    displayLabel(b?.solicitation.number),
    b?.sites.length === 1 ? b.sites[0].name : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const documents = new Map<string, { title: string; pages: Set<number> }>();
  for (const id of q.claimIds) {
    const source = j.sources[id];
    if (!source) continue;
    const doc = documents.get(source.file) ?? { title: source.title, pages: new Set<number>() };
    doc.pages.add(source.page);
    documents.set(source.file, doc);
  }
  const sources = Array.from(
    documents.values(),
    ({ title, pages }) =>
      `${title} (${pages.size > 1 ? "pages" : "page"} ${Array.from(pages)
        .sort((a, b) => a - b)
        .join(", ")})`,
  );
  return [project, q.question, sources.length ? `Related documents: ${sources.join(", ")}` : ""]
    .filter(Boolean)
    .join("\n\n");
}
export function dateLabel(when: string, zone?: string) {
  if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(when)) return when;
  const d = new Date(`${when.replace(" ", "T") + (when.length === 10 ? "T12:00" : "")}:00Z`);
  if (!Number.isFinite(+d)) return when;
  return (
    d.toLocaleString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
      ...(when.length === 10 ? {} : { hour: "numeric", minute: "2-digit" }),
    }) + timeSuffix({ when, zone })
  );
}
export const basisLabels = {
  requirements: "Bid requirements",
  events: "Dates and deadlines",
  scope: "Work to price",
  changes: "Addenda and revisions",
  missing: "Missing documents",
  gaps: "Unreadable or unavailable pages",
  open: "Open questions",
};

export function bidDeadline(events: Brief["events"]) {
  const deadlines = events.filter((e) => {
    const name = e.name.split(";")[0].replace(/\s+(?:and|&) (?:public )?opening\b/i, "");
    return (
      /\b(bids?|proposals?|submissions?|responses?|applications?|offers?|quotations?)\b/i.test(
        name,
      ) &&
      /\b(due|submit|submission|deadline|receipt|cutoff|received|closing|accepted until)\b/i.test(
        name,
      ) &&
      !/opening|reading|prequal|answers?|questions?|clarif|walk|requests?|substitution|registration|protest|rfi|notice|intent|form|withdraw|attendance|advertis|award/i.test(
        name,
      )
    );
  });
  const first = deadlines[0];
  return first && deadlines.every((e) => e.when === first.when && e.zone === first.zone)
    ? first
    : undefined;
}
export function deadlinePassed(events: Brief["events"], now: string) {
  const due = bidDeadline(events);
  if (!due || !/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(due.when)) return false;
  const clock = due.when.length === 10 ? `${due.when}T00:00` : due.when.replace(" ", "T");
  const instant = new Date(`${clock}:00Z`);
  if (!Number.isFinite(+instant) || instant.toISOString().slice(0, 16) !== clock) return false;
  // An unstated time zone cannot establish closure within the same day.
  return due.when.length === 10 || !due.zone ? due.when < now.slice(0, 10) : eventTime(due) < now;
}
export function topic(name: string) {
  if (/deadline|when|time|days? before|date\b|cutoff|due\b|site walk/i.test(name))
    return "Dates and deadlines";
  if (/qualif|licen|certif|eligib|bond|insurance|experience/i.test(name)) return "Qualifications";
  if (/drawing|missing|attachment|page|exhibit|document/i.test(name)) return "Documents";
  if (
    /price|pric[ei]|cost|work|electric|power|install|scope|supply|furnish|alternate|quantity|responsib/i.test(
      name,
    )
  )
    return "Pricing and scope";
  return "Other questions";
}
