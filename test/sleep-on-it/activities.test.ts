import assert from "node:assert/strict";
import { test } from "node:test";
import { createActivities } from "../../apps/sleep-on-it/research/activities.ts";
import { policy } from "../../apps/sleep-on-it/research/policy.ts";
import { Store } from "../../apps/sleep-on-it/store/store.ts";
import { ModelError } from "../../kit/model/model.ts";
import type { PageReader } from "../../kit/web/browser.ts";
import { type FakeScript, fakeModel, pageSays } from "../fixtures/fake-model.ts";

function setup(script: FakeScript = {}, pages?: PageReader) {
  const store = new Store(":memory:");
  store.createRun({ id: "r", question: "Why?", deadlineMs: 5000, createdMs: 1000, version: 2 });
  const model = fakeModel(script);
  return { store, model, activities: createActivities({ store, model: model.client, pages }) };
}

/** A run that has planned one part and found its pages. */
async function searched(script: FakeScript = {}, pages?: PageReader) {
  const made = setup({ topics: ["What does it cost?"], ...script }, pages);
  const { subIds } = await made.activities.plan({ runId: "r", stepId: "r:plan" });
  const found = await made.activities.find({ runId: "r", stepId: "find1", subId: subIds[0] });
  return { ...made, subId: subIds[0], pageIds: found.pageIds };
}

test("a step that already finished is not paid for again", async () => {
  const { store, model, activities, pageIds } = await searched();
  const args = { runId: "r", stepId: `read:${pageIds[0]}`, pageId: pageIds[0] };
  const first = await activities.read(args);
  const second = await activities.read(args);
  assert.equal(model.count("read"), 1);
  assert.deepEqual(second, first);
  assert.equal(store.claims("r").length, 1);
});

test("an attempt that was paid for and then failed still counts toward the cost", async () => {
  let failed = false;
  const { activities, model } = setup({ topics: ["one"], cost: { plan: 0.04 } });
  const complete = model.client.complete;
  model.client.complete = async (request) => {
    const reply = await complete(request);
    if (failed) return reply;
    failed = true;
    return { ...reply, text: "Sorry, no JSON today." };
  };
  const args = { runId: "r", stepId: "r:plan" };
  await assert.rejects(activities.plan(args), /JSON/);
  const result = await activities.plan(args);
  assert.deepEqual(result.subIds, ["r:q1"]);
  assert.ok(Math.abs(result.costUsd - 0.08) < 1e-9);
});

test("a usage limit is reported at once, for the run to wait out", async () => {
  const { activities } = setup({
    fail: () => new ModelError("usage-limit", "You have hit your usage limit."),
  });
  await assert.rejects(activities.plan({ runId: "r", stepId: "r:plan" }), (error) => {
    assert.equal((error as { nonRetryable?: boolean }).nonRetryable, true);
    assert.equal((error as { type?: string }).type, "usage-limit");
    return true;
  });
});

test("once one job is told when the usage limit lifts, the others pass it on too", async () => {
  let words = "You have hit your usage limit. Try again at Jan 10th, 2099 10:08 AM.";
  const { activities } = setup({ fail: () => new ModelError("usage-limit", words) });
  const lifts = async (stepId: string) =>
    activities.plan({ runId: "r", stepId }).then(
      () => undefined,
      (error: { details?: unknown[] }) => error.details?.[0],
    );
  const told = new Date(2099, 0, 10, 10, 8).getTime();
  assert.equal(await lifts("a"), told);
  // Another runtime refuses without saying when.
  words = "The usage limit has been reached";
  assert.equal(await lifts("b"), told);
});

test("each job goes to the model the policy gives its clerk", async () => {
  const { activities, model, pageIds, subId } = await searched();
  const { claimIds } = await activities.read({ runId: "r", stepId: "read1", pageId: pageIds[0] });
  await activities.check({ runId: "r", stepId: "check1", claimId: claimIds[0] });
  await activities.gap({ runId: "r", stepId: "gap1", subId, searched: [] });
  const second = await activities.read({ runId: "r", stepId: "read2", pageId: pageIds[1] });
  await activities.check({ runId: "r", stepId: "check2", claimId: second.claimIds[0] });
  await activities.sift({ runId: "r", stepId: "sift1", subId });
  await activities.compare({ runId: "r", stepId: "c1", a: claimIds[0], b: second.claimIds[0] });
  await activities.write({ runId: "r", stepId: "write1", subId });
  const sizes = Object.fromEntries(model.calls.map((call) => [call.purpose, call.size]));
  assert.deepEqual(sizes, {
    plan: policy.planner.size,
    find: policy.searcher.size,
    read: policy.reader.size,
    support: policy.checker.size,
    gap: policy["gap-finder"].size,
    sift: policy.sifter.size,
    compare: policy.comparer.size,
    write: policy.writer.size,
  });
});

test("a search queues only pages that are new to that part of the question", async () => {
  const { activities, store, subId, pageIds } = await searched({
    pages: () => ["https://example.com/a", "https://example.com/b"],
  });
  assert.equal(pageIds.length, 2);
  const again = await activities.find({
    runId: "r",
    stepId: "find2",
    subId,
    search: "What does it cost second-hand?",
  });
  assert.deepEqual(again.pageIds, []);
  assert.equal(store.pages("r").length, 2);
  assert.equal(store.step("find2")?.label, "Searching: What does it cost second-hand?");
});

test("the reader keeps only claims whose passage is really on the page", async () => {
  const url = "https://example.com/1/a";
  const { activities, store, pageIds } = await searched({
    claims: () => [
      { text: "True.", quote: pageSays(url) },
      { text: "Invented.", quote: "the page never said anything like this at all" },
    ],
  });
  const { claimIds } = await activities.read({ runId: "r", stepId: "read1", pageId: pageIds[0] });
  assert.equal(claimIds.length, 1);
  assert.deepEqual(
    store.claims("r").map((claim) => [claim.text, claim.status]),
    [["True.", "found"]],
  );
  assert.equal(store.page(pageIds[0])?.status, "read");
});

test("a page the app's browser read is given to the reader as text, and quotes are held to it", async () => {
  const browser = "What the browser saw: the ferry takes two hours and costs forty euros each way.";
  const { activities, store, model, pageIds } = await searched(
    {
      // The model's own fetch would have got nothing from this site.
      pageText: () => null,
      claims: () => [
        {
          text: "The ferry takes two hours.",
          quote: "the ferry takes two hours and costs forty euros",
        },
        { text: "Invented.", quote: "children travel free on every single sailing" },
      ],
    },
    async (url) => (url.endsWith("/a") ? { url, text: browser } : null),
  );
  const first = await activities.read({ runId: "r", stepId: "read1", pageId: pageIds[0] });
  assert.equal(first.claimIds.length, 1);
  assert.equal(store.page(pageIds[0])?.status, "read");
  const sent = model.calls.at(-1);
  assert.equal(sent?.read, false);
  assert.ok(sent?.prompt.includes(`----------\n${browser}\n----------`));
  assert.doesNotMatch(sent?.prompt ?? "", /Fetch this one page/);

  // Where the browser gets nothing, the model fetches the page itself.
  await activities.read({ runId: "r", stepId: "read2", pageId: pageIds[1] });
  assert.equal(model.calls.at(-1)?.read, true);
  assert.match(model.calls.at(-1)?.prompt ?? "", /Fetch this one page/);
  assert.equal(store.page(pageIds[1])?.status, "failed");
});

test("a page that will not load, or says nothing useful, is marked and gives no claims", async () => {
  const dead = await searched({ pageText: () => null });
  await dead.activities.read({ runId: "r", stepId: "read1", pageId: dead.pageIds[0] });
  assert.equal(dead.store.page(dead.pageIds[0])?.status, "failed");

  const empty = await searched({ claims: () => [] });
  await empty.activities.read({ runId: "r", stepId: "read1", pageId: empty.pageIds[0] });
  assert.equal(empty.store.page(empty.pageIds[0])?.status, "empty");
  assert.equal(empty.store.claims("r").length, 0);
});

test("the checker marks each claim, and only supported claims reach the section", async () => {
  const { activities, store, model, pageIds, subId } = await searched({
    supported: (claim) => claim.includes("/a"),
  });
  for (const pageId of pageIds) {
    const { claimIds } = await activities.read({ runId: "r", stepId: `read:${pageId}`, pageId });
    for (const claimId of claimIds) {
      await activities.check({ runId: "r", stepId: `check:${claimId}`, claimId });
    }
  }
  assert.deepEqual(
    store.claims("r").map((claim) => claim.status),
    ["supported", "unsupported"],
  );
  await activities.write({ runId: "r", stepId: "write1", subId });
  const prompt = model.calls.at(-1)?.prompt ?? "";
  assert.match(prompt, /Fact from https:\/\/example\.com\/1\/a/);
  assert.doesNotMatch(prompt, /Fact from https:\/\/example\.com\/1\/b/);
  assert.match(store.sections("r")[0].markdown, /^### About What does it cost\?/);
});

/** A part whose two pages have each been read and checked. */
async function checked(script: FakeScript = {}) {
  const made = await searched(script);
  for (const pageId of made.pageIds) {
    const { claimIds } = await made.activities.read({
      runId: "r",
      stepId: `read:${pageId}`,
      pageId,
    });
    for (const claimId of claimIds) {
      await made.activities.check({ runId: "r", stepId: `check:${claimId}`, claimId });
    }
  }
  return made;
}

test("the sifter's pairs become claims from different pages, each pair once", async () => {
  const { activities, store, subId } = await checked({
    claims: (url) => [
      { text: `First from ${url}`, quote: pageSays(url) },
      { text: `Second from ${url}`, quote: pageSays(url) },
    ],
    // Claims 1 and 2 share a page; 9 does not exist; 1 and 3 are named twice.
    pairs: () => [
      [1, 2],
      [1, 3],
      [3, 1],
      [2, 9],
      [2, 4],
    ],
  });
  const ids = store.claims("r").map((claim) => claim.id);
  const { pairs } = await activities.sift({ runId: "r", stepId: "sift1", subId });
  assert.deepEqual(pairs, [
    { a: ids[0], b: ids[2] },
    { a: ids[1], b: ids[3] },
  ]);
});

test("a part with fewer than two checked claims is not sifted", async () => {
  const { activities, model, subId } = await searched();
  assert.deepEqual((await activities.sift({ runId: "r", stepId: "sift1", subId })).pairs, []);
  assert.equal(model.count("sift"), 0);
});

test("a contradiction is recorded only when the comparer finds one, and reaches the section and the report", async () => {
  const { activities, store, model, subId } = await checked({
    verdict: (first) => (first.includes("/a") ? "conflict" : "unrelated"),
  });
  const [a, b] = store.claims("r").map((claim) => claim.id);
  assert.deepEqual(await activities.compare({ runId: "r", stepId: "c1", a, b }), {
    conflict: true,
    costUsd: 0.01,
  });
  assert.equal(
    (await activities.compare({ runId: "r", stepId: "c2", a: b, b: a })).conflict,
    false,
  );
  assert.equal(store.conflicts("r").length, 1);
  assert.equal(store.receipt("r", 2000)?.conflicts, 1);

  const line =
    'One says "Fact from https://example.com/1/a", the other "Fact from https://example.com/1/b". ([Page https://example.com/1/a](https://example.com/1/a) against [Page https://example.com/1/b](https://example.com/1/b))';
  await activities.write({ runId: "r", stepId: "write1", subId });
  assert.ok(model.calls.at(-1)?.prompt.includes(`contradict each other:\n- ${line}`));
  await activities.report({ runId: "r", stepId: "report1", kind: "draft", cycle: 1 });
  await activities.publish({ runId: "r", kind: "draft", cycle: 1 });
  assert.ok(model.calls.at(-1)?.prompt.includes(`contradict each other:\n- ${line}`));
  assert.ok(store.report("r", "draft")?.endsWith(`### Where sources disagree\n- ${line}`));
});

test("the gap-finder gives at most three searches, none of them already made", async () => {
  const { activities, subId } = await searched({
    gaps: () => ["One?", "what does it cost?", "Two?", "Three?", "Four?"],
  });
  const result = await activities.gap({
    runId: "r",
    stepId: "gap1",
    subId,
    searched: ["What does it cost?"],
  });
  assert.deepEqual(result.searches, ["One?", "Two?", "Three?"]);
});

test("at most the allowed number of decisions is set aside, and a bad assumption is fixed", async () => {
  const parked = [1, 2, 3].map((n) => ({
    question: `Q${n}?`,
    options: ["Yes", "No"],
    assumption: n === 1 ? "Maybe" : "No",
  }));
  const { activities, store } = setup({ parked });
  const result = await activities.decide({ runId: "r", stepId: "r:decide", parkedLeft: 2 });
  assert.equal(result.parked.length, 2);
  assert.equal(store.parked("r")[0].assumption, "Yes");
});

test("the report is short findings, each with its pages counted, then the research as support", async () => {
  const { activities, store, subId, pageIds } = await searched({
    pages: () => ["https://example.com/a", "https://example.com/b", "https://other.example/c"],
  });
  for (const pageId of pageIds.slice(0, 2)) {
    const { claimIds } = await activities.read({ runId: "r", stepId: `read:${pageId}`, pageId });
    await activities.check({ runId: "r", stepId: `check:${pageId}`, claimId: claimIds[0] });
  }
  await activities.write({ runId: "r", stepId: "write1", subId });
  await activities.report({ runId: "r", stepId: "report1", kind: "draft", cycle: 1 });
  const result = await activities.publish({ runId: "r", kind: "draft", cycle: 1 });
  assert.equal(result.supported, 2);
  const report = store.report("r", "draft") ?? "";
  const [findings, support] = report.split("---\n\n## Supporting material");
  // Two pages on one site are one source, and a page that was never read backs nothing.
  assert.equal(
    findings.trim(),
    "## The short answer\nReport number 1.\n\n## Findings\n- It holds. [Page https://example.com/a](https://example.com/a) · [Page https://example.com/b](https://example.com/b) · *one source*\n\n## What I could not confirm\n- The price on your dates.",
  );
  assert.match(support, /### About What does it cost\?/);
  assert.deepEqual(store.cycles("r"), [
    {
      n: 1,
      atMs: store.cycles("r")[0].atMs,
      parts: 1,
      pagesRead: 2,
      supported: 2,
      findings: 1,
      wellBacked: 0,
    },
  ]);
});

test("one part is added for each answer the owner might give, other than the one assumed", async () => {
  const parked = [
    { question: "Gas or electric?", options: ["Gas", "Electric", "Both"], assumption: "Electric" },
  ];
  const { activities, store } = setup({ parked });
  await activities.decide({ runId: "r", stepId: "r:decide", parkedLeft: 3 });
  const first = await activities.branches({ runId: "r" });
  const again = await activities.branches({ runId: "r" });
  assert.deepEqual(again, first);
  assert.deepEqual(
    first.branches.map((branch) => [branch.subId, branch.option]),
    [
      ["r:decide:p1:o1", "Gas"],
      ["r:decide:p1:o3", "Both"],
    ],
  );
  assert.equal(store.subquestions("r").length, 2);
  assert.match(
    store.subquestions("r")[0].text,
    /with "Gas", where the research assumed "Electric"/,
  );
});

test("the director adds only parts not already researched, and no more than allowed", async () => {
  const { activities, store, model } = await searched({
    next: () => ["what does it cost?", ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `New angle ${n}?`)],
  });
  await activities.report({ runId: "r", stepId: "report1", kind: "draft", cycle: 1 });
  await activities.publish({ runId: "r", kind: "draft", cycle: 1 });
  const { subIds } = await activities.direct({
    runId: "r",
    stepId: "next2",
    cycle: 2,
    aim: "wider",
  });
  assert.deepEqual(subIds, ["r:c2.1", "r:c2.2", "r:c2.3", "r:c2.4", "r:c2.5", "r:c2.6"]);
  assert.equal(store.subquestion("r:c2.1")?.text, "New angle 1?");
  const prompt = model.calls.at(-1)?.prompt ?? "";
  // It is shown the findings, not the pages of supporting material.
  assert.match(prompt, /Report number 1\./);
  assert.match(prompt, /No supported claims: What does it cost\?/);
  assert.doesNotMatch(prompt, /Supporting material/);
});

test("finalize lets the draft stand when no final report was written", async () => {
  const { activities, store } = setup();
  await activities.report({ runId: "r", stepId: "r:report", kind: "draft", cycle: 1 });
  await activities.publish({ runId: "r", kind: "draft", cycle: 1 });
  await activities.finalize({ runId: "r" });
  assert.match(store.report("r", "draft") ?? "", /The short answer/);
  assert.equal(store.report("r", "final"), store.report("r", "draft"));
  assert.equal(store.run("r")?.status, "done");
});

test("a failed attempt leaves its reason on the step", async () => {
  const { activities, store } = setup({ fail: () => new ModelError("temporary", "Net down.") });
  await assert.rejects(activities.plan({ runId: "r", stepId: "plan" }));
  assert.equal(store.step("plan")?.error, "Net down.");
});

test("a step that fails the same way four times is stopped for good", async () => {
  const { activities } = setup({ fail: () => new ModelError("temporary", "Same fault.") });
  for (let tries = 1; tries <= 4; tries++) {
    const error = await activities.plan({ runId: "r", stepId: "plan" }).then(
      () => undefined,
      (failure: { nonRetryable?: boolean; type?: string }) => failure,
    );
    assert.equal(Boolean(error?.nonRetryable), tries === 4, `try ${tries}`);
    if (tries === 4) assert.equal(error?.type, "keeps-failing");
  }
});

test("failures that differ are not counted together", async () => {
  let call = 0;
  const { activities } = setup({
    fail: () => new ModelError("temporary", `Fault number ${++call}`),
  });
  for (let tries = 1; tries <= 6; tries++) {
    const error = await activities.plan({ runId: "r", stepId: "plan" }).then(
      () => undefined,
      (failure: { nonRetryable?: boolean }) => failure,
    );
    assert.ok(!error?.nonRetryable);
  }
});

/** A part with two pages read and checked and its section written, citing both. */
async function written(script: FakeScript = {}) {
  const made = await searched(script);
  for (const pageId of made.pageIds.slice(0, 2)) {
    const { claimIds } = await made.activities.read({
      runId: "r",
      stepId: `read:${pageId}`,
      pageId,
    });
    await made.activities.check({ runId: "r", stepId: `check:${pageId}`, claimId: claimIds[0] });
  }
  await made.activities.write({ runId: "r", stepId: "write1", subId: made.subId });
  return made;
}

test("a written section is checked passage by passage against the claims of the pages it cites", async () => {
  const { activities, store, model, subId } = await written();
  const { ids } = await activities.split({ runId: "r", subId, pass: 1 });
  assert.equal(ids.length, 1);
  const result = await activities.proof({ runId: "r", stepId: "proof1", passageId: ids[0] });
  assert.equal(result.unbacked, false);
  assert.equal(store.passage(ids[0])?.verdict, "backed");
  // The Proofreader sees the owner's question, the passage and only the cited pages' claims.
  const prompt = model.calls.at(-1)?.prompt ?? "";
  assert.match(prompt, /"""Why\?"""/);
  assert.match(prompt, /Section number 1\./);
  assert.equal((prompt.match(/^\d+\. Fact from /gm) ?? []).length, 2);
  assert.equal(model.calls.at(-1)?.size, "large");
});

test("an unbacked passage is mended by the writer, and cut if it still does not hold up", async () => {
  const { activities, store, model, subId } = await written({ unbacked: () => true });
  const first = await activities.split({ runId: "r", subId, pass: 1 });
  await activities.proof({ runId: "r", stepId: "proof1", passageId: first.ids[0] });
  await activities.mend({ runId: "r", stepId: "mend1", subId });
  const mendPrompt = model.calls.at(-1)?.prompt ?? "";
  assert.match(mendPrompt, /Not backed: It says more than the page\./);
  assert.match(store.sections("r")[0].markdown, /Mended section\./);

  const second = await activities.split({ runId: "r", subId, pass: 2 });
  await activities.proof({ runId: "r", stepId: "proof2", passageId: second.ids[0] });
  assert.deepEqual(await activities.trim({ runId: "r", subId, pass: 2 }), { cut: 1 });
  assert.equal(
    store.sections("r")[0].markdown,
    "### About What does it cost?\n\nThe research found nothing reliable on this.",
  );
  assert.equal(store.receipt("r", 0)?.caught, 2);
});

test("a finding the proofreader finds unbacked is left out of the report", async () => {
  const { activities, store } = await written({ unbacked: (passage) => passage === "It holds." });
  const { passageIds } = await activities.report({
    runId: "r",
    stepId: "report1",
    kind: "draft",
    cycle: 1,
  });
  assert.equal(passageIds.length, 1);
  await activities.proof({ runId: "r", stepId: "proof1", passageId: passageIds[0] });
  await activities.publish({ runId: "r", kind: "draft", cycle: 1 });
  const report = store.report("r", "draft") ?? "";
  assert.match(report, /## The short answer/);
  assert.doesNotMatch(report, /## Findings/);
  assert.doesNotMatch(report, /It holds\./);
});

test("a finding is held against its pages even when the address differs in case or a last slash", async () => {
  const { activities, store, model } = await written();
  const [url] = store.pages("r").map((page) => page.url);
  const [id] = store.setPassages("r", "r:report:c1", [
    { text: "It holds.", label: "", urls: [`${url.replace("example.com", "Example.COM")}/`] },
  ]);
  await activities.proof({ runId: "r", stepId: "proof1", passageId: id });
  assert.equal((model.calls.at(-1)?.prompt.match(/^\d+\. Fact from /gm) ?? []).length, 1);
});

test("an unbacked finding is rewritten to what its pages say, and the short answer to the findings left", async () => {
  const { activities, store, model } = await written({
    unbacked: () => true,
    amended: "It mostly holds.",
  });
  const { passageIds, answerId } = await activities.report({
    runId: "r",
    stepId: "report1",
    kind: "draft",
    cycle: 1,
  });
  await activities.proof({ runId: "r", stepId: "proof1", passageId: passageIds[0] });
  const amended = await activities.amend({
    runId: "r",
    stepId: "amend1",
    passageId: passageIds[0],
    cycle: 1,
  });
  assert.ok(amended.passageId);
  assert.equal(store.passage(amended.passageId ?? "")?.text, "It mostly holds.");

  // The answer is held against the findings as they now stand.
  await activities.proof({ runId: "r", stepId: "proof2", passageId: answerId });
  const proofPrompt = model.calls.at(-1)?.prompt ?? "";
  assert.match(proofPrompt, /"""Report number 1\."""/);
  assert.match(proofPrompt, /1\. It mostly holds\./);
  await activities.reanswer({ runId: "r", stepId: "answer1", cycle: 1 });
  await activities.publish({ runId: "r", kind: "draft", cycle: 1 });
  const report = store.report("r", "draft") ?? "";
  assert.match(report, /## The short answer\nAnswer rewritten \d\./);
  assert.match(report, /## Findings\n- It mostly holds\. /);
});

test("a page its site says is not there is marked failed without asking the reader", async () => {
  const { activities, store, model, pageIds } = await searched({}, async () => "gone");
  const result = await activities.read({ runId: "r", stepId: "read1", pageId: pageIds[0] });
  assert.deepEqual([result.claimIds, result.failed], [[], true]);
  assert.equal(store.page(pageIds[0])?.status, "failed");
  assert.equal(model.count("read"), 0);
});

test("an address that gave nothing for two parts is not tried for a third", async () => {
  const { activities, store, model } = setup({
    topics: ["One?", "Two?", "Three?"],
    pages: () => ["https://example.com/a"],
    claims: () => [],
  });
  const { subIds } = await activities.plan({ runId: "r", stepId: "r:plan" });
  const pageIds: string[] = [];
  for (const subId of subIds) {
    const found = await activities.find({ runId: "r", stepId: `find:${subId}`, subId });
    pageIds.push(...found.pageIds);
  }
  for (const pageId of pageIds) {
    await activities.read({ runId: "r", stepId: `read:${pageId}`, pageId });
  }
  assert.deepEqual(
    pageIds.map((id) => store.page(id)?.status),
    ["empty", "empty", "failed"],
  );
  assert.equal(model.count("read"), 2);
});

test("an address that was read for one part is still tried for the others", async () => {
  let reads = 0;
  const { activities, store, model } = setup({
    topics: ["One?", "Two?", "Three?", "Four?"],
    pages: () => ["https://example.com/a"],
    // It says something on the first part only.
    claims: (url) => (reads++ === 0 ? [{ text: "It costs ten.", quote: pageSays(url) }] : []),
  });
  const { subIds } = await activities.plan({ runId: "r", stepId: "r:plan" });
  for (const subId of subIds) {
    const found = await activities.find({ runId: "r", stepId: `find:${subId}`, subId });
    await activities.read({ runId: "r", stepId: `read:${subId}`, pageId: found.pageIds[0] });
  }
  assert.equal(model.count("read"), 4);
  assert.equal(store.pages("r").filter((page) => page.status === "empty").length, 3);
});

test("a PDF is fetched and read as text, where the browser and the model's own fetch get nothing", async () => {
  const said = "What the PDF says: the loan may cover up to ninety percent of the purchase price.";
  const asked: string[] = [];
  const made = setup({
    topics: ["What does it cost?"],
    pages: () => ["https://example.com/guide.pdf", "https://example.com/page"],
    pageText: () => null,
    claims: () => [
      { text: "The loan covers up to 90%.", quote: "the loan may cover up to ninety percent" },
    ],
  });
  const activities = createActivities({
    store: made.store,
    model: made.model.client,
    pdfs: async (url) => {
      asked.push(url);
      return { url, text: said };
    },
  });
  const { subIds } = await activities.plan({ runId: "r", stepId: "r:plan" });
  const found = await activities.find({ runId: "r", stepId: "find1", subId: subIds[0] });
  const first = await activities.read({ runId: "r", stepId: "read1", pageId: found.pageIds[0] });
  assert.equal(first.claimIds.length, 1);
  assert.equal(made.store.page(found.pageIds[0])?.status, "read");
  assert.equal(made.model.calls.at(-1)?.read, false);
  assert.ok(made.model.calls.at(-1)?.prompt.includes(said));
  // An address that does not look like a PDF is left to the model, where there is no browser.
  await activities.read({ runId: "r", stepId: "read2", pageId: found.pageIds[1] });
  assert.deepEqual(asked, ["https://example.com/guide.pdf"]);
  assert.equal(made.model.calls.at(-1)?.read, true);
});

test("a page the browser could not read is tried as a PDF before the model fetches it", async () => {
  const said = "What the PDF says: the loan may cover up to ninety percent of the purchase price.";
  const made = setup({
    topics: ["What does it cost?"],
    pages: () => ["https://example.com/download?id=7"],
    pageText: () => null,
    claims: () => [
      { text: "The loan covers up to 90%.", quote: "the loan may cover up to ninety percent" },
    ],
  });
  const activities = createActivities({
    store: made.store,
    model: made.model.client,
    pages: async () => null,
    pdfs: async (url) => ({ url, text: said }),
  });
  const { subIds } = await activities.plan({ runId: "r", stepId: "r:plan" });
  const found = await activities.find({ runId: "r", stepId: "find1", subId: subIds[0] });
  await activities.read({ runId: "r", stepId: "read1", pageId: found.pageIds[0] });
  assert.equal(made.store.page(found.pageIds[0])?.status, "read");
  assert.equal(made.model.calls.at(-1)?.read, false);
});
