import assert from "node:assert/strict";
import { test } from "node:test";
import { affected, pendingCases } from "../../apps/bid-desk/desk/cases.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { demoDraft, seed } from "../../apps/bid-desk/host/demo.ts";
import { answerKey, snapshot } from "../../apps/bid-desk/host/view.ts";

test("three independent decisions can be answered out of order and change only the relevant response sections", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 50);
    const read = () => snapshot(db, true, false, false, false, 50).jobs[0];
    const j = read(),
      d = j.draft;
    assert.ok(d);
    const open = pendingCases(d, {});
    assert.equal(open.length, 3);
    for (const c of open) {
      assert.ok(
        c.opinion?.risk && c.opinion?.reverse && c.opinion?.stance && c.opinion?.opportunity,
      );
      assert.ok(c.sections.length && c.options.length);
    }
    for (const [index, left] of [
      [2, 2],
      [0, 1],
      [1, 0],
    ]) {
      const c = open[index],
        before = read();
      assert.ok(before.draft);
      const answer = c.options[0].answer;
      const changed = affected(before.draft, { ...before.answers, [c.question]: answer });
      assert.deepEqual(changed, c.sections);
      db.put("answer", answerKey(j.id, c.question), { answer, claims: c.claimIds });
      demoDraft(db, j.id, 75);
      const after = read();
      assert.equal(pendingCases(after.draft, after.answers).length, left);
      assert.equal(after.choice, undefined);
      for (const part of before.draft.sections) {
        const updated = after.draft?.sections.find((p) => p.id === part.id);
        if (!changed.includes(part.id)) assert.equal(updated?.text, part.text);
      }
    }
  } finally {
    db.close();
  }
});
