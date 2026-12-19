import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import { start } from "../../apps/bid-desk/host/host.ts";
import type { Workspace } from "../../apps/bid-desk/host/protocol.ts";
import { keepFile } from "../../kit/files/files.ts";
import { pdf } from "../fixtures/pdf.ts";

async function until(ready: () => boolean) {
  const end = Date.now() + 45000;
  while (!ready() && Date.now() < end) await new Promise((r) => setTimeout(r, 90));
  assert.ok(ready());
}

async function desktop(
  root = mkdtempSync(join(tmpdir(), "deck-")),
  preview?: (workspace: Workspace) => void,
) {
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
  const exports: string[] = [];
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
      codex: {
        command: process.execPath,
        leadingArgs: ["--experimental-strip-types", resolve("test/fixtures/fake-codex.ts")],
      },
    },
    {
      preview,
      links: async () => [{ title: "Festival lifts", url: "https://example.org/public-bid.pdf" }],
      open: async () => {},
      local: async () => {},
      save: async (text) => {
        exports.push(text);
      },
      notify: () => {},
      attach: async () => [
        { key: file.sha256, url: `attachment:${file.sha256}`, title: "Spec", supplied: true },
      ],
    },
  );
  return { host, root, exports };
}
test("a sample decision made before live services start survives the handoff", async () => {
  let local: Workspace | undefined;
  const starting = desktop(undefined, (workspace) => {
    local = workspace;
  });
  try {
    assert.ok(local);
    const welcome = local.state();
    assert.equal(welcome.starting, true);
    assert.deepEqual(welcome.settings.business, exampleBusiness);
    await assert.rejects(local.handle({ type: "connect" }), /starting/i);
    await local.handle({ type: "demo" });
    await assert.rejects(local.handle({ type: "connect" }), /Exit the sample/);
    const first = local.state().jobs[0];
    assert.ok(first.brief?.tree);
    const question = first.brief.open[0].question;
    const answer = first.brief.tree.paths[0].answer;
    await local.handle({ type: "answer", id: first.id, question, answer });
    assert.equal(local.state().jobs[0].draft?.basis.answers[question], answer);
    const { host } = await starting;
    assert.equal(host.state().demo, true);
    assert.equal(host.state().jobs[0].answers[question], answer);
    await host.handle({ type: "company" });
    assert.ok(!host.state().starting);
    assert.equal(host.state().connected, true);
    assert.equal(host.state().jobs.length, 0);
  } finally {
    const { host, root } = await starting;
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("the preloaded profile drives discovery and drafting until a saved business replaces it", async () => {
  const { host, root, exports } = await desktop();
  const business = {
    ...exampleBusiness,
    name: "Harbor Sound",
    offers: ["Speakers"],
    region: "Oregon",
  };
  try {
    try {
      const first = host.state();
      assert.equal(first.demo, false);
      assert.deepEqual(first.settings.business, exampleBusiness);
      assert.deepEqual(first.settings.trades, exampleBusiness.offers);
      assert.equal(first.settings.territory, exampleBusiness.region);
      assert.equal(first.settings.role, exampleBusiness.role);
      assert.equal(first.jobs.length, 0);
      assert.equal(first.search, undefined);
      await host.handle({ type: "demo" });
      await host.handle({ type: "company" });
      assert.deepEqual(host.state().settings, first.settings);

      await host.handle({ type: "discover", web: true, auto: false });
      await until(() => !host.state().search?.running);
      assert.deepEqual(host.state().search?.errors, []);
      const { prompt } = JSON.parse(readFileSync(join(root, "codex/fake-call.json"), "utf8"));
      assert.match(prompt, /Stage rigging/);
      assert.match(prompt, /California/);
      assert.doesNotMatch(prompt, /Northline|Q-17/);
      await host.handle({
        type: "packet",
        title: "Auditorium",
        owner: first.settings.owner,
        urls: [],
        references: [],
        frequency: "once",
        attach: true,
      });
      await until(() => !host.state().jobs[0].pending && !host.state().jobs[0].writing);
      const job = host.state().jobs[0];
      assert.equal(job.error, undefined);
      assert.equal(job.draftError, undefined);
      assert.deepEqual(job.draft?.basis.business, exampleBusiness);
      await host.handle({ type: "exportDraft", id: job.id });
      assert.match(exports[0], /^Example profile · Northline Stage Works is fictional\./);
      await host.handle({ type: "business", business, priority: "Overall fit" });
      assert.notEqual(host.state().settings.revision, job.profileVersion ?? 0);
      await assert.rejects(host.handle({ type: "exportDraft", id: job.id }), /Update the draft/);
      await host.handle({ type: "export", id: job.id });
      assert.match(exports[1], /^Example profile · Northline Stage Works is fictional\./);
    } finally {
      await host.close();
    }
    const { host: reopened } = await desktop(root);
    try {
      assert.deepEqual(reopened.state().settings.business, business);
      assert.equal(reopened.state().jobs.length, 1);
      await reopened.handle({ type: "demo" });
      assert.deepEqual(reopened.state().settings.business, exampleBusiness);
      await reopened.handle({ type: "company" });
      assert.deepEqual(reopened.state().settings.business, business);
    } finally {
      await reopened.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("packaged Bid Deck worker checks an attached PDF, protects manager controls and isolates the demo", async () => {
  const { host, root, exports } = await desktop();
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
    await host.handle({ type: "exportDraft", id: job.id });
    assert.doesNotMatch(exports[0], /Example profile|Northline Stage Works/);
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

test("the packaged workflow handles profile-driven escalations and overlapping answers while the writer is running", async () => {
  const { host, root } = await desktop();
  try {
    const business = {
      name: "Capacity fixture",
      offers: ["Festival lifts", "Stage rigging"],
      capacity: "One crew",
      sources: ["https://example.org/list"],
    };
    await host.handle({ type: "business", business, priority: "Overall fit" });
    await host.handle({ type: "discover", web: false, auto: false });
    await until(() => !host.state().search?.running);
    assert.equal(host.state().search?.leads[0]?.match, "Likely");
    await host.handle({ type: "discover", web: true, auto: false });
    await until(() => !host.state().search?.running);
    const web = host.state().search;
    assert.deepEqual(web?.errors, []);
    assert.equal(web?.leads.length, 2);
    assert.equal(web?.leads.find((l) => l.url === "https://example.com/a")?.origin, "Web search");
    const { prompt } = JSON.parse(readFileSync(join(root, "codex/fake-call.json"), "utf8"));
    assert.match(prompt, /Festival lifts/);
    assert.doesNotMatch(prompt, /One crew|Capacity fixture|example.org/);
    assert.equal(host.state().jobs.length, 0);
    await host.handle({
      type: "packet",
      title: "Theater",
      owner: "You",
      urls: [],
      references: [],
      frequency: "once",
      attach: true,
    });
    const job = () => host.state().jobs[0];
    const done = () => !job().pending && !job().writing;
    await until(done);
    const { id, draft } = job();
    assert.equal(job().draftError, undefined);
    assert.equal(draft?.cases.length, 3);
    assert.ok(
      draft?.cases.every((c) => c.opinion?.opportunity && c.opinion.risk && c.claimIds.length),
    );
    const [lift, area, crew] = draft.cases;
    assert.ok(crew.internal);
    assert.equal(crew.question, "Can we staff the job?");
    const send = (question: string, answer: string, evidence?: string[]) =>
      host.handle({ type: "answer", id, question, answer, evidence });
    await assert.rejects(send(crew.question, "Crew is free", ["stale"]), /evidence changed/);
    await host.handle({
      type: "choice",
      id,
      owner: "You",
      action: "Watch",
      basis: "scope",
      reason: "Check availability",
    });
    await send(crew.question, "Crew is free", crew.claimIds);
    assert.ok(job().writing);
    assert.ok(job().choice?.review);
    await send(area.question, "Yes");
    assert.ok(job().refreshDraft);
    await until(done);
    assert.equal(job().draftError, undefined);
    assert.equal(job().draft?.cases.length, 3);
    assert.equal(job().draft?.basis.answers[crew.question], "Crew is free");
    assert.equal(job().draft?.basis.answers[area.question], "Yes");
    assert.equal(job().activity.write?.done, 1);
    assert.match(
      job().draft?.sections.find((p) => p.id === "pricing")?.text ?? "",
      /Regular rates/,
    );
    await send(lift.question, "The prime");
    await until(done);
    assert.equal(Object.keys(job().answers).length, 3);
    assert.equal(job().activity.write?.done, 1);
    assert.equal(job().choice?.action, "Watch");
    assert.equal(job().draft?.cases.length, 3);

    // A second answer must survive Stop without automatically starting another writer.
    await send(crew.question, "No crew until May");
    await send(area.question, "No");
    assert.ok(job().refreshDraft);
    const stopped = job().writing;
    assert.ok(stopped);
    await host.handle({ type: "stop", id });
    await until(done);
    assert.equal(job().draft?.run, stopped);
    assert.ok(job().draftError);
    assert.ok(!job().refreshDraft);
    assert.equal(job().answers[area.question], "No");
    await assert.rejects(host.handle({ type: "exportDraft", id }), /Update the draft/);
    await assert.rejects(host.handle({ type: "discuss", id, question: "Why?" }), /draft/i);
    await host.handle({ type: "draft", id });
    await until(done);
    assert.equal(job().draftError, undefined);
    assert.equal(job().draft?.basis.answers[area.question], "No");
  } finally {
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});
