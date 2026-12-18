import assert from "node:assert/strict";
import { test } from "node:test";
import { type Brief, partOf } from "../../apps/bid-desk/desk/brief.ts";
import { eventTime, zoneFrom } from "../../apps/bid-desk/desk/deadlines.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import {
  decide,
  dueReminders,
  keyFor,
  nextCheck,
  nextEvent,
  reconcile,
} from "../../apps/bid-desk/desk/portfolio.ts";
import { dateLabel } from "../../apps/bid-desk/ui/review.ts";

const first = {
  events: [
    { name: "Bid opening", when: "2027-01-20 10:00", mandatory: false, claimIds: ["a"] },
    { name: "Walk", when: "2027-01-03", mandatory: true, claimIds: ["b"] },
  ],
  requirements: [{ text: "C-10 only", binds: "prime", when: "with the bid", claimIds: ["c"] }],
  scope: [],
  changes: [],
  open: [],
  missing: [],
  gaps: [],
} as unknown as Brief;
test("the next event puts a mandatory walk before opening and ignores past dates", () => {
  assert.equal(nextEvent(first, "2027-01-01")?.name, "Walk");
  assert.equal(nextEvent(first, "2027-01-04")?.name, "Bid opening");
});
test("nightly checks follow Pacific time across daylight saving changes", () => {
  for (const [now, next] of [
    ["2027-01-01T09:00Z", "2027-01-02T08:00Z"],
    ["2027-07-01T09:00Z", "2027-07-02T07:00Z"],
  ])
    assert.equal(nextCheck(Date.parse(now), "nightly"), Date.parse(next));
});
test("different postings sharing a bid number stay separate", () => {
  assert.notEqual(
    keyFor("https://district.example/theater/26-002"),
    keyFor("https://district.example/cleaning/26-002"),
  );
  assert.equal(keyFor("https://district.example/id#page=2"), keyFor("https://district.example/id"));
});
test("a license change reopens a pass once while a date change leaves its basis intact", () => {
  const db = new Ledger(":memory:");
  try {
    decide(db, "job", "Pass", "Not licensed", "requirements", "Lee", first, 1);
    const later = { ...first, events: [] };
    assert.equal(reconcile(db, "job", first, later, 2).review, false);
    const amended = { ...later, requirements: [{ ...first.requirements[0], text: "B or C-10" }] };
    assert.equal(reconcile(db, "job", later, amended, 3).review, true);
    assert.equal(reconcile(db, "job", amended, amended, 4).changed, false);
    assert.equal(db.history("job").filter((e) => e.what === "decision reopened").length, 1);
  } finally {
    db.close();
  }
});
test("reminders cover simultaneous deadlines once and follow a changed submission time", () => {
  const db = new Ledger(":memory:");
  try {
    const one = first.events[0];
    const events = [one, { ...one, name: "Submission" }, { ...one, name: "Document issued" }];
    const at = Date.parse("2027-01-19T19:00Z");
    const check = () => dueReminders(db, "job", { ...first, events }, at, 1).map((e) => e.name);
    assert.deepEqual(check(), ["Bid opening", "Submission"]);
    assert.deepEqual(check(), []);
    events[1] = { ...events[1], when: "2027-01-20 13:00" };
    assert.deepEqual(check(), ["Submission"]);
    assert.deepEqual(check(), []);
  } finally {
    db.close();
  }
});
test("an uncertain location stays a cited question outside the confirmed school count", () => {
  const part = partOf(
    "sites",
    {
      sites: [{ name: "Franklin School", claims: [1] }],
      siteQuestions: [
        { question: "Is the nursery separate?", why: "The count excludes it.", claims: [2] },
        { question: "Unsupported", claims: [42] },
      ],
    },
    [
      { text: "Franklin School", claimIds: ["a"] },
      { text: "Nursery", claimIds: ["b"] },
    ],
  );
  assert.equal(part.sites?.length, 1);
  assert.deepEqual(part.open, [
    { question: "Is the nursery separate?", why: "The count excludes it.", claimIds: ["b"] },
  ]);
});

test("a stated local deadline keeps its time zone through display and reminders", () => {
  const source = "The proposal deadline is December 31, 2026, at 4:00 p.m. ET.";
  const events = partOf(
    "events",
    { events: [{ name: "Proposals due", when: "2026-12-31 16:00", mandatory: true, claims: [1] }] },
    [{ text: "Proposals due December 31 at 4.", quote: source, claimIds: ["deadline"] }],
  ).events;
  assert.ok(events);
  const due = events[0];
  assert.equal(due.zone, "ET");
  assert.equal(dateLabel(due.when, due.zone), "Dec 31, 2026, 4:00 PM ET");
  const b = { ...first, events };
  assert.equal(nextEvent(b, "2026-12-31 12:59"), due);
  assert.equal(nextEvent(b, "2026-12-31 13:01"), undefined);
  const db = new Ledger(":memory:");
  try {
    assert.deepEqual(dueReminders(db, "late", b, Date.parse("2026-12-31T21:01Z"), 1), []);
    assert.deepEqual(dueReminders(db, "on-time", b, Date.parse("2026-12-31T20:59Z"), 1), [due]);
  } finally {
    db.close();
  }
});

test("a time without a verified zone asks for a check, and a date alone stays a date", () => {
  const events = partOf(
    "events",
    {
      events: [
        { name: "Bid due", when: "2027-01-12 11:00", zone: "PT", claims: [1] },
        { name: "Meeting", when: "2027-01-12", claims: [2] },
        { name: "Another event", when: "2027-01-12 10:00", claims: [2] },
        { name: "Conflicting times", when: "2027-01-12 11:00", claims: [2, 3] },
      ],
    },
    [
      { text: "Bid due at 11am", quote: "Deliver by 11:00 a.m. local time.", claimIds: ["a"] },
      { text: "Meeting", quote: "Meet at 11 a.m. Central Time.", claimIds: ["b"] },
      { text: "Another event", quote: "Bids due 11:00 AM PST", claimIds: ["c"] },
    ],
  ).events;
  assert.deepEqual(
    events?.map((e) => e.zone),
    [undefined, undefined, undefined, undefined],
  );
  assert.match(dateLabel("2027-01-12 11:00"), /Verify time zone/);
  assert.equal(dateLabel("2027-01-12"), "Jan 12, 2027");
});

test("deadlines with different zones sort by instant and follow summer and winter time", () => {
  const zone = (when: string, quote: string) => zoneFrom(when, [quote]);
  assert.equal(zone("2027-01-12 11:00", "Meeting starts at 11 a.m. Central Time."), "CT");
  assert.equal(zone("2027-01-12 15:30", "Closes at 15:30 UTC."), "UTC");
  assert.equal(
    zone("2027-06-17 08:30", "The opening starts at 8:30 a.m. Pacific Daylight Time."),
    "PDT",
  );
  assert.equal(zone("2027-01-12 11:00", "The CT office receives bids by 11:00."), undefined);
  const event = first.events[0];
  for (const day of ["2027-01-12", "2027-07-12"]) {
    const east = { ...event, when: day + " 12:00", zone: "ET" };
    const pac = { ...event, when: day + " 10:00", zone: "PT" };
    const b = { ...first, events: [pac, east] };
    assert.equal(nextEvent(b, day + " 08:55"), east);
    assert.equal(nextEvent(b, day + " 09:05"), pac);
  }
  assert.equal(eventTime({ when: "2027-01-12 01:05", zone: "UTC" }), "2027-01-11 17:05");
  assert.equal(eventTime({ when: "2027-07-12 01:05", zone: "UTC" }), "2027-07-11 18:05");
});
