import assert from "node:assert/strict";
import { test } from "node:test";
import { roster } from "../../apps/sleep-on-it/host/roster.ts";
import { policy } from "../../apps/sleep-on-it/research/policy.ts";
import type { Receipt } from "../../apps/sleep-on-it/store/store.ts";
import { clerksHtml } from "../../apps/sleep-on-it/ui/clerks.ts";

const receipt: Receipt = {
  steps: 9,
  retries: 1,
  sleeps: 0,
  searches: 4,
  searchJobs: 3,
  withoutNewPages: 1,
  sources: 3,
  claims: 10,
  supported: 7,
  conflicts: 2,
  costUsd: 0,
  startedMs: 0,
  finishedMs: 1,
  matters: 5,
  settled: 4,
  cycles: [],
  allowanceUsed: null,
  caught: 1,
};

test("every clerk says what its job is, what it is given, what it hands back and how it is judged", () => {
  const cards = roster();
  assert.equal(cards.length, Object.keys(policy).length);
  for (const card of cards) {
    for (const said of [card.job, card.given, card.returns, card.checkedBy, card.measured]) {
      assert.ok(said.length > 10, `${card.name} leaves something unsaid`);
    }
    // With no run to speak of, a card says nothing of work done.
    assert.equal(card.jobs, null);
    assert.equal(card.outcome, "");
  }
  // In the order the work flows: asked first, proofread last.
  assert.equal(cards[0].name, "Briefer");
  assert.equal(cards.at(-1)?.name, "Proofreader");
});

test("for a run, each clerk shows how many jobs it did and what came of them", () => {
  const kinds = ["plan", "find", "find", "read", "read", "read", "check", "report", "write"];
  const cards = roster({ kinds: kinds as never, receipt });
  const by = (name: string) => cards.find((card) => card.name === name);
  assert.equal(by("Searcher")?.jobs, 2);
  assert.equal(by("Reader")?.jobs, 3);
  assert.equal(by("Reader")?.outcome, "3 pages read, 10 claims taken from them");
  assert.equal(by("Checker")?.outcome, "7 claims held up, 3 turned down");
  // The Writer writes each part and the report: both kinds of step are its jobs.
  assert.equal(by("Writer")?.jobs, 2);
  assert.equal(by("Proofreader")?.outcome, "1 statement caught saying more than its sources");
  assert.equal(by("Director")?.jobs, 0);
});

test("the clerks are drawn as cards, with the run's numbers only when there is a run", () => {
  const plain = clerksHtml(roster());
  assert.match(plain, /Reader/);
  assert.match(plain, /Given/);
  assert.doesNotMatch(plain, /In this run/);
  const run = clerksHtml(roster({ kinds: ["read"] as never, receipt }));
  assert.match(run, /In this run/);
  assert.match(run, /1 job/);
});
