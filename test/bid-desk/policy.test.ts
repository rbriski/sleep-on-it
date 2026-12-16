// The spec's manager replay (steps A to F and the four independent checks), as code.
// The jobs and people here are made up, as the spec's are.
import assert from "node:assert/strict";
import { test } from "node:test";
import { policyOn } from "../../apps/bid-desk/desk/desk.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import type { Actor, Policy, Situation } from "../../apps/bid-desk/desk/policy.ts";

const estimator: Actor = { id: "estimator-1", role: "estimator" };
const manager: Actor = { id: "manager-1", role: "manager" };
const review = { kind: "assign", to: "electrical estimating" };
const reason = "avoid missing power costs";
const costSplit = "Which subcontractor carries the power cost?";

/** An amendment moved power from the owner's side to the contractor, naming no trade. */
const moved = (more: Partial<Situation> = {}): Situation => ({
  company: "demo",
  role: "AV subcontractor",
  trade: "audiovisual systems",
  type: "power responsibility changed",
  facts: { power: "contractor", "trade named": "no", state: "California", sector: "K-12" },
  missing: [],
  open: [costSplit],
  ...more,
});
const ownerKeeps = moved({
  facts: { power: "owner", "trade named": "no", state: "California", sector: "K-12" },
});

function desk() {
  let clock = 1_000;
  const ledger = new Ledger(":memory:");
  const policy = policyOn({ ledger, now: () => ++clock });
  const decide = (jobId: string, more: Partial<Parameters<Policy["decide"]>[0]> = {}) =>
    policy.decide({ jobId, by: estimator, situation: moved(), action: review, reason, ...more });
  return { ledger, policy, decide };
}

/** The state after step B: two jobs decided the same way, one proposal pending. */
function afterB() {
  const it = desk();
  const a = it.decide("A").decision;
  const b = it.decide("B");
  assert.ok(b.proposal);
  return { ...it, a, b: b.decision, proposal: b.proposal };
}

test("the replay, in order: one question disappears on the third job and the cost risk stays", () => {
  const { policy, decide, ledger } = desk();

  // A: the estimator chooses electrical review on one job.
  const first = decide("A", { words: "Send to electrical so we don't miss the power." });
  assert.equal(policy.tasks().length, 1);
  assert.equal(first.proposal, undefined);
  assert.equal(first.decision.words, "Send to electrical so we don't miss the power.");

  // A again: the same file replayed, a campus added, the same decision saved once more.
  decide("A", { replay: true });
  const again = decide("A", {
    situation: moved({ open: [costSplit, "Is the new campus included?"] }),
  });
  assert.equal(again.proposal, undefined);
  assert.equal(policy.proposals().length, 0);
  assert.equal(policy.tasks().length, 1);

  // B: the same call for the same reason on an independent job.
  const second = decide("B");
  assert.equal(policy.tasks("B").length, 1);
  assert.equal(policy.proposals().length, 1);
  const proposal = second.proposal;
  assert.ok(proposal);
  assert.deepEqual(proposal.decisionIds, ["A:d3", "B:d1"]);
  // A duplicate download of either packet leaves the count at two.
  decide("B");
  assert.equal(policy.proposals().length, 1);
  assert.equal(policy.proposals()[0].decisionIds.length, 2);

  // C arrives while approval is pending: a person is asked, and nothing is in force.
  assert.equal(policy.arrive("C", moved()).kind, "ask estimator");
  assert.equal(policy.version(), 0);
  assert.equal(policy.tasks("C").length, 0);

  // The manager replays the proposal on A, B and a control that keeps owner power.
  const tasksBefore = policy.tasks().length;
  const decisionsBefore = policy.decisions().length;
  const preview = policy.preview(proposal.id, [
    { jobId: "A", situation: moved() },
    { jobId: "B", situation: moved() },
    { jobId: "control", situation: ownerKeeps },
  ]);
  assert.deepEqual(
    preview.map((one) => [one.jobId, one.matches, one.changes]),
    [
      ["A", true, false],
      ["B", true, false],
      ["control", false, false],
    ],
  );
  // The replay made no live work.
  assert.equal(policy.tasks().length, tasksBefore);
  assert.equal(policy.decisions().length, decisionsBefore);

  // An estimator cannot publish it; the manager can.
  assert.throws(() => policy.approve(proposal.id, estimator, "seems right"), /Only the manager/);
  const rule = policy.approve(
    proposal.id,
    manager,
    "Power moved to the contractor needs a second look.",
  );
  assert.deepEqual(
    [rule.id, rule.version, rule.author, rule.approver, rule.status],
    ["rule-1", 1, "estimator-1", "manager-1", "active"],
  );
  assert.equal(policy.version(), 1);

  // C after approval: routed once, citing the rule and who approved it; the cost question stays.
  const routed = policy.arrive("C", moved());
  assert.equal(routed.kind, "routed");
  assert.ok(routed.kind === "routed");
  assert.deepEqual(routed.rule, { id: "rule-1", version: 1, approver: "manager-1" });
  assert.deepEqual(routed.open, [costSplit]);
  policy.arrive("C", moved());
  assert.equal(policy.tasks("C").length, 1);
  assert.equal(policy.decisions("C").filter((one) => one.kind === "automatic").length, 1);

  // D: an amendment confirms the owner keeps power. The rule does nothing.
  assert.equal(policy.arrive("D", ownerKeeps).kind, "ask estimator");
  assert.equal(policy.tasks("D").length, 0);

  // E: the amendment the call depends on is missing. Evidence is asked for; nothing is done.
  assert.deepEqual(policy.arrive("E", moved({ missing: ["the amendment"] })), {
    kind: "ask for evidence",
    missing: ["the amendment"],
  });
  assert.equal(policy.tasks("E").length, 0);

  // C: a later amendment changes the responsibility. The route is marked, its history kept.
  const [marked] = policy.factsChanged("C", ownerKeeps);
  assert.equal(marked.status, "review");
  assert.deepEqual(marked.rule, { id: "rule-1", version: 1, approver: "manager-1" });
  assert.equal(policy.decisions("C").length, 1);

  // The manager rolls the rule back; a fresh matching job F goes to the estimator again.
  policy.arrive("G", moved());
  const { affected } = policy.rollBack("rule-1", manager, "Too broad.");
  assert.deepEqual(
    affected.map((task) => [task.jobId, task.flag]),
    [["G", "Its rule was withdrawn."]],
  );
  assert.equal(policy.arrive("F", moved()).kind, "ask estimator");
  assert.equal(policy.tasks("F").length, 0);
  // Earlier actions keep the exact rule version that produced them.
  const automatic = policy.decisions("G").find((one) => one.kind === "automatic");
  assert.deepEqual(automatic?.rule, { id: "rule-1", version: 1, approver: "manager-1" });
  assert.equal(policy.rules()[0].status, "withdrawn");
  assert.equal(policy.decisions("A").length, 3);
  // The estimator's fresh call on F does not revive the withdrawn rule's proposal by itself.
  assert.equal(decide("F").proposal, undefined);
  assert.ok(ledger.history().some((event) => event.what === "withdrew rule"));
});

test("a correction that invalidates one decision withdraws the pending proposal and keeps both records", () => {
  const { policy, a, proposal } = afterB();
  policy.correct(a.id, manager, "The amendment was for another project.");
  const [now] = policy.proposals();
  assert.equal(now.id, proposal.id);
  assert.equal(now.status, "withdrawn");
  assert.equal(now.why, "Only one valid example remains.");
  assert.equal(policy.decisions().length, 2);
  assert.equal(policy.decisions("A")[0].invalidated?.why, "The amendment was for another project.");
  // A factual correction becomes a test, never a vote.
  assert.equal(policy.tests().length, 1);
});

test("an opposite decision on an identical case blocks approval until the manager explains it", () => {
  const { policy, decide, proposal } = afterB();
  decide("past", { action: { kind: "tag", to: "no review needed" }, reason: "power is minor" });
  const [now] = policy.proposals();
  assert.deepEqual(now.contrary, ["past:d1"]);
  assert.deepEqual(now.decisionIds, ["A:d1", "B:d1"]);
  assert.throws(() => policy.approve(proposal.id, manager, "ok"), /Explain the difference/);
  assert.equal(policy.rules().length, 0);
  assert.equal(policy.arrive("next", moved()).kind, "ask estimator");
  policy.explain(proposal.id, manager, "The past job had a single outlet; these are whole rooms.");
  assert.equal(policy.approve(proposal.id, manager, "ok").status, "active");
});

test("a rejected proposal is not raised again without materially new evidence", () => {
  const { policy, decide, proposal } = afterB();
  policy.reject(proposal.id, manager, "Estimators should keep deciding this.");
  assert.equal(policy.arrive("similar", moved()).kind, "ask estimator");
  assert.equal(decide("similar").proposal, undefined);
  assert.equal(policy.proposals().length, 1);
  assert.equal(policy.proposals()[0].status, "rejected");
  policy.newEvidence(proposal.id, manager, "Two change orders for missed power.");
  assert.equal(policy.proposals()[0].status, "pending");
});

test("overriding an automatic referral pauses the rule, returns it to the manager and is kept as a test", () => {
  const { policy, proposal } = afterB();
  policy.approve(proposal.id, manager, "ok");
  const routed = policy.arrive("C", moved());
  assert.ok(routed.kind === "routed");
  policy.override(routed.task.id, estimator, "No power work on this one at all.");
  assert.equal(policy.rules()[0].status, "paused");
  assert.equal(policy.proposals()[0].status, "pending");
  assert.equal(policy.arrive("next", moved()).kind, "ask estimator");
  assert.deepEqual(
    policy.tests().map((one) => [one.jobId, one.expect]),
    [["C", "no automatic action"]],
  );
});

test("no number of matching decisions makes a rule out of a call only a person may make", () => {
  const { policy, decide } = desk();
  for (const action of [
    "bid decision",
    "waive requirement",
    "certify eligibility",
    "change deadline",
    "spend",
  ]) {
    for (const job of ["one", "two", "three"]) {
      decide(`${action}-${job}`, { action: { kind: action, to: "pass" }, reason: "same" });
    }
  }
  assert.equal(policy.proposals().length, 0);
  assert.equal(policy.rules().length, 0);
  // And two matching decisions alone never put a rule in force.
  decide("A");
  decide("B");
  assert.equal(policy.proposals().length, 1);
  assert.equal(policy.rules().length, 0);
  assert.equal(policy.arrive("C", moved()).kind, "ask estimator");
});
