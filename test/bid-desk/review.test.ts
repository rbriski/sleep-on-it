import assert from "node:assert/strict";
import { test } from "node:test";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";
import { guidance, inbox, openQuestions, requestText } from "../../apps/bid-desk/ui/review.ts";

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
  assert.equal(guidance({ ...j, brief: { ...j.brief!, coverage: "partial" } }).action, "files");
  assert.equal(guidance({ ...j, pending: "run" }).action, "progress");
});
