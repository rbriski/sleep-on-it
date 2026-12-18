import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, type WorkflowBundle } from "@temporalio/worker";
import type { Brief } from "../../apps/bid-desk/desk/brief.ts";
import { checkSolicitation, policyOn, startWorkers } from "../../apps/bid-desk/desk/desk.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import type { DocumentRef } from "../../apps/bid-desk/desk/types.ts";
import { type Fetched, keepFile } from "../../kit/files/files.ts";
import { type DeskScript, fakeDesk } from "../fixtures/fake-desk.ts";
import { pdf } from "../fixtures/pdf.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
let env: TestWorkflowEnvironment;
let workflowBundle: WorkflowBundle;
let desks = 0;

before(async () => {
  env = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: "existing-path", path: here("../../vendor/temporal") } },
  });
  workflowBundle = await bundleWorkflowCode({
    workflowsPath: here("../../apps/bid-desk/desk/workflows.ts"),
    logger: { ...console, info() {}, debug() {}, trace() {}, log() {} } as never,
  });
});

after(() => env?.teardown());

/** Enough words that the page counts as having text. */
const body = (first: string) => [
  first,
  ...Array.from({ length: 8 }, (_, n) => `General conditions line ${n + 1} of the page.`),
];
const firstLine = (page: string) => page.split("\n")[0];

/** A desk with a fake model, and the web as a table of addresses the test can change. */
async function desk(script: DeskScript = {}) {
  const n = ++desks;
  const taskQueue = `desk-${n}`;
  const folder = mkdtempSync(join(tmpdir(), "desk-files-"));
  const web = new Map<string, Uint8Array | number>();
  const ledger = new Ledger(":memory:");
  const model = fakeDesk(script);
  const fetch = async (url: string): Promise<Fetched> => {
    const found = web.get(url);
    if (found === undefined || typeof found === "number") {
      return { ok: false, url, status: found ?? 404, reason: `HTTP ${found ?? 404}` };
    }
    return { ok: true, url, contentType: "application/pdf", ...keepFile(found, folder) };
  };
  const deps = { ledger, model: model.client, fetch };
  const workers = await startWorkers({
    connection: env.nativeConnection,
    taskQueue,
    deps,
    workflows: { workflowBundle },
  });
  const running = workers.run();
  let checks = 0;
  return {
    web,
    ledger,
    model,
    /** One check of the solicitation with the documents given; returns its brief. */
    async check(documents: DocumentRef[], solicitationId = "S-1"): Promise<Brief> {
      const runId = `desk-${n}-check-${++checks}`;
      const check = { runId, solicitationId, documents };
      const brief = await checkSolicitation(deps, env.client, taskQueue, check);
      assert.equal(ledger.run(runId)?.status, "done");
      return brief;
    },
    async close() {
      workers.shutdown();
      await running;
    },
  };
}

const spec: DocumentRef = {
  key: "spec",
  title: "Specification",
  url: "https://district.example/spec.pdf",
};
const addendum: DocumentRef = {
  key: "add1",
  title: "Addendum 1",
  url: "https://district.example/add1.pdf",
};

test("a packet becomes a brief that rests only on passages really in its documents", async () => {
  const it = await desk({
    claims: (page) => [
      { text: "The stage rigging is in the base bid.", quote: firstLine(page), site: "Granada" },
      { text: "Invented.", quote: "children travel free on every single sailing" },
      { text: "Doubtful.", quote: "General conditions line 1 of the page." },
    ],
    supported: (claim) => claim !== "Doubtful.",
    brief: () => ({
      scope: [
        {
          site: "Granada",
          work: "Stage rigging",
          basis: "base bid",
          by: "contractor",
          claims: [1],
        },
        { site: "Nowhere", work: "Made up", basis: "", by: "", claims: [99] },
        { site: "Nowhere", work: "Uncited", basis: "", by: "", claims: [] },
      ],
      recommendation: {
        action: "review for estimate",
        reason: "Rigging in the base bid.",
        claims: [1],
      },
    }),
  });
  try {
    it.web.set(
      spec.url,
      pdf(
        body("Stage rigging and pipe grid are part of the base bid at Granada."),
        body("Nothing of ours here."),
      ),
    );
    const brief = await it.check([spec]);
    // Two pages sorted, one read, three claims found, one dropped by code, one by the checker.
    // (Each page is sorted once per round of the checklist, and there are two rounds.)
    assert.equal(it.model.count("screen"), 4);
    assert.equal(it.model.count("read"), 1);
    assert.equal(it.model.count("support"), 2);
    assert.deepEqual(
      it.ledger.standing("S-1").map((claim) => [claim.text, claim.site]),
      [["The stage rigging is in the base bid.", "Granada"]],
    );
    // Only the item with a real claim behind it is kept.
    assert.deepEqual(
      brief.scope.map((item) => item.work),
      ["Stage rigging"],
    );
    const [claimId] = brief.scope[0].claimIds;
    assert.match(it.ledger.claim(claimId)?.quote ?? "", /^Stage rigging and pipe grid/);
    assert.equal(brief.recommendation.action, "review for estimate");
    assert.equal(brief.coverage, "all identified files checked");
    assert.deepEqual(brief.gaps, []);
  } finally {
    await it.close();
  }
});

test("a document seen again unchanged is not read again, and the last brief stands", async () => {
  const it = await desk();
  try {
    it.web.set(spec.url, pdf(body("Stage rigging is in the base bid.")));
    const first = await it.check([spec]);
    const calls = it.model.calls.length;
    const second = await it.check([spec]);
    assert.equal(it.model.calls.length, calls);
    assert.deepEqual(second, first);
    assert.equal(it.ledger.files("S-1").length, 1);
  } finally {
    await it.close();
  }
});

test("a new addendum is read on its own, compared with what came before, and the change kept", async () => {
  const it = await desk({
    topics: () => ["responsibility"],
    claims: (page) => [{ text: firstLine(page), quote: firstLine(page) }],
    changes: (shown) => {
      assert.match(
        shown,
        /Specification:\n {2}1\. Power is by the electrical contractor of the owner\./,
      );
      assert.match(shown, /Addendum 1:\n {2}2\. Power is by the contractor at all sites\./);
      return [
        {
          older: 1,
          newer: 2,
          kind: "changed",
          note: "Power moved from the owner to the contractor.",
        },
      ];
    },
    brief: (prompt) => ({
      changes: /Changed \(claims 1 and 2\)/.test(prompt)
        ? [{ text: "Power is now the contractor's.", claims: [1, 2] }]
        : [],
    }),
  });
  try {
    it.web.set(spec.url, pdf(body("Power is by the electrical contractor of the owner.")));
    it.web.set(addendum.url, pdf(body("Power is by the contractor at all sites.")));
    const before = await it.check([spec]);
    assert.deepEqual(before.changes, []);
    assert.equal(it.model.count("compare"), 0);
    const reads = it.model.count("read");

    const after = await it.check([spec, addendum]);
    // Only the addendum's page was read this time.
    assert.equal(it.model.count("read"), reads + 1);
    assert.equal(it.model.count("compare"), 1);
    const [change] = it.ledger.changes("S-1");
    assert.equal(change.kind, "changed");
    assert.match(it.ledger.claim(change.older)?.text ?? "", /contractor of the owner/);
    assert.match(it.ledger.claim(change.newer)?.text ?? "", /contractor at all sites/);
    assert.deepEqual(
      after.changes.map((item) => [item.text, item.claimIds.length]),
      [["Power is now the contractor's.", 2]],
    );
  } finally {
    await it.close();
  }
});

test("a file replaced at the same address is a new version, and the old one's claims stand down", async () => {
  const it = await desk({
    claims: (page) => [{ text: firstLine(page), quote: firstLine(page) }],
  });
  try {
    it.web.set(spec.url, pdf(body("Stage rigging bids are due at ten.")));
    await it.check([spec]);
    it.web.set(spec.url, pdf(body("Stage rigging bids are due at one.")));
    await it.check([spec]);
    assert.equal(it.ledger.files("S-1").length, 2);
    assert.deepEqual(
      it.ledger.standing("S-1").map((claim) => claim.text),
      ["Stage rigging bids are due at one."],
    );
  } finally {
    await it.close();
  }
});

test("what could not be read is an open gap in the brief, never a sign that nothing is there", async () => {
  const it = await desk();
  const none = await desk();
  try {
    it.web.set(spec.url, pdf(body("Stage rigging is in the base bid."), ["A drawing."]));
    it.web.set(addendum.url, 403);
    const brief = await it.check([spec, addendum]);
    assert.equal(brief.coverage, "partial");
    assert.deepEqual(
      brief.gaps.map((gap) => [gap.file, gap.problem]),
      [
        ["Specification", "1 of 2 pages have no text to read (scans or drawings): 2."],
        ["Addendum 1", "Could not be fetched (HTTP 403)."],
      ],
    );
    // The page without text was never handed to a model.
    assert.equal(it.model.count("screen"), 2);
    assert.match(it.model.calls.at(-1)?.prompt ?? "", /Addendum 1: Could not be fetched/);

    none.web.set(spec.url, 403);
    const empty = await none.check([spec]);
    assert.equal(empty.coverage, "source unavailable");
    assert.equal(empty.recommendation.action, "resolve a question");
  } finally {
    await it.close();
    await none.close();
  }
});

test("a brief with fields left null is taken as saying nothing there", async () => {
  const it = await desk({
    // Give each section a claim of its own so the test exercises null handling.
    topics: () => ["dates", "scope", "requirements"],
    brief: () => ({
      events: [{ name: "Bid due", when: null, mandatory: null, claims: [1] }],
      scope: [{ site: null, work: "Stage rigging", basis: null, by: null, claims: [1] }],
      requirements: [{ text: "A licence.", binds: null, when: null, claims: null }],
    }),
  });
  try {
    it.web.set(spec.url, pdf(body("Stage rigging is in the base bid.")));
    const brief = await it.check([spec]);
    assert.deepEqual(
      brief.events.map((event) => [event.name, event.when, event.mandatory]),
      [["Bid due", "", false]],
    );
    assert.equal(brief.scope[0].site, "");
    // No claim behind it, so it is dropped as any unsourced item is.
    assert.deepEqual(brief.requirements, []);
  } finally {
    await it.close();
  }
});

test("the third job: two estimator calls, one approval, and the next packet routes itself", async () => {
  const it = await desk({
    topics: () => ["responsibility"],
    claims: (page) => [{ text: firstLine(page), quote: firstLine(page) }],
    changes: () => [
      { older: 1, newer: 2, kind: "changed", note: "Power moved to the contractor." },
    ],
  });
  try {
    it.web.set(spec.url, pdf(body("Power is by the electrical contractor of the owner.")));
    it.web.set(addendum.url, pdf(body("Power is by the contractor at all sites.")));
    const policy = policyOn({ ledger: it.ledger });
    const estimator = { id: "estimator-1", role: "estimator" } as const;
    const review = { kind: "assign", to: "electrical estimating" };
    const packet = [spec, addendum];

    // Jobs one and two: no rule yet, so each brief says the estimator is asked.
    for (const job of ["job-1", "job-2"]) {
      const brief = await it.check(packet, job);
      assert.deepEqual(
        brief.routing.map((one) => [one.work, one.from, one.to, one.routing.kind]),
        [["power", "owner", "contractor", "ask estimator"]],
      );
      const situation =
        it.ledger.all<Parameters<typeof policy.decide>[0]["situation"]>("situation");
      policy.decide({
        jobId: job,
        by: estimator,
        situation: situation[0],
        action: review,
        reason: "avoid missing power costs",
      });
    }
    const [proposal] = policy.proposals();
    assert.equal(proposal.status, "pending");
    assert.equal(proposal.decisionIds.length, 2);

    // Still pending: the third job asks a person.
    const pending = await it.check(packet, "job-3");
    assert.equal(pending.routing[0].routing.kind, "ask estimator");
    assert.equal(policy.tasks("job-3").length, 0);

    // Approved: the same job, checked again with nothing changed, is routed by the rule.
    policy.approve(proposal.id, { id: "manager-1", role: "manager" }, "A second look at power.");
    const reads = it.model.count("read");
    const routed = await it.check(packet, "job-3");
    assert.equal(it.model.count("read"), reads);
    const [{ routing }] = routed.routing;
    assert.ok(routing.kind === "routed");
    assert.deepEqual(routing.rule, { id: "rule-1", version: 1, approver: "manager-1" });
    assert.deepEqual(routing.task.action, review);
    // The cost question stays open; the rule only sent the job for a second look.
    assert.deepEqual(routing.open, ["Which subcontractor carries the power cost?"]);
    await it.check(packet, "job-3");
    assert.equal(policy.tasks("job-3").length, 1);
  } finally {
    await it.close();
  }
});

test("a file the owner attached is labelled as supplied, apart from what the desk fetched", async () => {
  const it = await desk();
  try {
    it.web.set(spec.url, pdf(body("Stage rigging is in the base bid.")));
    it.web.set(addendum.url, pdf(body("Stage rigging bids are due at one.")));
    const brief = await it.check([spec, { ...addendum, supplied: true }]);
    assert.deepEqual(brief.supplied, ["Addendum 1"]);
    assert.deepEqual(
      it.ledger.files("S-1").map((file) => file.supplied),
      [false, true],
    );
  } finally {
    await it.close();
  }
});

test("a document that says it is an excerpt, or names documents not checked, leaves the brief partial", async () => {
  const it = await desk({
    topics: (page) => (/excerpt|Project Manual/.test(page) ? ["completeness"] : []),
    brief: () => ({
      missing: [
        { document: "Addendum 4 in full", where: "the plan room", claims: [1] },
        { document: "Project Manual", where: "", claims: [2] },
        { document: "Made up", where: "", claims: [] },
      ],
    }),
  });
  try {
    it.web.set(
      spec.url,
      pdf(
        body("The following is an excerpt from Addendum 4, held in full at the plan room."),
        body("Bidders shall examine the Project Manual and the plans."),
      ),
    );
    const brief = await it.check([spec]);
    // Every file was fetched and every page read, yet the packet is not whole.
    assert.deepEqual(brief.gaps, []);
    assert.equal(brief.coverage, "partial");
    assert.deepEqual(
      brief.missing.map((one) => [one.document, one.where, one.claimIds.length]),
      [
        ["Addendum 4 in full", "the plan room", 1],
        ["Project Manual", "", 1],
      ],
    );
    assert.match(it.model.calls.at(-1)?.prompt ?? "", /The documents checked:\n- Specification/);
    // A topic added after pages were sorted is sorted for on its own, so nothing is re-read.
    assert.equal(it.model.count("screen"), 4);
    assert.equal(it.model.count("read"), 2);
  } finally {
    await it.close();
  }
});

test("a brief written before the desk last changed how it reads does not stand", async () => {
  const it = await desk();
  try {
    it.web.set(spec.url, pdf(body("Stage rigging is in the base bid.")));
    const first = await it.check([spec]);
    // The same brief as an earlier desk would have kept it: with no mark of how it was made.
    const { made: _, ...old } = first;
    it.ledger.saveBrief("an-earlier-check", "S-1", JSON.stringify(old), Date.now());
    const briefs = it.model.count("brief");
    const reads = it.model.count("read");
    const second = await it.check([spec]);
    // The pages are not read again, but the brief is written afresh from what was read.
    assert.equal(it.model.count("read"), reads);
    assert.equal(it.model.count("brief"), briefs + 1);
    assert.equal(second.made, first.made);
  } finally {
    await it.close();
  }
});

test("sections see their own evidence and the recommendation sees only sourced results", async () => {
  const it = await desk({
    topics: (page) => [page.includes("pipe grid") ? "scope" : "dates"],
    brief: () => ({
      scope: [
        { work: "Pipe grid", basis: "base bid", claims: [1] },
        { work: "Unseen", claims: [2] },
      ],
      events: [{ name: "Questions close", when: "2026-10-30", claims: [1] }],
      recommendation: { action: "review for estimate", reason: "Pipe grid", claims: [1] },
    }),
  });
  try {
    it.web.set(
      spec.url,
      pdf(
        body("The pipe grid belongs in the base bid."),
        body("Questions must arrive by October 30."),
      ),
    );
    const brief = await it.check([spec]);
    const prompts = it.model.calls
      .filter((call) => call.purpose === "section")
      .map((call) => call.prompt);
    const scope = prompts.find((prompt) => prompt.includes("Write only scope.")) ?? "";
    assert.match(scope, /pipe grid belongs/);
    assert.doesNotMatch(scope, /Questions must arrive/);
    const dates = prompts.find((prompt) => prompt.includes("Write only events.")) ?? "";
    assert.match(dates, /Questions must arrive/);
    assert.doesNotMatch(dates, /pipe grid belongs/);
    assert.deepEqual(
      brief.scope.map((item) => item.work),
      ["Pipe grid"],
    );
    assert.match(it.ledger.claim(brief.events[0].claimIds[0])?.text ?? "", /Questions must arrive/);
    const final = it.model.calls.find((call) => call.purpose === "brief")?.prompt ?? "";
    assert.match(final, /Pipe grid/);
    assert.match(final, /Questions close/);
    assert.doesNotMatch(final, /Unseen|Questions must arrive/);
    assert.equal(it.model.count("brief"), 1);
  } finally {
    await it.close();
  }
});

test("the reader keeps each claim's own metadata even when two events quote the same sentence", async () => {
  const it = await desk({
    topics: () => ["dates"],
    claims: (page) =>
      ["opening", "closing"].map((event) => ({
        text: firstLine(page),
        quote: firstLine(page),
        event,
      })),
  });
  try {
    it.web.set(spec.url, pdf(body("The period runs from Monday through Friday.")));
    await it.check([spec]);
    assert.deepEqual(
      it.ledger.standing("S-1").map((claim) => claim.event),
      ["opening", "closing"],
    );
    const prompt =
      it.model.calls.find(
        (call) => call.purpose === "section" && call.prompt.includes("Write only events."),
      )?.prompt ?? "";
    assert.match(prompt, /\[event: opening\]/);
    assert.match(prompt, /\[event: closing\]/);
  } finally {
    await it.close();
  }
});

test("scope receives the quoted list and heading even if the claim names one item", async () => {
  const it = await desk({
    topics: () => ["scope"],
    claims: () => [
      {
        text: "The projector is in the base bid.",
        quote: "Base bid includes the projector and pipe grid.",
      },
    ],
    brief: (prompt) => ({
      scope: prompt.includes("Base bid includes the projector and pipe grid.")
        ? [{ work: "Pipe grid", basis: "base bid", claims: [1] }]
        : [],
      recommendation: { action: "review for estimate", reason: "Pipe grid", claims: [1] },
    }),
  });
  try {
    it.web.set(spec.url, pdf(body("Base bid includes the projector and pipe grid.")));
    const brief = await it.check([spec]);
    assert.equal(brief.scope[0]?.basis, "base bid");
    assert.equal(brief.recommendation.claimIds.length, 1);
    assert.equal(
      it.ledger.claim(brief.recommendation.claimIds[0])?.quote,
      "Base bid includes the projector and pipe grid.",
    );
  } finally {
    await it.close();
  }
});

test("a dated obligation and a document reference reach every section that needs them", async () => {
  const it = await desk({
    topics: (page) => [
      page.includes("walk") ? "dates" : page.includes("forms") ? "completeness" : "precedence",
    ],
    claims: (page) => [
      {
        text: firstLine(page),
        quote: firstLine(page),
        when: page.includes("forms") ? "2026-10-30" : "",
      },
    ],
  });
  try {
    it.web.set(
      spec.url,
      pdf(
        body("The job walk is mandatory on Friday."),
        body("Required forms are due October 30."),
        body("Obtain the referenced plans and drawings."),
      ),
    );
    await it.check([spec]);
    const prompt = (key: string) =>
      it.model.calls.find((call) => call.prompt.includes(`Write only ${key}.`))?.prompt ?? "";
    assert.match(prompt("requirements"), /job walk is mandatory/);
    assert.match(prompt("requirements"), /Required forms/);
    assert.match(prompt("events"), /Required forms/);
    assert.match(prompt("missing"), /plans and drawings/);
  } finally {
    await it.close();
  }
});

test("a replacement keeps its place before addenda and an interrupted check cannot reuse the old brief", async () => {
  const it = await desk({ claims: (page) => [{ text: firstLine(page), quote: firstLine(page) }] });
  try {
    it.web.set(spec.url, pdf(body("Stage rigging is in the base bid.")));
    it.web.set(addendum.url, pdf(body("Stage rigging is now an alternate.")));
    const old = await it.check([spec, addendum]);
    it.web.set(spec.url, pdf(body("Stage rigging includes steel support beams.")));
    await it.check([spec, addendum]);
    assert.deepEqual(
      it.ledger.current("S-1").map((f) => f.key),
      ["spec", "add1"],
    );
    assert.deepEqual(
      it.ledger.standing("S-1").map((c) => c.text),
      ["Stage rigging includes steel support beams.", "Stage rigging is now an alternate."],
    );
    // Simulate the state after collecting the replacement but before finishing the new brief.
    it.ledger.saveBrief("prior", "S-1", JSON.stringify(old), Date.now());
    const count = it.model.count("brief");
    await it.check([spec, addendum]);
    assert.equal(it.model.count("brief"), count + 1);
  } finally {
    await it.close();
  }
});

test("the briefer considers settled business terms only when deciding what to escalate", async () => {
  const it = await desk();
  try {
    it.ledger.setProfile({
      ...it.ledger.profile(),
      business: {
        ...exampleBusiness,
        preferences: "Exclude paid media",
        capacity: "Available in March",
        pricing: "Approved $900 weekend rate",
        sources: ["https://private.example/board"],
      },
    });
    it.web.set(spec.url, pdf(body("Stage rigging is due in February.")));
    await it.check([spec]);
    const decisions = it.model.calls.filter((c) =>
      /Write only (?:open|recommendation)\./.test(c.prompt),
    );
    assert.equal(decisions.length, 2);
    for (const request of decisions) {
      assert.match(request.prompt, /Exclude paid media/);
      assert.match(request.prompt, /Available in March/);
      assert.match(request.prompt, /Approved \$900 weekend rate/);
      assert.match(request.prompt, /already settled/i);
    }
    for (const request of it.model.calls) {
      assert.doesNotMatch(request.prompt, /private\.example/);
      if (!decisions.includes(request))
        assert.doesNotMatch(request.prompt, /weekend rate|paid media/);
    }
  } finally {
    await it.close();
  }
});
test("changing the decision priority rebuilds the recommendation and retains its cited paths", async () => {
  const question = "Who covers the motor connections?";
  const paths = [
    { answer: "Our team", action: "resolve a question", reason: "Get a wiring quote." },
    {
      answer: "Electrical contractor",
      action: "review for estimate",
      reason: "Exclude the wiring.",
    },
  ];
  const it = await desk({
    topics: () => ["responsibility"],
    claims: (page) => [{ text: firstLine(page), quote: firstLine(page) }],
    brief: () => ({
      scope: [
        {
          work: "Stage rigging motor connections",
          by: "prime contractor",
          site: "",
          basis: "",
          claims: [1],
        },
      ],
      open: [{ question, why: "Avoid double pricing.", claims: [1] }],
      recommendation: { action: "resolve a question", reason: "Confirm the trade.", claims: [1] },
      tree: { question: 1, paths },
    }),
  });
  try {
    it.web.set(spec.url, pdf(body("The prime must supply stage rigging motor connections.")));
    await it.check([spec]);
    it.ledger.setProfile({ ...it.ledger.profile(), priority: "Pricing risk" });
    const revised = await it.check([spec]);
    const prompts = it.model.calls.filter((c) => c.purpose === "brief");
    assert.equal(prompts.length, 2);
    assert.match(prompts[1].prompt, /Decision priority: Pricing risk/);
    assert.ok(prompts[1].prompt.includes(`1. ${question}`));
    assert.deepEqual(revised.tree, { question: 1, paths });
  } finally {
    await it.close();
  }
});

test("the Briefer gets the actual destination and submission subject even when the Reader summarized them", async () => {
  const line = 'Email one PDF to offers@example.org with "Library services" in the subject line.';
  const it = await desk({
    topics: () => ["requirements"],
    claims: () => [
      { text: "Submit one PDF by email using the required subject line.", quote: line },
    ],
    brief: (prompt) => ({
      requirements: prompt.includes("offers@example.org")
        ? [{ text: line, binds: "prime", when: "with the bid", claims: [1] }]
        : [],
    }),
  });
  try {
    it.web.set(spec.url, pdf(body(line)));
    const brief = await it.check([spec]);
    assert.equal(brief.requirements[0]?.text, line);
    const open = it.model.calls.find((c) => c.prompt.includes("Write only open."))?.prompt ?? "";
    assert.match(open, /offers@example\.org/);
  } finally {
    await it.close();
  }
});

test("a short schedule row missed by the model still reaches the date checker without inventing a day", async () => {
  const it = await desk({
    topics: () => [],
    claims: () => [],
    supported: (text) => !text.includes("interviews"),
  });
  try {
    it.web.set(
      spec.url,
      pdf([
        ...body("Procurement timeline"),
        "Proposals due January 19, 2027",
        "Finalist interviews February, 2027",
        "Contract start March, 2027",
        "Service start February 2027",
        "Previous contract start June 2025",
        "Contract end February 30, 2029",
        "Questions due December 15, 2026 at noon",
        "Replacement schedule subject to change.",
      ]),
    );
    await it.check([spec]);
    const rows = it.ledger.standing("S-1", "dates");
    assert.deepEqual(
      rows.map((x) => [x.event, x.when]),
      [
        ["Proposals due", "2027-01-19"],
        ["Contract start", "2027-03"],
        ["Service start", "2027-02"],
      ],
    );
    assert.equal(rows[1].quote, "Contract start March, 2027");
    assert.equal(it.ledger.totals("S-1").rejected, 1);
    const events =
      it.model.calls.find((c) => c.prompt.includes("Write only events."))?.prompt ?? "";
    assert.match(events, /Contract start March, 2027/);
    assert.doesNotMatch(events, /Finalist interviews February, 2027/);
  } finally {
    await it.close();
  }
});
test("a schedule row already read on its page is not checked twice", async () => {
  const line = "Contract start March, 2027";
  const it = await desk({
    topics: () => ["dates"],
    claims: () => [
      {
        text: "The contract starts in March 2027.",
        quote: line,
        event: "Contract begins",
        when: "2027-03",
      },
    ],
  });
  try {
    it.web.set(spec.url, pdf(body(line)));
    await it.check([spec]);
    assert.equal(it.ledger.totals("S-1").claims, 1);
    assert.equal(it.ledger.standing("S-1")[0].event, "Contract begins");
  } finally {
    await it.close();
  }
});
