import assert from "node:assert/strict";
import { test } from "node:test";
import { analysisActivities, assess, projected } from "../../apps/bid-desk/desk/analysis.ts";
import { partOf } from "../../apps/bid-desk/desk/brief.ts";
import { affected } from "../../apps/bid-desk/desk/cases.ts";
import { discoveryPrompt, rankLeads } from "../../apps/bid-desk/desk/discovery.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { business, exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import {
  beginDraft,
  contextFor,
  edit,
  exportResponse,
  responseFor,
  revise,
  sectionsFor,
} from "../../apps/bid-desk/desk/response.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { writer } from "../../apps/bid-desk/host/drafts.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";
import type { Stack } from "../../kit/stack/stack.ts";

test("profiles keep private context out of public search terms", () => {
  const p = business.parse({
    ...exampleBusiness,
    pricing: "CONFIDENTIAL",
    capacity: "Off in May",
    references: "Acme",
  });
  assert.ok(!business.safeParse({ ...p, offers: [] }).success);
  assert.ok(!business.safeParse({ ...p, sources: ["file:///etc/passwd"] }).success);
  const text = discoveryPrompt(p, "2026-12-18");
  assert.ok(text.includes(p.offers[0]));
  assert.doesNotMatch(text, /CONFIDENTIAL|Off in May|Acme/);
});
test("a weak title or an unknown location never silently eliminates a lead", () => {
  const found = rankLeads(exampleBusiness, [
    { title: "Campus modernization", url: "https://example.org/job" },
    { title: "Stage rigging installation", url: "https://example.org/job.pdf" },
    { title: "Stage rigging installation", url: "https://example.org/job.pdf#page=4" },
    { title: "Not a public lead", url: "javascript:void(0)" },
  ]);
  assert.equal(found.length, 2);
  assert.equal(found[0].title, "Stage rigging installation");
  assert.equal(found[1].match, "Review");
});
test("a decision requires a stance, tradeoffs and a condition that could reverse it", () => {
  const a = {
    stance: "Keep investigating",
    opportunity: "Fits a new market",
    risk: "Overtime could absorb the margin",
    unknown: "Crew availability",
    reverse: "Pass if workers cannot cover both sites",
    alternatives: ["Decline to avoid overtime"],
    sources: [1],
  };
  assert.ok(assess(a, 1));
  for (const key of ["stance", "risk", "opportunity", "reverse", "unknown"])
    assert.equal(assess({ ...a, [key]: " " }, 1), undefined);
  assert.equal(assess({ ...a, sources: [2] }, 1), undefined);
});
test("a manual correction survives regeneration and exporting an unfinished draft does not claim it is complete", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 10);
    const j = snapshot(db, true, false, false, false, 10).jobs[0];
    const draft = responseFor(db, j.id);
    assert.ok(draft);
    const scope = draft.sections.find((s) => s.id === "scope");
    assert.ok(scope?.text);
    const mine = edit(draft, "scope", "Customer provides final connections.", 20);
    const updated = revise(
      mine,
      { ...scope, text: "Price includes wiring.", status: "checked" },
      30,
    );
    const result = updated.sections.find((s) => s.id === "scope");
    assert.equal(result?.text, "Customer provides final connections.");
    assert.equal(result?.status, "review");
    assert.equal(result?.proposal?.text, "Price includes wiring.");
    assert.ok(result?.history.some((v) => v.text === scope.text));
    assert.match(exportResponse(updated), /Customer provides final connections/);
    assert.match(exportResponse(updated), /DRAFT/);
    assert.doesNotMatch(exportResponse(updated), /Price includes wiring/);
  } finally {
    db.close();
  }
});
test("the response uses the current document evidence and same-business decisions as precedent only", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 10);
    const [a, b] = snapshot(db, true, false, false, false, 10).jobs;
    assert.ok(a.brief);
    db.put("choice", b.id, { action: "Pass", why: "No capacity in April" });
    const ctx = contextFor(db, a.id, a.brief, exampleBusiness, a.answers);
    assert.ok(ctx.evidence.some((e) => e.claimIds.length));
    assert.ok(JSON.stringify(ctx.precedents).includes("No capacity in April"));
    assert.ok(!JSON.stringify(ctx.evidence).includes("No capacity in April"));
    assert.ok(sectionsFor(ctx).some((s) => s.id === "pricing"));
  } finally {
    db.close();
  }
});

test("prior answers and discussions cannot become evidence about a replaced packet or a different company", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 20);
    const [j, old] = snapshot(db, true, false, false, false, 20).jobs;
    assert.ok(j.brief && j.draft && old.draft);
    db.put("choice", old.id, { action: "Pass", why: "Prior company budget" });
    const context = contextFor(
      db,
      j.id,
      j.brief,
      { ...exampleBusiness, name: "Other business" },
      {},
    );
    assert.doesNotMatch(JSON.stringify(context.precedents), /Prior company budget/);
    const q = j.draft.cases.find((c) => c.internal);
    assert.ok(q);
    const previous = {
      ...j.draft,
      comments: [{ question: "What changed?", answer: "The base bid", sources: [1] }],
    };
    const next = {
      ...j.brief,
      changes: [{ ...j.brief.changes[0], text: "The contract scope changed" }],
    };
    const revised = contextFor(db, j.id, next, exampleBusiness, {
      [q.question]: "Confirmed for the last version",
    });
    assert.equal(revised.answers[q.question], undefined);
    const d = beginDraft(j.title, "new", revised, previous);
    assert.equal(
      d.cases.some((c) => c.internal),
      false,
    );
    assert.equal(d.comments[0]?.earlier, true);
    assert.deepEqual(d.comments[0]?.sources, []);
  } finally {
    db.close();
  }
});
test("service and product bids have a response plan without a construction site, schedule or assumptions about qualifications", () => {
  for (const offer of ["Records digitization", "Printer supplies"]) {
    const db = new Ledger(":memory:");
    try {
      seed(db, 20);
      const j = snapshot(db, true, false, false, false, 20).jobs[0];
      assert.ok(j.brief);
      const scope = { ...j.brief.scope[0], site: "", work: offer, by: "Supplier" };
      const b = {
        ...j.brief,
        scope: [scope],
        events: [],
        sites: [],
        requirements: [],
        changes: [],
        open: [],
        tree: undefined,
      };
      const basis = contextFor(
        db,
        j.id,
        b,
        business.parse({ name: "Paper Corp", offers: [offer] }),
        {},
      );
      const plan = sectionsFor(basis);
      assert.deepEqual(
        plan.map((p) => p.id),
        ["scope", "pricing", "submission"],
      );
      assert.ok(basis.evidence.some((e) => e.text.includes(offer)));
      assert.equal(basis.questions.length, 0);
    } finally {
      db.close();
    }
  }
});

test("an absent solicitation number is not presented as a project ID", () => {
  const record = partOf(
    "solicitation",
    {
      solicitation: {
        district: "Downtown district",
        title: "Public website",
        number: "Not stated; the solicitation is identified as Website RFP.",
        claims: [1],
      },
    },
    [{ text: "District invites proposals.", claimIds: ["a"] }],
  ).solicitation;
  assert.equal(record?.number, "");
  assert.equal(record?.title, "Public website");
});
test("decision references travel as links without raw numbers in the headline or tradeoffs", () => {
  const input = {
    stance: "Retain ownership [1, 2].",
    opportunity: "Deliver both phases [2].",
    risk: "Loss of rights [3]",
    unknown: "License scope",
    reverse: "The buyer accepts a license",
    alternatives: ["Build a separate component [1]"],
    sources: [1],
  };
  const r = assess(input, 3);
  assert.ok(r);
  assert.equal(r.stance, "Retain ownership.");
  assert.equal(r.risk, "Loss of rights");
  assert.deepEqual(r.alternatives, ["Build a separate component"]);
  assert.deepEqual(r.sources, [1, 2, 3]);
  assert.equal(assess({ ...input, stance: "Confirm [7]." }, 3), undefined);
});

test("the writer and verifier see the supporting passages without workflow charges, and a long gap list still reaches review", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const d = beginDraft(j.title, "checking", j.draft.basis);
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Handoff", deadlineMs: 1000, createdMs: 100, version: 1 });
    const missing = "Obtain the library board’s signed delivery acknowledgement. "
      .repeat(24)
      .trim();
    const prompts: string[] = [];
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          prompts.push(r.prompt);
          const result =
            r.purpose === "verify"
              ? { supported: true, complete: false, reason: "Confirm the missing form." }
              : {
                  label: "Delivery form",
                  text: "Delivery date  [pending] [1, 2]",
                  sources: [1],
                  missing,
                };
          return { text: JSON.stringify(result), searches: 0, pages: [], costUsd: 0.3 };
        },
      },
      () => 120,
    );
    for (const phase of ["inspect", "write", "verify"] as const)
      await tasks.analyze({ runId: d.run, jobId: j.id, phase, section: "submission" });
    assert.equal(prompts.length, 3);
    for (const prompt of prompts) assert.doesNotMatch(prompt, /costUsd/);
    assert.ok(
      prompts[0].includes(db.claim(d.basis.evidence[0].claimIds[0])?.quote ?? "missing quote"),
    );
    const section = projected(db, j.id, d).sections.find((p) => p.id === "submission");
    assert.equal(section?.status, "blocked");
    assert.equal(section?.text, "Delivery date  [pending]");
    assert.ok(section?.reason.includes(missing));
    assert.deepEqual(section?.sources, [1, 2]);
    assert.equal(db.step("checking:write:submission")?.costUsd, 0.3);
  } finally {
    db.close();
  }
});

test("the analyst can distinguish current draft wording from a replaced estimate on follow-up", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const d = beginDraft(j.title, "follow", j.draft.basis);
    const price = d.sections.find((p) => p.id === "pricing");
    assert.ok(price);
    price.text = "Provisional fixed fee $88,000 inclusive of hosting.";
    price.history.push({
      status: "review",
      reason: "",
      references: [],
      sources: [],
      text: "Superseded price 61099",
      at: 100,
    });
    d.comments = [{ question: "Is this figure firm?", answer: "", sources: [] }];
    d.audit = ["Check the hosting allowance."];
    db.put("response", j.id, d);
    db.createRun({
      id: d.run,
      question: "Follow-up",
      createdMs: 100,
      deadlineMs: 1000,
      version: 1,
    });
    let prompt = "";
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          prompt = r.prompt;
          return {
            text: JSON.stringify({ answer: "Verify hosting [1, 2].", sources: [1] }),
            searches: 0,
            pages: [],
            costUsd: 0,
          };
        },
      },
      () => 120,
    );
    await tasks.analyze({ runId: d.run, jobId: j.id, phase: "discuss" });
    assert.ok(prompt.includes(price.text));
    assert.ok(prompt.includes(d.audit[0]));
    assert.doesNotMatch(prompt, /Superseded price|61099/);
    const out = projected(db, j.id, d);
    assert.equal(out.comments[0].answer, "Verify hosting.");
    assert.deepEqual(out.comments[0].sources, [1, 2]);
    assert.deepEqual(out.sections, d.sections);
    assert.deepEqual(out.basis.answers, d.basis.answers);
  } finally {
    db.close();
  }
});

test("the analyst judges eligibility against the date of the current review", async () => {
  const db = new Ledger(":memory:");
  try {
    const at = Date.parse("2026-12-19T02:32:00Z");
    seed(db, at);
    const j = snapshot(db, true, false, true, false, at).jobs[0];
    assert.ok(j.draft);
    const d = beginDraft(j.title, "fresh", j.draft.basis);
    db.put("response", j.id, d);
    db.createRun({
      id: d.run,
      question: "Advice",
      createdMs: at,
      deadlineMs: at + 1000,
      version: 1,
    });
    let prompt = "";
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          prompt = r.prompt;
          return { text: JSON.stringify(j.draft?.opinion), searches: 0, pages: [], costUsd: 0 };
        },
      },
      () => at,
    );
    await tasks.analyze({ runId: d.run, jobId: j.id, phase: "assess" });
    assert.match(prompt, /Review time: 2026-12-18 18:32 PT/);
    assert.match(prompt, /extension/);
  } finally {
    db.close();
  }
});

test("a longer cited reply can finish without rerunning the whole analysis", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const d = {
      ...j.draft,
      run: "reply",
      comments: [{ question: "Why?", answer: "", sources: [] }],
    };
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Why?", createdMs: 100, deadlineMs: 1000, version: 1 });
    const detail = `${"Check the signed quote before relying on it. ".repeat(45)}Ask the vendor.`;
    const tasks = analysisActivities(
      db,
      {
        async complete() {
          return {
            text: JSON.stringify({ answer: detail, sources: [1] }),
            pages: [],
            searches: 0,
            costUsd: 0,
          };
        },
      },
      () => 120,
    );
    await tasks.analyze({ runId: d.run, jobId: j.id, phase: "discuss" });
    assert.equal(projected(db, j.id, d).comments[0].answer, detail);
  } finally {
    db.close();
  }
});

test("a failed analyst follow-up leaves a completed response usable, including across restarts", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const read = () => snapshot(db, true, false, true, false, 100).jobs[0];
    const j = read();
    const messages: string[] = [];
    const handle = {
      async result() {
        throw Error("Stopped");
      },
    };
    const stack = {
      engine: { client: { workflow: { start: async () => handle, getHandle: () => handle } } },
    } as unknown as Stack;
    const w = writer(
      db,
      stack,
      () => false,
      (_, msg) => messages.push(msg),
    );
    await w.start(j.id, "discuss", "Why?");
    const finished = read();
    assert.equal(finished.draftError, undefined);
    assert.equal(finished.writing, undefined);
    assert.deepEqual(finished.draft?.sections, j.draft?.sections);
    assert.equal(finished.draft?.comments.at(-1)?.question, "Why?");
    assert.match(messages[0], /follow-up/i);
    assert.ok(finished.draft);
    const current = db.get<Record<string, unknown>>("job", j.id);
    db.put("job", j.id, { ...current, writing: finished.draft.run });
    await w.start(j.id, "resume");
    assert.equal(read().draftError, undefined);
    await w.start(j.id, "discuss", "Why?");
    const retried = read().draft;
    assert.ok(retried);
    assert.equal(retried.comments.length, 1);
    assert.equal(retried.comments[0].question, "Why?");
    assert.notEqual(retried.comments[0].run, finished.draft.run);
    assert.deepEqual(retried.sections, j.draft?.sections);
    retried.comments.unshift(
      { question: "Why?", answer: "Because the buyer asked.", sources: [1] },
      { question: "Why?", answer: "", earlier: true, sources: [] },
    );
    db.put("response", j.id, retried);
    await w.start(j.id, "discuss", "Why?");
    assert.deepEqual(read().draft?.comments.slice(0, -1), retried.comments.slice(0, -1));
    await w.start(j.id);
    assert.match(read().draftError ?? "", /did not finish/);
  } finally {
    db.close();
  }
});

test("the estimator retains internal inputs but the buyer sees only the offered price and its conditions", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const basis = {
      ...j.draft.basis,
      business: {
        ...j.draft.basis.business,
        preferences: "Stay below $120,000.",
        pricing:
          "The supplier has indicated $1.17 per pound for material only. No delivered price approved.",
      },
      answers: {
        Freight:
          "The $0.19 freight allowance is an internal cost. Our provisional delivered offer is $1.64 per pound.",
        Alerts: "Use a fictional quote of $180/month until the vendor verifies it.",
      },
    };
    const d = beginDraft(j.title, "costs", basis);
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Pricing", createdMs: 100, deadlineMs: 1000, version: 1 });
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          const content =
            r.purpose === "verify"
              ? { complete: true, supported: true, reason: "Internal cost was $1.17." }
              : {
                  text: "Material  $1.17/lb\nDelivery  USD 0.19/lb\nCeiling  $120000\nOffered rate  $1.64/lb preliminary\nAlerts  $180/month\nBid security  $500",
                  sources: [1],
                  missing: "",
                };
          return { text: JSON.stringify(content), searches: 0, pages: [], costUsd: 0 };
        },
      },
      () => 120,
    );
    for (const phase of ["inspect", "write", "verify"] as const)
      await tasks.analyze({ runId: d.run, jobId: j.id, section: "pricing", phase });
    const out = projected(db, j.id, d);
    const pricing = out.sections.find((p) => p.id === "pricing");
    assert.ok(pricing?.findings?.text.includes("$1.17"));
    assert.doesNotMatch(pricing?.text ?? "", /1\.17|0\.19|120000|180\/month/);
    assert.match(pricing?.text ?? "", /\$1\.64\/lb preliminary/);
    assert.match(pricing?.text ?? "", /\$500/);
    assert.equal(pricing?.status, "blocked");
    assert.match(pricing?.reason ?? "", /customer|verify|withheld/i);
    const [copy, internal] = exportResponse(out).split("INTERNAL REVIEW");
    assert.doesNotMatch(copy, /1\.17|0\.19|120000|180\/month/);
    assert.match(copy, /\$1\.64/);
    assert.match(internal, /internal cost/i);
  } finally {
    db.close();
  }
});

test("withholding a monthly quote also keeps the derived subtotal out of the writer and export", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const basis = {
      ...j.draft.basis,
      business: { ...j.draft.basis.business, pricing: "Hosting estimate $640 per month." },
      answers: {
        Service:
          "Use a confirmed fictional quote of $640 for hosting and $180/month for alerts. Includes 10,000 messages with no overages without approval.",
        Build: "Offer $88,000 for the build.",
      },
    };
    const d = beginDraft(j.title, "subscription", basis);
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Pricing", createdMs: 100, deadlineMs: 1000, version: 1 });
    let writer = "";
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          if (r.purpose === "write") writer = r.prompt;
          const content =
            r.purpose === "verify"
              ? { complete: true, supported: true, reason: "Approved" }
              : {
                  text:
                    r.purpose === "write"
                      ? "Build  $88,000\nHosting  [pending]/month for 24 months ($15,360)\nAlerts  USD 180 per month for 24 months ($4,320)\nDeposit  $500"
                      : "Build  $88,000\nHosting  $640/month for 24 months ($15,360)\nAlerts  $180/month ($4,320).",
                  sources: [1],
                  missing: "",
                };
          return { text: JSON.stringify(content), searches: 0, pages: [], costUsd: 0 };
        },
      },
      () => 120,
    );
    for (const phase of ["inspect", "write", "verify"] as const)
      await tasks.analyze({ runId: d.run, jobId: j.id, section: "pricing", phase });
    const out = projected(db, j.id, d);
    const pricing = out.sections.find((p) => p.id === "pricing");
    assert.match(pricing?.findings?.text ?? "", /\$15,360/);
    assert.doesNotMatch(writer, /10,000 messages|no overages without approval/);
    assert.ok(out.basis.answers.Service.includes("10,000 messages"));
    assert.equal(pricing?.status, "blocked");
    for (const copy of [
      writer,
      pricing?.text ?? "",
      exportResponse(out).split("INTERNAL REVIEW")[0],
    ]) {
      assert.match(copy, /\$88,000/);
      assert.doesNotMatch(copy, /(?:USD |\$)(?:640|180|15,360|4,320)\b/);
    }
    assert.match(pricing?.text ?? "", /\$500/);
  } finally {
    db.close();
  }
});

test("submission instructions and pricing tables belong to their own specialist and writer", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const d = beginDraft(j.title, "roles", j.draft.basis);
    d.basis.evidence.push({
      text: "Requirement · Include a cover letter and work plan.",
      claimIds: d.basis.evidence[0].claimIds,
    });
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Roles", createdMs: 100, deadlineMs: 1000, version: 1 });
    let prompt = "";
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          prompt = r.prompt;
          return {
            text: JSON.stringify({ text: "A supported finding", missing: "", sources: [1] }),
            searches: 0,
            pages: [],
            costUsd: 0,
          };
        },
      },
      () => 120,
    );
    assert.equal(d.sections.length, 6);
    for (const part of d.sections)
      for (const phase of ["inspect", "write"] as const) {
        await tasks.analyze({ runId: d.run, jobId: j.id, section: part.id, phase });
        const task = prompt.split("Review time:")[0];
        assert.equal(
          /exact (?:destination|wording and contact details)/i.test(task),
          part.id === "submission",
          `${part.id} ${phase}`,
        );
        assert.equal(
          /customer-facing rates/i.test(task),
          part.id === "pricing" && phase === "write",
          `${part.id} ${phase}`,
        );
        if (part.id !== "submission") assert.match(task, /leave .*submission/i);
        if (phase === "write") {
          assert.equal(/draft a short cover letter/i.test(task), part.id === "qualifications");
          assert.equal(/propose a work plan/i.test(task), part.id === "scope");
        }
      }
  } finally {
    db.close();
  }
});
test("a condition in a clerk's warning can also go stale after an answer", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const d = beginDraft(j.title, "gaps", j.draft.basis);
    const question = "Can the work start earlier?";
    d.cases = [{ ...j.draft.cases[0], question, sections: ["schedule"] }];
    const scope = d.sections.find((p) => p.id === "scope");
    const firm = d.sections.find((p) => p.id === "qualifications");
    assert.ok(scope && firm);
    scope.findings = {
      text: "Staffing subject to client approval.",
      missing: "Obtain written confirmation of February coverage.",
      sources: [1],
    };
    firm.reason = "Check that the crew can start in February.";
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Gaps", createdMs: 100, deadlineMs: 2000, version: 1 });
    let prompt = "";
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          prompt = r.prompt;
          return {
            text: JSON.stringify({
              issues: [],
              links: [
                { decision: 1, section: "scope", quote: scope.findings?.missing },
                { decision: 1, section: "qualifications", quote: firm.reason },
              ],
            }),
            searches: 0,
            pages: [],
            costUsd: 0,
          };
        },
      },
      () => 120,
    );
    await tasks.analyze({ runId: d.run, jobId: j.id, phase: "audit" });
    const out = projected(db, j.id, d);
    assert.deepEqual(affected(out, { [question]: "Yes" }).sort(), [
      "qualifications",
      "schedule",
      "scope",
    ]);
    assert.ok(prompt.includes(scope.findings.missing) && prompt.includes(firm.reason));
  } finally {
    db.close();
  }
});

test("the final reviewer links a decision to conditions introduced in the actual wording", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const d = beginDraft(j.title, "links", j.draft.basis);
    const question = "Can services start in March?";
    d.cases = [{ ...j.draft.cases[0], question, sections: ["schedule", "submission"] }];
    const setText = (id: string, text: string) => {
      const p = d.sections.find((p) => p.id === id);
      assert.ok(p);
      p.text = text;
    };
    setText("pricing", "Price  $6,000 monthly, subject to acceptance of a March start.");
    setText("terms", "Exception  Services start in March pending approval.");
    setText("qualifications", "Four team members with production experience.");
    db.put("response", j.id, d);
    db.createRun({
      id: d.run,
      question: "Link decisions",
      createdMs: 100,
      deadlineMs: 2000,
      version: 1,
    });
    let prompt = "";
    const tasks = analysisActivities(
      db,
      {
        async complete(r) {
          prompt = r.prompt;
          const links = [
            { decision: 1, section: "terms", quote: "Services start in March pending approval." },
            { decision: 1, section: "pricing", quote: "subject to acceptance of a March start" },
            { decision: 1, section: "pricing", quote: "subject to acceptance of a March start" },
            {
              decision: 1,
              section: "qualifications",
              quote: "Services start in March pending approval.",
            },
            {
              decision: 7,
              section: "qualifications",
              quote: "Four team members with production experience.",
            },
            { decision: 1, section: "missing", quote: "Services start in March pending approval." },
          ];
          return {
            text: JSON.stringify({ issues: ["Check the proposed start date."], links }),
            searches: 0,
            pages: [],
            costUsd: 0,
          };
        },
      },
      () => 120,
    );
    await tasks.analyze({ runId: d.run, jobId: j.id, phase: "audit" });
    const out = projected(db, j.id, d);
    assert.deepEqual(affected(out, { [question]: "Only with approval" }).sort(), [
      "pricing",
      "schedule",
      "submission",
      "terms",
    ]);
    assert.equal(out.cases[0].sections.length, 4);
    assert.deepEqual(out.audit, ["Check the proposed start date."]);
    assert.ok(prompt.includes(question));
    assert.ok(prompt.includes('"id":"terms"'));
    assert.deepEqual(d.cases[0].sections, ["schedule", "submission"]);
  } finally {
    db.close();
  }
});

test("a confirmed selling price and an illustrative quote reach the clerks as different kinds of evidence", async () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 100);
    const j = snapshot(db, true, false, true, false, 100).jobs[0];
    assert.ok(j.draft);
    const confirmed =
      "We checked the provider's written quote. Authorize a separate customer price of $215/month including 8,000 emails.";
    const example = "Fictional quote of $640/month including four hours of maintenance.";
    const basis = { ...j.draft.basis, answers: { Alerts: confirmed, Hosting: example } };
    const d = beginDraft(j.title, "customer-pricing", basis);
    db.put("response", j.id, d);
    db.createRun({ id: d.run, question: "Rates", createdMs: 100, deadlineMs: 1000, version: 1 });
    const inputs: string[] = [];
    const tasks = analysisActivities(
      db,
      {
        async complete(request) {
          inputs.push(request.prompt);
          const content =
            request.purpose === "verify"
              ? { complete: false, supported: true, reason: "Await hosting price." }
              : {
                  text: "Alert service  $215/month including 8,000 emails.\nHosting  [pending]",
                  sources: [1],
                  missing: "Confirm hosting.",
                };
          return { text: JSON.stringify(content), searches: 0, pages: [], costUsd: 0 };
        },
      },
      () => 120,
    );
    for (const phase of ["inspect", "write", "verify"] as const)
      await tasks.analyze({ runId: d.run, jobId: j.id, section: "pricing", phase });
    assert.equal(inputs.length, 3);
    for (const input of inputs) {
      const current = input.split("\n").find((s) => s.startsWith("Confirmed bidder decisions: "));
      assert.ok(current);
      assert.deepEqual(JSON.parse(current.slice(current.indexOf("{"))), { Alerts: confirmed });
    }
    for (const input of inputs.slice(0, 2)) {
      assert.doesNotMatch(input, /four hours of maintenance/);
      assert.match(input, /illustrative.+Hosting/i);
    }
    assert.ok(inputs[2].includes(example));
    assert.match(
      exportResponse(projected(db, j.id, d)).split("INTERNAL REVIEW")[0],
      /\$215\/month including 8,000 emails/,
    );
  } finally {
    db.close();
  }
});
