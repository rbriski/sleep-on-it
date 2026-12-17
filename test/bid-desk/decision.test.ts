import assert from "node:assert/strict";
import { test } from "node:test";
import { branchFor, recommendationFor } from "../../apps/bid-desk/desk/decision.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";
import { detail } from "../../apps/bid-desk/ui/brief.ts";

function sample() {
  const db = new Ledger(":memory:");
  try {
    seed(db, 20);
    return snapshot(db, true, false, false, false, 20);
  } finally {
    db.close();
  }
}
test("a recommendation and its actual reason are visible before any disclosure", () => {
  const state = sample();
  const j = state.jobs[0];
  assert.ok(j.brief);
  for (const tab of ["overview", "decide"] as const) {
    const html = detail(j, state, "My work", tab, 0, false).split("<details")[0];
    assert.ok(html.includes(j.brief.recommendation.action));
    assert.ok(html.includes(j.brief.recommendation.reason));
  }
});
test("the workflow asks only the deciding question and follows a confirmed answer without making the final call", () => {
  const j = sample().jobs[0];
  assert.ok(j.brief);
  const b = j.brief;
  const first = recommendationFor(b, {});
  assert.ok(first.blocker);
  assert.equal(first.paths.length, 2);
  const next = recommendationFor(b, { [first.blocker.question]: first.paths[0].answer });
  assert.equal(next.action, first.paths[0].action);
  assert.equal(next.blocker, undefined);
  assert.equal(j.choice, undefined);
  const other = recommendationFor(b, { [first.blocker.question]: "Unknown, ask again" });
  assert.equal(other.action, b.recommendation.action);
  assert.equal(other.followed, undefined);
  const pass = {
    ...b,
    tree: undefined,
    recommendation: { ...b.recommendation, action: "recommend pass" },
  };
  assert.equal(recommendationFor(pass, {}).blocker, undefined);
});
test("branches must refer to a cited question and cannot grant authority or submit a bid", () => {
  const j = sample().jobs[0];
  assert.ok(j.brief);
  const b = j.brief;
  const paths = recommendationFor(b, {}).paths;
  assert.ok(branchFor({ question: 1, paths }, b));
  assert.equal(branchFor({ question: 2, paths }, b), undefined);
  assert.equal(branchFor({ question: 1, paths: [paths[0], paths[0]] }, b), undefined);
  assert.equal(
    branchFor({ question: 1, paths: [paths[0], { ...paths[1], action: "submit" }] }, b),
    undefined,
  );
  assert.equal(branchFor({ question: 1, paths }, { ...b, open: [] }), undefined);
  assert.equal(
    branchFor(
      { question: 1, paths },
      { ...b, recommendation: { ...b.recommendation, claimIds: [] } },
    ),
    undefined,
  );
});
