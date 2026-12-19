import assert from "node:assert/strict";
import { test } from "node:test";
import { projected } from "../../apps/bid-desk/desk/analysis.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import type { Job } from "../../apps/bid-desk/desk/portfolio.ts";
import { exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import { beginDraft, exportResponse } from "../../apps/bid-desk/desk/response.ts";
import { demoDraft, seed } from "../../apps/bid-desk/host/demo.ts";
import { command } from "../../apps/bid-desk/host/protocol.ts";
import { answerKey, snapshot } from "../../apps/bid-desk/host/view.ts";
import { draftPages, related, section } from "../../apps/bid-desk/ui/response.ts";
import { stages } from "../../apps/bid-desk/ui/stages.ts";
import { workflow } from "../../apps/bid-desk/ui/workflow.ts";
import { discover, top } from "../../apps/bid-desk/ui/workspace.ts";

const now = Date.parse("2026-12-18T18:00:00Z");
function example() {
  const db = new Ledger(":memory:");
  try {
    seed(db, now);
    return snapshot(db, true, false, false, false, now);
  } finally {
    db.close();
  }
}
test("a profile never requires or keeps a backup owner", () => {
  const profile = {
    type: "profile",
    owner: "Lee",
    trades: "Rigging",
    role: "Subcontractor",
    password: "fixture only",
    lead: 1,
    budget: 10,
    credentials: "",
  };
  assert.equal(command.safeParse(profile).success, true);
  assert.equal("backup" in command.parse({ ...profile, backup: "Pat" }), false);
  assert.equal(command.safeParse({ ...profile, owner: " " }).success, false);
});
test("a saved brief keeps its checked evidence counts across upgrades until a new check", () => {
  for (const revision of [0, 1]) {
    const db = new Ledger(":memory:");
    try {
      db.setProfile({ ...db.profile(), revision });
      seed(db, now);
      const state = () => snapshot(db, false, false, true, false, now).jobs[0];
      const { id, run, brief, totals } = state();
      assert.ok(run && brief && totals.supported > 0);
      // Released 1.1 briefs have no profile-specific reading suffix.
      const version = `r${db.reading() % 10000}.s2.b8`;
      const made = revision ? `${version}.${db.reading()}` : version;
      db.saveBrief(run, id, JSON.stringify({ ...brief, made }), now);
      db.setProfile({ ...db.profile(), revision: 2 });
      assert.deepEqual(state().totals, totals);
      assert.equal(db.standing(id).length, 0);
      db.put("job", id, { ...db.get<Job>("job", id), id, run, pending: "next" });
      assert.equal(state().totals.claims, 0);
    } finally {
      db.close();
    }
  }
});
test("first launch explains the example and offers a sample or real work without file setup", () => {
  const db = new Ledger(":memory:");
  try {
    const s = snapshot(db, false, false, false, false, now);
    assert.deepEqual(s.settings.business, exampleBusiness);
    assert.equal(s.jobs.length, 0);
    assert.equal(s.search, undefined);
    const welcome = workflow(s, undefined);
    assert.match(welcome, /example profile/i);
    assert.match(welcome, /Northline Stage Works/);
    assert.match(welcome, /California/);
    assert.match(welcome, /rigging/i);
    assert.match(welcome, /one (installation )?crew/i);
    assert.match(welcome, /\$100,000/);
    assert.match(welcome, /Try a sample bid/);
    assert.match(welcome, /Connect ChatGPT/);
    assert.match(discover(s), /Connect ChatGPT/);
    const starting = { ...s, starting: true };
    for (const page of [workflow(starting, undefined), discover(starting)]) {
      assert.match(page, /Try a sample bid/);
      assert.doesNotMatch(page, /data-action="(connect|discover|packet|setup)"/);
    }
    const connected = { ...s, connected: true };
    const find = discover(connected);
    assert.match(find, /Northline Stage Works/);
    assert.match(find, /Search for bids/);
    assert.match(find, /Add a bid/);
    assert.match(workflow(connected, undefined), /Find bids/);
    assert.doesNotMatch(
      [welcome, discover(s), workflow(connected, undefined), find].join(""),
      /JSON|data-action="setup"|load .*profile/i,
    );
    assert.match(top(s, "workflow"), /Settings/);

    const saved = {
      ...s.settings,
      id: "company",
      business: { ...exampleBusiness, name: "Harbor & Sound" },
    };
    db.put("settings", "profile", saved);
    const custom = snapshot(db, false, false, true, false, now);
    const home = workflow(custom, undefined);
    assert.match(home, /Harbor &amp; Sound/);
    assert.doesNotMatch(home + discover(custom), /Northline Stage Works|Example profile/);
  } finally {
    db.close();
  }
});
test("before sign-in the clerk sequence can be inspected without simulating completed work", () => {
  const s = { ...example(), demo: false, jobs: [] };
  const page = workflow(s, undefined, "screen");
  for (const name of ["Collector", "Sorter", "Reader", "Checker", "Comparer", "Briefer"])
    assert.ok(page.includes(name), name);
  assert.match(page, /trade/i);
  assert.match(page, /deadlines/i);
  assert.match(page, /Try a sample bid/);
  assert.ok(stages(s).every((step) => step.status === "preview"));
});
test("show simultaneous clerks and their actual work, without exposing raw model replies", () => {
  const db = new Ledger(":memory:");
  try {
    db.createRun({
      id: "r",
      question: "Test",
      deadlineMs: now + 60000,
      createdMs: now,
      version: 1,
    });
    for (const kind of ["collect", "screen", "read", "check"] as const) {
      db.beginStep({ id: kind, kind, label: `${kind} <page>`, runId: "r" }, now);
      if (kind === "collect") db.finishStep(kind, "private response", now);
    }
    const progress = db.progress("r");
    assert.equal(progress.activity.collect?.done, 1);
    assert.equal(progress.activity.read?.running, 1);
    assert.ok(!JSON.stringify(progress).includes("private response"));
    const s = example();
    const j = { ...s.jobs[0], ...progress, pending: "r", brief: undefined };
    const list = stages(s, j);
    assert.deepEqual(
      list.filter((x) => x.status === "running").map((x) => x.id),
      ["screen", "read", "check"],
    );
    assert.ok(list.find((x) => x.id === "collect" && x.status === "done"));
    const html = workflow(s, j);
    assert.ok(html.includes("read &lt;page&gt;"));
    assert.doesNotMatch(html, /data-action="choice"|<page>/);
    db.failStep("check", now);
    const stopped = stages(s, { ...j, ...db.progress("r"), pending: undefined, error: "Failed" });
    assert.ok(stopped.find((x) => x.id === "check" && x.status === "failed"));
    assert.ok(!stopped.some((x) => x.status === "running"));
  } finally {
    db.close();
  }
});
test("reused results, skipped comparisons and missing documents have distinct explanations", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief);
  const activity = { collect: { done: 1, running: 0, failed: 0, label: "" } };
  const real = { ...j, activity, brief: { ...j.brief, made: "current" } };
  assert.equal(stages({ ...s, demo: false }, real).find((x) => x.id === "brief")?.status, "reused");
  assert.equal(stages(s, j).find((x) => x.id === "compare")?.status, "skipped");
  const partial = {
    ...j,
    brief: {
      ...j.brief,
      coverage: "partial" as const,
      gaps: [{ file: "X", url: "", problem: "Missing drawing" }],
    },
  };
  const html = workflow(s, partial);
  assert.match(html, /Missing drawing/);
  assert.match(html, /data-id="files"/);
});
test("the pricing escalation leads back to the estimator and preserves the recommendation", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief?.tree);
  const first = workflow(s, j);
  assert.ok(first.indexOf("Sorter") < first.indexOf(j.brief.recommendation.action));
  assert.match(first, /Scope/);
  assert.match(first, /Risk/);
  assert.match(first, /data-action="branch"/);
  assert.ok(first.split("<details")[0].includes(j.brief.recommendation.reason));
  const next = workflow(s, {
    ...j,
    answers: { [j.brief.open[0].question]: j.brief.tree.paths[0].answer },
  });
  assert.match(next, /Prepare an estimate/);
  assert.match(next, /Response draft/);
  assert.match(next, /Pursue bid/);
  assert.doesNotMatch(next, /data-action="reply"/);
});

test("the hybrid keeps clerk findings, handoffs and six detailed response pages as the decision count changes", () => {
  const state = example(),
    job = state.jobs[0];
  assert.ok(job.draft);
  const d = job.draft;
  for (const size of [1, 2, 3, 12, 30]) {
    const cases = Array.from({ length: size }, (_, i) =>
      i < 3
        ? d.cases[i]
        : {
            ...d.cases[0],
            question: `Question <${i}>`,
            title: `Lot ${i + 1}`,
            level: "important" as const,
          },
    );
    const j = { ...job, draft: { ...d, cases } };
    const html = workflow(state, j, "scope", cases.at(-1)?.question);
    assert.equal(html.match(/data-action="section"/g)?.length, 6);
    assert.ok((html.match(/data-action="clerk"/g)?.length ?? 0) >= 10);
    assert.ok(html.includes("Response writer"));
    assert.match(html, /Passes to/);
    assert.match(html, /\$64,000/);
    assert.match(html, /School projects/);
    assert.match(html, /Site walk/);
    assert.match(html, /Opportunity/);
    assert.match(html, /Risk/);
    assert.match(html, /Change course/);
    assert.doesNotMatch(html, /Question <\d+>|backup owner|passphrase|assign review/i);
    assert.equal(html.includes('id="decision-search"'), size > 3);
    assert.equal(html.includes('data-action="case"'), size > 1);
    if (size > 3) assert.match(html, new RegExp(`Lot ${size}`));
  }
});
test("the decision panel never marks overlapping pricing commitments as complete after the first answer", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.draft);
  const q = j.draft.cases[0];
  const html = workflow(s, { ...j, answers: { [q.question]: q.options[0].answer } });
  assert.match(html, /2 open decisions/);
  assert.match(html, /1 answered/);
  assert.match(html, /Crew availability/);
  assert.match(html, /1 open/);
  assert.match(html, /data-action="answers"/);
});

test("long legacy questions remain legible without expanding evidence", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief);
  const question =
    "Who will confirm the exact limits for emergency power and the responsibility for the testing of line 42?";
  const brief = { ...j.brief, open: [...j.brief.open, { ...j.brief.open[0], question }] };
  const html = workflow(s, { ...j, brief, draft: undefined }, "", question);
  assert.ok(html.split('<div class="callout')[1].split("<details")[0].includes(question));
});

test("the sample replay shows handoffs in order without sending a completed clerk back to waiting", () => {
  const s = example();
  const j = s.jobs.find((j) => j.id === "sample-2");
  assert.ok(j);
  const finished = new Set<string>();
  for (let frame = 0; frame < 6; frame++) {
    const html = workflow(s, j, "", "", frame);
    assert.match(html, /Fictional replay/);
    assert.match(html, /Pause/);
    assert.doesNotMatch(html, /stage rigging/i);
    const statuses = [...html.matchAll(/class="node (\w+) [^>]+><button [^>]+data-id="([^"]+)"/g)];
    assert.ok(statuses.length >= 10);
    for (const [, status, id] of statuses) {
      if (finished.has(id)) assert.ok(!["waiting", "running"].includes(status), id);
      if (!["waiting", "running"].includes(status)) finished.add(id);
    }
    if (frame === 0) assert.match(html, /Matching clerk/);
    if (frame === 3) assert.ok(statuses.filter(([, s]) => s === "running").length > 1);
  }
});

test("a clerk hands findings and their own sources to the writer before the copy arrives", () => {
  const db = new Ledger(":memory:");
  try {
    const s = example(),
      j = s.jobs[0];
    assert.ok(j.draft);
    const base = beginDraft("Bid", "r", j.draft.basis, j.draft);
    const key = "r:inspect:pricing";
    db.createRun({ id: "r", question: "Bid", createdMs: now, deadlineMs: now + 10000, version: 1 });
    db.beginStep({ id: key, kind: "estimating", runId: "r", label: "Pricing" }, now);
    db.finishStep(
      key,
      {
        text: "Private allowance <A>",
        missing: "Verify the labor rate.",
        sources: [1],
        debug: "raw transcript",
      },
      now,
    );
    const draft = projected(db, j.id, base);
    const p = draft.sections.find((p) => p.id === "pricing");
    assert.ok(p);
    const job = { ...j, writing: "r", draft, activity: db.progress("r").activity };
    const rail = workflow(s, job, "estimating").split("</aside>")[0];
    const detail = section(s, job, p);
    for (const view of [rail, detail]) {
      assert.match(view, /Private allowance &lt;A&gt;/);
      assert.match(view, /Verify the labor rate/);
      assert.doesNotMatch(view, /raw transcript|<A>/);
    }
    assert.match(rail, /data-action="section" data-id="pricing"/);
    assert.match(detail, /page 1/);
    assert.doesNotMatch(exportResponse(draft), /Private allowance|Verify the labor rate/);
    const next = beginDraft("Bid", "next", draft.basis, draft);
    assert.doesNotMatch(workflow(s, { ...j, draft: next }, "estimating"), /Private allowance/);
  } finally {
    db.close();
  }
});

test("answering a late decision preserves the detail in both cards, including the checklist", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, now);
    const s = snapshot(db, true, false, false, false, now);
    const j = s.jobs.find((j) => j.id === "sample-2");
    const c = j?.draft?.cases.find((c) => c.title === "Test records");
    assert.ok(j && c);
    db.put("answer", answerKey(j.id, c.question), {
      answer: c.options[0].answer,
      claims: c.claimIds,
    });
    demoDraft(db, j.id, now + 100);
    const next = snapshot(db, true, false, false, false, now).jobs.find((x) => x.id === j.id);
    assert.ok(next);
    const pages = draftPages(s, next);
    const card = (id: string) => pages.split(`data-id="${id}" aria-label`)[1].split("</button>")[0];
    for (const id of ["scope", "submission"]) assert.match(card(id), /district test record/);
    assert.match(card("scope"), /lighting controls/);
    assert.match(card("submission"), /Addendum 1/);
    assert.match(card("submission"), /Signature/);
  } finally {
    db.close();
  }
});

test("the cards and compliance clerk agree while a changed answer waits to reach the writer", () => {
  const state = example(),
    j = state.jobs[0];
  assert.ok(j.draft);
  const [wire, crew, walk] = j.draft.cases;
  const answers = Object.fromEntries(
    [wire, crew, walk].map((c) => [c.question, c.options[0].answer]),
  );
  const draft = {
    ...j.draft,
    basis: { ...j.draft.basis, answers },
    sections: j.draft.sections.map((p) => ({ ...p, status: "checked" as const })),
  };
  const job = { ...j, draft, answers: { ...answers, [crew.question]: crew.options[1].answer } };
  const paused = workflow(state, job, "verify");
  assert.match(paused, /4 of 6 sections verified/);
  assert.match(paused, /4 of 6 checked/);
  assert.match(paused, /Open Pricing · Recheck/);
  assert.match(paused, /Open Schedule · Recheck/);
  assert.match(paused, /Open Qualifications · Verified/);
  assert.doesNotMatch(paused, /data-action="exportDraft"/);
  const queued = workflow(state, { ...job, writing: "r", refreshDraft: true });
  assert.match(queued, /4 of 6 sections verified/);
  assert.match(queued, /Open Pricing · Updating/);
  assert.doesNotMatch(queued, /Open Pricing · Verified/);
  const stopped = workflow(state, { ...job, error: "Could not open the new packet." });
  assert.doesNotMatch(stopped, /sections verified|data-action="branch"/);
});

test("after a scope decision the final recommendation responds to a missed walk and conflicting dates", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, now);
    const read = () => snapshot(db, true, false, false, false, now);
    const job = read().jobs[0];
    assert.ok(job.draft);
    const [wire, crew, walk] = job.draft.cases;
    function confirm(c: typeof wire, option: number) {
      db.put("answer", answerKey(job.id, c.question), {
        claims: c.claimIds,
        answer: c.options[option].answer,
      });
      demoDraft(db, job.id, now);
    }
    confirm(wire, 0);
    confirm(crew, 1);
    confirm(walk, 1);
    const advice = () =>
      workflow(read(), read().jobs[0]).split('<div class="callout')[1].split("<details")[0];
    assert.match(advice(), /eligible prime/i);
    assert.doesNotMatch(advice(), /Prepare an estimate/);
    confirm(walk, 0);
    assert.match(advice(), /crew|reschedule/i);
    assert.doesNotMatch(advice(), /Prepare an estimate/);
    confirm(crew, 0);
    assert.match(advice(), /Prepare an estimate/);
  } finally {
    db.close();
  }
});

test("live qualification, schedule and cost previews use the writer's rows without losing amounts or inventing dates", () => {
  const s = { ...example(), demo: false };
  const j = s.jobs[0];
  assert.ok(j.draft);
  const words: Record<string, string> = {
    qualifications: "School contracts  3\nSafety review  Requested",
    schedule: "Service starts  July 8\nHandover  Pending",
    pricing: "Mobilization  3 × $500  $1,500\nRental  [pending]",
  };
  const html = draftPages(s, {
    ...j,
    draft: {
      ...j.draft,
      sections: j.draft.sections.map((p) => ({ ...p, text: words[p.id] ?? p.text })),
    },
  });
  assert.match(html, /School contracts<\/span><b>3/);
  assert.match(html, /Service starts<\/span><b>July 8/);
  assert.match(html, /3 × \$500/);
  assert.match(html, /\$1,500/);
  assert.doesNotMatch(html, /AV installations|timeline t0/);
});

test("the replay identifies which specific obligation each active specialist is checking", () => {
  const state = example();
  const html = workflow(state, state.jobs[0], "", "", 3);
  const note = (id: string) => html.split(`data-id="${id}" aria-expanded`)[1].split("</button>")[0];
  assert.match(note("estimating"), /quote|wiring/i);
  assert.match(note("terms"), /Addendum 1/);
  assert.match(note("qualifications"), /site walk/i);
});

test("a single escalation shows distinct findings for the three highlighted specialists", () => {
  const state = example(),
    j = state.jobs[0];
  const html = workflow(state, j);
  const note = (id: string) => html.split(`data-id="${id}" aria-expanded`)[1].split("</button>")[0];
  assert.match(note("scope"), /connections/i);
  assert.match(note("terms"), /Addendum 1/);
  assert.match(note("estimating"), /\$8,000/);
  const draft = j.draft;
  assert.ok(draft);
  const real = {
    ...j,
    brief: j.brief && { ...j.brief, made: "current" },
    draft: {
      ...draft,
      sections: draft.sections.map((p) =>
        p.id === "pricing"
          ? {
              ...p,
              findings: {
                label: "Freight <pending>",
                text: "Check freight",
                missing: "",
                sources: [1],
              },
            }
          : p,
      ),
    },
  };
  const detail = workflow({ ...state, demo: false }, real);
  const estimator = detail.split('data-id="estimating" aria-expanded')[1].split("</button>")[0];
  assert.match(estimator, /Freight &lt;pending&gt;/);
  assert.doesNotMatch(estimator, /\$8,000/);
});

test("the selected decision stays first in the relevant clerk handoff even late in a long bid", () => {
  const state = example();
  const j = state.jobs.find((j) => j.id === "sample-2");
  const issue = j?.draft?.cases.at(-1);
  assert.ok(j && issue);
  for (const clerk of ["scope", "qualifications", "assess"]) {
    const rail: string = workflow(state, j, clerk, issue.question).split("</aside>")[0];
    const links = [...rail.matchAll(/data-action="focusCase" data-id="([^"]+)"/g)];
    assert.equal(links[0]?.[1], issue.question);
    assert.ok(links.length <= 3);
    assert.equal(links.filter(([, q]) => q === issue.question).length, 1);
  }
});

test("a section with many decisions lists each stance and identifies the section for a screen reader", () => {
  const s = example(),
    j = s.jobs.find((j) => j.id === "sample-2");
  assert.ok(j?.draft);
  const rows = related(j, "pricing");
  const decisions = j.draft.cases.filter((c) => c.sections.includes("pricing"));
  assert.equal(decisions.length, 8);
  assert.equal(rows.match(/data-action="case"/g)?.length, 8);
  for (const c of decisions) assert.ok(c.opinion && rows.includes(c.opinion.stance), c.title);
  assert.equal(rows.match(/>Blocking</g)?.length, 3);
  assert.match(draftPages(s, j), /aria-label="8 open decisions affecting Pricing"/);
});

test("a pause between section batches never marks partial writing or checking complete", () => {
  const s = { ...example(), demo: false },
    j = s.jobs[0];
  assert.ok(j.draft);
  j.writing = "draft";
  j.profileVersion = s.settings.revision;
  j.draft.cases = [];
  j.draft.sections = j.draft.sections.map((p, i) => ({
    ...p,
    text: "Previous copy",
    status: i === 0 ? "checked" : i === 1 ? "checking" : i === 2 ? "writing" : "waiting",
  }));
  j.activity = {
    write: { done: 2, running: 0, failed: 0, label: "" },
    verify: { done: 1, running: 0, failed: 0, label: "" },
  };
  const total = j.draft.sections.length;
  assert.ok(total > 2);
  for (const [id, label] of [
    ["write", `2 of ${total} written`],
    ["verify", `1 of ${total} checked`],
  ]) {
    const step = stages(s, j).find((p) => p.id === id);
    assert.equal(step?.status, "waiting");
    assert.equal(step?.note, label);
  }
  j.writing = undefined;
  assert.equal(stages(s, j).find((p) => p.id === "write")?.status, "attention");
});

test("a missing attachment is introduced as a gap, even for a document name alone", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief);
  j.brief.coverage = "partial";
  j.brief.gaps = [];
  j.brief.missing = [{ document: "Drawings and details", where: "Attachment B", claimIds: [] }];
  assert.match(workflow(s, j), /Could not verify.+Drawings and details/);
});
