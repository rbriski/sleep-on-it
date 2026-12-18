import assert from "node:assert/strict";
import { test } from "node:test";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";
import { detail } from "../../apps/bid-desk/ui/brief.ts";
import { bidChoices, decisionPanel, decisionReason } from "../../apps/bid-desk/ui/decision.ts";
import {
  bidDeadline,
  deadlinePassed,
  guidance,
  inbox,
  openQuestions,
  requestText,
} from "../../apps/bid-desk/ui/review.ts";

function sample() {
  const db = new Ledger(":memory:");
  const now = Date.parse("2026-12-17T16:00:00Z");
  try {
    seed(db, now);
    return snapshot(db, true, false, false, false, now).jobs;
  } finally {
    db.close();
  }
}
test("review queue gives the next actionable bid and clears completed decisions", () => {
  const [a, b, c] = sample();
  const choice = {
    action: "Pass" as const,
    owner: "Me",
    why: "Unavailable",
    basis: "scope" as const,
    at: 1,
    signature: "",
    review: false,
  };
  assert.deepEqual(inbox([a, { ...b, pending: "123" }, { ...c, stopped: true }]), [a]);
  assert.deepEqual(
    inbox([{ ...a, choice }, { ...b, choice, changed: false }, c]).map((j) => j.id),
    [a.id, c.id],
  );
  assert.deepEqual(
    inbox([
      { ...a, choice, changed: false },
      { ...b, choice: { ...choice, review: true } },
    ]).map((j) => j.id),
    [b.id],
  );
});
test("demo explains the price risk, names the work and drafts a question without inventing an answer", () => {
  const [j] = sample();
  const q = openQuestions(j)[0];
  assert.match(q.question, /electrical/i);
  assert.match(q.why, /price|cost/i);
  assert.match(requestText(j, q), /Cedar High/);
  assert.match(requestText(j, q), /Addendum 1/);
  assert.match(requestText(j, q), /\?/);
  const saved = { ...j, answers: { [q.question]: "Electrical sub confirmed" } };
  assert.equal(openQuestions(saved).length, 0);
  assert.equal(guidance(saved).action, "decide");
});
test("a failed or incomplete check remains visible ahead of a recommendation", () => {
  const [j] = sample();
  assert.equal(guidance({ ...j, error: "Timed out" }).action, "files");
  assert.ok(j.brief);
  assert.equal(guidance({ ...j, brief: { ...j.brief, coverage: "partial" } }).action, "files");
  assert.equal(guidance({ ...j, pending: "run" }).action, "progress");
});
test("review separates questions by topic and keeps all the evidence reachable", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, Date.now());
    const state = snapshot(db, true, false, false, false, Date.now());
    const j = state.jobs[0];
    assert.ok(j.brief);
    const first = j.brief.open[0];
    j.brief.open.push(
      { ...first, question: "When is the deadline for requests?" },
      { ...first, question: "Which license is required?" },
    );
    const html = detail(j, state, "My work", "questions", 0, false);
    for (const label of [
      "Pricing and scope",
      "Dates and deadlines",
      "Qualifications",
      "Copy question",
      "See the sample wording",
    ])
      assert.ok(html.includes(label), label);
    for (const q of j.brief.open) assert.ok(html.includes(q.question));
    const review = detail(j, state, "My work", "overview", 0, false);
    assert.ok(review.includes("Addendum 1"));
    assert.ok(!review.includes("Illustrative packet"));
  } finally {
    db.close();
  }
});
test("a public reading or a deadline to submit questions cannot become the bid deadline", () => {
  const j = sample()[0];
  assert.ok(j.brief);
  const event = j.brief.events[0];
  const events = [
    "Deadline to submit bidder questions",
    "Bid opening and public reading",
    "Bid submission deadline; opening time changed",
  ].map((name) => ({ ...event, name }));
  assert.equal(bidDeadline(events), events[2]);
  assert.equal(bidDeadline(events.slice(0, 2)), undefined);
});

test("copied questions group page numbers and omit internal claim labels", () => {
  const [j] = sample();
  assert.ok(j.brief);
  j.brief.solicitation.number = "B-123 (claims 2, 60)";
  const q = j.brief.open[0];
  const source = j.sources[q.claimIds[0]];
  j.sources.extra = { ...source, page: 3 };
  const text = requestText(j, { ...q, claimIds: [...q.claimIds, "extra", "extra"] });
  assert.match(text, /B-123/);
  assert.doesNotMatch(text, /claims 2/);
  assert.match(text, /pages 3, 5/);
});

test("the workflow distinguishes expired response deadlines from other dates on the same bid", () => {
  const db = new Ledger(":memory:");
  try {
    const at = Date.parse("2026-12-18T20:00:00Z");
    seed(db, at);
    const state = { ...snapshot(db, true, false, true, false, at), demo: false };
    const j = state.jobs[0];
    assert.ok(j.draft?.opinion && j.brief);
    const due = {
      ...j.brief.events[1],
      name: "Responses due",
      when: "2026-12-18 14:00",
      zone: "ET",
    };
    const other = { ...due, name: "Responses to bidder questions due" };
    assert.equal(bidDeadline([other, due]), due);
    assert.equal(
      bidDeadline([{ ...due, name: "Sealed bids accepted until 2 p.m." }])?.when,
      due.when,
    );
    assert.equal(bidDeadline([{ ...due, name: "Bid receipt and opening" }])?.when, due.when);
    assert.equal(
      bidDeadline([{ ...due, name: "Deadline to respond to clarification requests" }]),
      undefined,
    );
    assert.equal(deadlinePassed([due], state.now), true);
    assert.equal(deadlinePassed([due], "2026-12-18 10:59"), false);
    assert.equal(deadlinePassed([{ ...due, when: "2026-12-18" }], state.now), false);
    assert.equal(deadlinePassed([{ ...due, when: "2026-12-17" }], state.now), true);
    const also = { ...due, when: "2026-12-21 14:00" };
    assert.equal(deadlinePassed([due, also], state.now), false);
    assert.equal(deadlinePassed([other], state.now), false);
    for (const when of ["", "12/18", "2026-02-31", "10 days after issue", "2024-12-05 42:10"]) {
      assert.equal(deadlinePassed([{ ...due, when }], state.now), false);
    }
    j.brief.events = [due];
    j.draft.cases = [];
    j.draft.opinion.recommend = "Pursue";
    j.draft.opinion.stance = "Start preparing a bid today.";
    const html = decisionPanel(j, state);
    assert.match(html, /deadline has passed/i);
    assert.match(html, /extension/i);
    assert.doesNotMatch(html, /Start preparing a bid today/);
    assert.match(bidChoices(j, state.now), /data-id="Watch".*data-id="Pursue"/);
    assert.equal(decisionReason(j, "Pursue", state.now), "");
    assert.match(decisionReason(j, "Watch", state.now), /extension/i);
    j.brief.events = [also];
    assert.match(decisionPanel(j, state), /Start preparing a bid today/);
  } finally {
    db.close();
  }
});

test("two labels for the same submission time are consistent, different times stay unresolved", () => {
  const event = sample()[0].brief?.events[1];
  assert.ok(event);
  const first = { ...event, name: "Applications due" },
    second = { ...first, name: "RFP responses due" };
  assert.equal(bidDeadline([first]), first);
  assert.equal(bidDeadline([first, second])?.when, first.when);
  assert.equal(bidDeadline([first, { ...second, zone: "ET" }]), undefined);
  assert.equal(bidDeadline([first, { ...second, when: "2027-01-08" }]), undefined);
  assert.equal(
    bidDeadline([{ ...first, name: "Applications for prequalification due" }]),
    undefined,
  );
});
