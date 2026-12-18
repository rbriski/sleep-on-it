import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { start } from "../../apps/bid-desk/host/host.ts";
import { keepFile } from "../../kit/files/files.ts";
import { pdf } from "../fixtures/pdf.ts";

test("packaged Bid Deck worker checks an attached PDF, protects manager controls and isolates the demo", async () => {
  const root = mkdtempSync(join(tmpdir(), "deck-"));
  const out = resolve(".data/test-bid-worker");
  execFileSync(process.execPath, ["scripts/build.mjs", "--worker-only", out, "--bid-deck"]);
  const auth = join(root, "opencode/data/opencode");
  mkdirSync(auth, { recursive: true });
  writeFileSync(
    join(auth, "auth.json"),
    JSON.stringify({ openai: { type: "oauth", access: "fake", accountId: "fixture" } }),
  );
  const file = keepFile(
    pdf([
      "Stage rigging is part of this base bid.",
      ...Array.from({ length: 12 }, (_, n) => `General conditions paragraph ${n}.`),
    ]),
    join(root, "files"),
  );
  const host = await start(
    {
      dataDir: root,
      engine: {
        temporalBinary: resolve("vendor/temporal"),
        nodeBinary: process.execPath,
        workerArgs: [join(out, "worker.mjs")],
      },
      openCode: {
        command: process.execPath,
        leadingArgs: ["--experimental-strip-types", resolve("test/fixtures/fake-opencode.ts")],
      },
      codex: { command: "unused" },
    },
    {
      links: async () => [],
      open: async () => {},
      local: async () => {},
      save: async () => {},
      notify: () => {},
      attach: async () => [
        { key: file.sha256, url: `attachment:${file.sha256}`, title: "Spec", supplied: true },
      ],
    },
  );
  try {
    await host.handle({ type: "demo" });
    const proposal = host.state().proposals[0];
    assert.ok(proposal);
    const approve = { type: "approve", id: proposal.id, why: "Verified precedent" };
    await assert.rejects(host.handle(approve), /manager/);
    await host.handle({ type: "unlock", password: "demo" });
    await host.handle(approve);
    assert.equal(host.state().rules.length, 1);
    const routed = host.state().tasks.filter((t) => t.rule);
    assert.equal(routed.length, 1);
    assert.equal(routed[0].jobId, "sample-2");
    assert.deepEqual(routed[0].open, ["Which subcontractor carries power?"]);
    const first = host.state().jobs[0];
    assert.ok(first.brief?.tree);
    await host.handle({
      type: "answer",
      id: first.id,
      question: first.brief.open[0].question,
      answer: first.brief.tree.paths[0].answer,
    });
    assert.equal(host.state().jobs[0].choice, undefined);
    assert.equal(host.state().rules.length, 1);
    await host.handle({ type: "company" });
    assert.equal(host.state().jobs.length, 0);
    assert.equal(host.state().rules.length, 0);
    assert.equal(host.state().manager, false);
    await host.handle({
      type: "profile",
      owner: "Lee",
      backup: "Morgan",
      lead: 1,
      budget: 10,
      trades: "stage rigging",
      role: "prime",
      territory: "Oakland",
      password: "fixture passphrase",
      credentials: "",
    });
    await assert.rejects(host.handle({ type: "unlock", password: "demo" }), /did not match/);
    await host.handle({
      type: "packet",
      title: "Theatre",
      owner: "Lee",
      urls: [],
      references: ["https://example.org/reference.pdf"],
      frequency: "nightly",
      attach: true,
    });
    const end = Date.now() + 45000;
    while (host.state().jobs[0].pending && Date.now() < end)
      await new Promise((resolve) => setTimeout(resolve, 200));
    const job = host.state().jobs[0];
    assert.equal(job.error, undefined);
    assert.ok(job.steps > 0);
    assert.ok(job.brief);
    assert.deepEqual(job.brief.supplied, ["Spec"]);
    assert.equal(job.files.length, 1);
    assert.equal(job.references?.length, 1);
    assert.equal(job.files[0].pages, 1);
    assert.equal(job.brief.scope[0].work, "Stage rigging");
    assert.ok(job.next);
    assert.equal(job.activity.collect?.done, 1);
    assert.ok(job.activity.read?.done);
    assert.ok(job.activity.check?.done);
    assert.equal(job.totals.pages, 1);
    assert.ok(job.totals.supported);
    assert.equal("backup" in host.state().settings, false);
    const finish = async () => {
      while (host.state().jobs[0].writing && Date.now() < end)
        await new Promise((resolve) => setTimeout(resolve, 100));
      const ready = host.state().jobs[0];
      assert.equal(ready.draftError, undefined);
      assert.ok(ready.draft?.opinion);
      return ready.draft;
    };
    const response = await finish();
    assert.equal(response.opinion?.stance, "Estimate the rigging");
    assert.ok(response.sections.find((s) => s.id === "scope" && s.text.includes("stage rigging")));
    assert.deepEqual(response.audit, ["Check timing."]);
    await host.handle({
      type: "edit",
      section: "scope",
      text: "My manual edit",
      run: response.run,
      id: job.id,
    });
    await host.handle({ type: "discuss", question: "Is the schedule confirmed?", id: job.id });
    const discussion = await finish();
    assert.match(discussion.comments[0].answer, /crew dates/);
    await host.handle({ type: "draft", id: job.id });
    const revised = await finish();
    assert.equal(revised.sections.find((s) => s.id === "scope")?.text, "My manual edit");
  } finally {
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});
