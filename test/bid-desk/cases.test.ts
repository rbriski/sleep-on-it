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

import { analysisActivities, projected } from "../../apps/bid-desk/desk/analysis.ts";
import { batchSize, forSection } from "../../apps/bid-desk/desk/cases.ts";
import { exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import { beginDraft, contextFor, exportResponse } from "../../apps/bid-desk/desk/response.ts";

test("a large packet gets a cited stance per decision, including later batches, and unresolved prices stay open", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 50);
    const j = snapshot(db, true, false, false, false, 50).jobs[0];
    assert.ok(j.brief);
    const example = j.brief.open[0];
    const b = {
      ...j.brief,
      open: Array.from({ length: 30 }, (_, n) => ({
        ...example,
        question: `Who is responsible for line ${n + 1}?`,
      })),
    };
    const basis = contextFor(db, j.id, b, exampleBusiness, {});
    const base = beginDraft(j.title, "decisions", basis);
    db.put("response", j.id, base);
    db.createRun({
      id: base.run,
      question: "decision batches",
      deadlineMs: 50000,
      createdMs: 50,
      version: 1,
    });
    const sources = basis.evidence.flatMap((e, i) => (e.text.startsWith("Change") ? [i + 1] : []));
    let invalid = false;
    const tasks = analysisActivities(
      db,
      {
        async complete(request) {
          const ids = JSON.parse(
            request.prompt.split("Decision IDs: ")[1].split("\n")[0],
          ) as number[];
          return {
            text: JSON.stringify({
              items: ids.reverse().map((index) => ({
                index,
                title: `Line ${index}`,
                sections: invalid ? ["bogus"] : ["pricing", "scope"],
                level: index === 30 ? "blocking" : "important",
                options: [{ answer: "Buyer carries it", effect: "Exclude from price" }],
                stance: `Keep line ${index} separate`,
                opportunity: "Avoid double pricing",
                risk: "Missing work",
                unknown: "Who pays?",
                reverse: "Include if assigned",
                alternatives: ["Decline scope"],
                sources,
              })),
            }),
            costUsd: 0,
            searches: 0,
            pages: [],
          };
        },
      },
      () => 55,
    );
    const task = (i: number) =>
      tasks.analyze({ runId: base.run, jobId: j.id, phase: "assess", section: `batch-${i}` });
    invalid = true;
    await assert.rejects(task(0), /section/i);
    invalid = false;
    for (let i = Math.ceil(30 / batchSize) - 1; i >= 0; i--) await task(i);
    const d = projected(db, j.id, base);
    const open = pendingCases(d, {});
    assert.equal(open.length, 30);
    assert.equal(open[0].title, "Line 30");
    assert.equal(open[1].opinion?.stance, "Keep line 1 separate");
    assert.ok(open.every((c) => c.opinion?.risk && c.options.length));
    const answers = { [open[0].question]: "Buyer carries it" };
    assert.equal(forSection(d, answers, "pricing").length, 29);
    assert.equal(forSection(d, answers, "schedule").length, 0);
    assert.deepEqual(affected(d, answers), ["pricing", "scope"]);
    const after = beginDraft(j.title, "next", { ...basis, answers }, d);
    assert.equal(after.cases[0].title, "Line 1");
    assert.match(exportResponse(after), /Who is responsible for line 29/);
    assert.doesNotMatch(exportResponse(after), /Open.+Who is responsible for line 30/);
  } finally {
    db.close();
  }
});

test("the twelve-decision walkthrough has sources and every answer changes its linked pages", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 30);
    const read = () =>
      snapshot(db, true, false, false, false, 30).jobs.find((j) => j.id === "sample-2");
    const job = read();
    assert.ok(job?.draft);
    const all = pendingCases(job.draft, {});
    assert.equal(all.length, 12);
    const seen = new Set<string>();
    for (const c of [...all].reverse()) {
      assert.ok(
        c.opinion?.stance &&
          c.opinion.risk &&
          c.opinion.unknown &&
          c.opinion.reverse &&
          c.opinion.opportunity,
      );
      assert.ok(c.claimIds.every((k) => job.sources[k]?.quote));
      assert.ok(c.options.length >= 2);
      assert.equal(seen.has(c.question), false);
      seen.add(c.question);
      const before = read()?.draft;
      assert.ok(before);
      db.put("answer", answerKey(job.id, c.question), {
        claims: c.claimIds,
        answer: c.options[0].answer,
      });
      demoDraft(db, job.id, 55);
      const next = read();
      assert.ok(next?.draft);
      assert.equal(pendingCases(next.draft, next.answers).length, 12 - seen.size);
      const changed = next.draft.sections
        .filter((p, i) => p.text !== before.sections[i].text)
        .map((p) => p.id);
      assert.deepEqual(changed.sort(), [...c.sections].sort());
    }
  } finally {
    db.close();
  }
});

test("citations reused by sample decisions remain visible on the original sections", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 20);
    const state = snapshot(db, true, false, false, false, 20);
    const j = state.jobs[0];
    assert.ok(j.draft);
    for (const [id, pages] of [
      ["scope", [2, 5]],
      ["schedule", [3, 4]],
      ["pricing", [2, 5]],
    ] as const) {
      const p = j.draft.sections.find((p) => p.id === id);
      assert.ok(p);
      for (const page of pages)
        assert.ok(p.references.includes(`Cedar High · page ${page}`), `${id} missing page ${page}`);
    }
    const lighting = state.jobs[2].draft;
    assert.ok(lighting);
    const schedule = lighting.sections.find((p) => p.id === "schedule");
    assert.ok(schedule);
    assert.ok(schedule.references.includes("Bayview Arts Academy · page 7"));
    assert.ok(!schedule.references.includes("Bayview Arts Academy · page 16"));
  } finally {
    db.close();
  }
});

test("new advice preserves recognizable decision labels and unaffected choices on unchanged evidence", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 50);
    const j = snapshot(db, true, false, true, false, 50).jobs[0];
    assert.ok(j.draft);
    const c = j.draft.cases[0];
    const cases = ["Staffing", "Usage allowances", "Project schedule"].map((title, i) => ({
      ...c,
      primary: false,
      title,
      question: `Confirm ${title}?`,
      sections: i === 1 ? ["pricing"] : ["schedule"],
      options: [{ answer: `Choose ${title}`, effect: "In scope" }],
    }));
    const prior = { ...j.draft, cases };
    const d = beginDraft(
      j.title,
      "again",
      { ...prior.basis, answers: { [cases[0].question]: "New staff" } },
      prior,
    );
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Change", createdMs: 50, deadlineMs: 1000, version: 1 });
    const tasks = analysisActivities(
      db,
      {
        async complete() {
          const items = cases.map((q, i) => ({
            ...q.opinion,
            index: i + 1,
            level: "important",
            sections: q.sections,
            options: [],
            title: "Renamed",
            stance: "Updated advice",
            sources: [1],
          }));
          return { text: JSON.stringify({ items }), searches: 0, pages: [], costUsd: 0 };
        },
      },
      () => 111,
    );
    await tasks.analyze({ runId: d.run, jobId: j.id, phase: "assess", section: "batch-0" });
    const next = projected(db, j.id, d).cases;
    assert.deepEqual(
      next.map((q) => q.title),
      cases.map((q) => q.title),
    );
    assert.equal(next[1].opinion?.stance, "Updated advice");
    assert.deepEqual(next[1].options, cases[1].options);
    assert.deepEqual(next[2].options, []);
  } finally {
    db.close();
  }
});

test("the analyst's bidder choices replace hypothetical outcomes on the primary question", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 50);
    const j = snapshot(db, true, false, true, false, 50).jobs[0];
    assert.ok(j.draft);
    const question = {
      ...j.draft.cases[0],
      question: "Make March a condition of our offer?",
      primary: true,
      opinion: undefined,
      options: [{ answer: "DTID accepts March.", effect: "Start in March." }],
    };
    const base = beginDraft(j.title, "options", { ...j.draft.basis, questions: [question] });
    const options = [
      {
        answer: "Propose March pending buyer approval",
        effect: "Resolve the schedule before committing.",
      },
    ];
    db.put("response", j.id, base);
    db.createRun({ id: base.run, question: "March", createdMs: 50, deadlineMs: 1000, version: 1 });
    const tasks = analysisActivities(
      db,
      {
        async complete() {
          const item = {
            ...j.draft?.cases[0].opinion,
            index: 1,
            level: "blocking",
            sections: ["schedule"],
            title: "Service start",
            options: [
              ...options,
              { answer: "Reserve a lead starting [date]", effect: "Set the date." },
            ],
            sources: [1],
          };
          return { text: JSON.stringify({ items: [item] }), searches: 0, pages: [], costUsd: 0 };
        },
      },
      () => 100,
    );
    await tasks.analyze({ runId: base.run, jobId: j.id, phase: "assess", section: "batch-0" });
    assert.deepEqual(projected(db, j.id, base).cases[0].options, options);
  } finally {
    db.close();
  }
});
