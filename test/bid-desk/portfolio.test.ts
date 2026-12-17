import assert from "node:assert/strict";
import { test } from "node:test";
import { type Brief, partOf } from "../../apps/bid-desk/desk/brief.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import {
  decide,
  dueReminders,
  keyFor,
  nextCheck,
  nextEvent,
  reconcile,
} from "../../apps/bid-desk/desk/portfolio.ts";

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
