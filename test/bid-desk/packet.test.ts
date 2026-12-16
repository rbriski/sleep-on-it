import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, type WorkflowBundle } from "@temporalio/worker";
import type { Brief } from "../../apps/bid-desk/desk/brief.ts";
import { checkSolicitation, startWorkers } from "../../apps/bid-desk/desk/desk.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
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
    async check(documents: DocumentRef[]): Promise<Brief> {
      const runId = `desk-${n}-check-${++checks}`;
      const check = { runId, solicitationId: "S-1", documents };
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
    assert.equal(it.model.count("screen"), 2);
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
    assert.equal(it.model.count("screen"), 1);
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
