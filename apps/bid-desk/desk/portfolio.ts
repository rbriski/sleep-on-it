import { createHash } from "node:crypto";
import type { Brief } from "./brief.ts";
import type { Lead } from "./discovery.ts";
import type { Ledger } from "./ledger.ts";
import type { DocumentRef } from "./types.ts";

export type Frequency = "once" | "nightly" | "four hours";
export interface Job {
  id: string;
  title: string;
  owner: string;
  documents: DocumentRef[];
  frequency: Frequency;
  next?: number;
  last?: number;
  success?: number;
  run?: string;
  prior?: string;
  pending?: string;
  attempt?: string;
  writing?: string;
  refreshDraft?: boolean;
  draftError?: string;
  profileVersion?: number;
  origin?: string;
  listing?: Lead;
  error?: string;
  changed?: boolean;
  stopped?: boolean;
}
export interface Board {
  stopped?: boolean;
  url: string;
  title: string;
  next: number;
  last?: number;
  error?: string;
  links: { title: string; url: string }[];
}
export const basis = [
  "requirements",
  "scope",
  "events",
  "changes",
  "open",
  "missing",
  "gaps",
] as const;
type Basis = (typeof basis)[number];
export interface Choice {
  action: "Pursue" | "Watch" | "Pass";
  why: string;
  owner: string;
  basis: Basis;
  signature: string;
  at: number;
  review: boolean;
}
export function keyFor(link: string) {
  const url = new URL(link);
  url.hash = "";
  return createHash("sha256").update(url.href).digest("hex");
}
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const pacific = (at: number) => clock.format(at);
export function nextCheck(now: number, freq: Frequency) {
  if (freq === "once") return;
  if (freq === "four hours") return now + 4 * 3600000;
  const day = pacific(now).slice(0, 10);
  // Midnight Pacific always falls at 07:00 or 08:00 UTC.
  const target = Date.parse(`${day}T00:00:00Z`) + 31 * 3600000;
  return pacific(target).endsWith("00:00") ? target : target + 3600000;
}
export function nextEvent(brief: Brief | undefined, date: string) {
  return brief?.events
    .filter(
      (e) =>
        /^\d{4}-\d{2}-\d{2}/.test(e.when) &&
        e.when.slice(0, 10) >= date.slice(0, 10) &&
        (e.when.length === 10 || e.when >= date) &&
        !/document issued/i.test(e.name),
    )
    .sort((a, b) => a.when.localeCompare(b.when) || Number(b.mandatory) - Number(a.mandatory))[0];
}
function signature(brief: Brief, key: Basis) {
  const facts = (brief[key] ?? [])
    .map((item) =>
      JSON.stringify(item, (field, value) => (field === "claimIds" ? undefined : value)),
    )
    .sort();
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}
export function decide(
  db: Ledger,
  id: string,
  action: Choice["action"],
  why: string,
  field: Basis,
  owner: string,
  brief: Brief,
  at: number,
) {
  if (!why.trim() || !owner.trim()) throw Error("Give the decision an owner and a reason.");
  const choice: Choice = {
    action,
    why,
    owner,
    basis: field,
    signature: signature(brief, field),
    at,
    review: false,
  };
  db.put("choice", id, choice);
  db.note({ about: id, who: owner, what: action, detail: choice, atMs: at });
}
export function reconcile(
  db: Ledger,
  id: string,
  before: Brief | undefined,
  after: Brief,
  at: number,
) {
  const choice = db.get<Choice>("choice", id);
  const fields = before ? basis.filter((k) => signature(before, k) !== signature(after, k)) : [];
  if (choice && !choice.review && signature(after, choice.basis) !== choice.signature) {
    choice.review = true;
    db.put("choice", id, choice);
    db.note({ about: id, who: "desk", what: "decision reopened", detail: choice, atMs: at });
  }
  return { changed: fields.length > 0, review: choice?.review ?? false, fields };
}

/** Persist each reminder separately so one event cannot hide another due the same day. */
export function dueReminders(db: Ledger, id: string, brief: Brief, at: number, lead: number) {
  const now = pacific(at);
  const through = new Date(Date.parse(now.slice(0, 10)) + lead * 86400000)
    .toISOString()
    .slice(0, 10);
  return brief.events.filter((event) => {
    if (!nextEvent({ ...brief, events: [event] }, now) || event.when.slice(0, 10) > through)
      return false;
    const key = JSON.stringify([id, event.when, event.name.trim().toLowerCase()]);
    if (db.get("reminder", key)) return false;
    db.put("reminder", key, true);
    return true;
  });
}
