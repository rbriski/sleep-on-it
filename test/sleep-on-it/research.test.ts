import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkflowBundle } from "@temporalio/worker";
import { createActivities } from "../../apps/sleep-on-it/research/activities.ts";
import { queues, type RunInput } from "../../apps/sleep-on-it/research/types.ts";
import { Store } from "../../apps/sleep-on-it/store/store.ts";
import { ModelError } from "../../kit/model/model.ts";
import { type FakeScript, fakeModel } from "../fixtures/fake-model.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
let env: TestWorkflowEnvironment;
let workflowBundle: WorkflowBundle;
let runs = 0;

before(async () => {
  env = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: "existing-path", path: here("../../vendor/temporal") } },
  });
  workflowBundle = await bundleWorkflowCode({
    workflowsPath: here("../../apps/sleep-on-it/research/workflows.ts"),
    logger: { ...console, info() {}, debug() {}, trace() {}, log() {} } as never,
  });
});

after(() => env?.teardown());

async function until(condition: () => boolean, what: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Starts one run against a fake model and hands the test what it needs to steer it. */
async function start(
  script: FakeScript,
  input: Partial<RunInput> = {},
  usedPercent?: () => Promise<number | undefined>,
) {
  const runId = `run-${++runs}`;
  const taskQueue = `queue-${runs}`;
  const store = new Store(":memory:");
  const deadlineMs = input.deadlineMs ?? Date.now() + 3_600_000;
  store.createRun({ id: runId, question: "Why?", deadlineMs, createdMs: Date.now(), version: 2 });
  const model = fakeModel(script);
  const activities = createActivities({ store, model: model.client, usedPercent });
  const workers = await Promise.all(
    Object.values(queues(taskQueue)).map((queue) =>
      Worker.create({
        connection: env.nativeConnection,
        taskQueue: queue,
        activities,
        ...(queue === taskQueue ? { workflowBundle } : {}),
      }),
    ),
  );
  const running = Promise.all(workers.map((worker) => worker.run()));
  const handle = await env.client.workflow.start("researchRun", {
    taskQueue,
    workflowId: runId,
    args: [
      {
        runId,
        deadlineMs,
        reportMarginMs: 0,
        restMs: 300,
        rounds: 1,
        cycles: 1,
        briefMs: 0,
        ...input,
      },
    ],
  });
  const status = () => store.run(runId)?.status;
  return {
    runId,
    store,
    model,
    handle,
    status,
    async finished() {
      await handle.result();
      for (const worker of workers) worker.shutdown();
      await running;
    },
  };
}

type Run = Awaited<ReturnType<typeof start>>;
const kinds = (run: Run) => {
  const counts: Record<string, number> = {};
  for (const step of run.store.steps(run.runId)) counts[step.kind] = (counts[step.kind] ?? 0) + 1;
  return counts;
};

test("a run plans, then searches, reads and checks each part, and writes one report", async () => {
  const run = await start({ topics: ["costs", "risks"] });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.deepEqual(kinds(run), {
    // What a full answer should cover, and what to ask first.
    brief: 2,
    plan: 1,
    find: 2,
    read: 4,
    check: 4,
    sift: 2,
    write: 2,
    // One passage in each section, one finding in the report and its short answer.
    proof: 4,
    decide: 1,
    report: 1,
  });
  assert.ok(run.store.claims(run.runId).every((claim) => claim.status === "supported"));
  const report = run.store.report(run.runId, "final") ?? "";
  assert.match(report, /^## The short answer/);
  assert.match(report, /### About costs[\s\S]*### About risks/);
});

test("a part goes back for what is missing, but only for the rounds it is allowed", async () => {
  let asked = 0;
  const run = await start({ topics: ["only"], gaps: () => [`More ${++asked}?`] }, { rounds: 3 });
  await run.finished();
  assert.equal(run.status(), "done");
  // Three rounds: three searches with two gap-finding steps between them.
  assert.deepEqual(kinds(run), {
    // What a full answer should cover, and what to ask first.
    brief: 2,
    plan: 1,
    find: 3,
    read: 6,
    check: 6,
    gap: 2,
    sift: 1,
    write: 1,
    proof: 3,
    decide: 1,
    report: 1,
  });
  assert.match(run.model.calls.filter((call) => call.purpose === "gap")[1].prompt, /- More 1\?/);
});

test("the same page is never read twice, and a round that adds nothing ends the part", async () => {
  const run = await start(
    {
      topics: ["only"],
      pages: () => ["https://example.com/a", "https://example.com/b"],
      gaps: () => ["Search again in other words?"],
    },
    { rounds: 3 },
  );
  await run.finished();
  // The second search finds the same two pages: nothing new to read, so no third round.
  assert.equal(run.model.count("find"), 2);
  assert.equal(run.model.count("read"), 2);
  assert.equal(run.model.count("support"), 2);
  assert.equal(run.model.count("gap"), 1);
  const ids = run.store.steps(run.runId).map((step) => step.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("when nothing a page says holds up, the part is written up without looking further", async () => {
  const run = await start(
    { topics: ["only"], supported: () => false, gaps: () => ["More?"] },
    { rounds: 3 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("gap"), 0);
  assert.equal(run.model.count("find"), 1);
  assert.match(
    run.model.calls.findLast((call) => call.purpose === "report")?.prompt ?? "",
    /their own text did not bear out:\n- Fact from/,
  );
});

test("a page that cannot be read does not stop its part of the question", async () => {
  const run = await start({
    topics: ["only"],
    pageText: (url) =>
      url.endsWith("/a") ? null : `Intro. this page at ${url} states one plain fact for certain.`,
  });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.deepEqual(
    run.store.pages(run.runId).map((page) => page.status),
    ["failed", "read"],
  );
  assert.equal(run.store.claims(run.runId).length, 1);
});

test("research stops at the deadline and the report is still written", async () => {
  let asked = 0;
  const run = await start(
    { topics: ["only"], gaps: () => [`More ${++asked}?`], delayMs: 250 },
    { rounds: 40, deadlineMs: Date.now() + 2500 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.ok(run.model.count("find") < 10);
  assert.ok(run.store.report(run.runId, "final"));
});

test("stop ends research early and the report is still written", async () => {
  let asked = 0;
  const run = await start({ gaps: () => [`More ${++asked}?`], delayMs: 100 }, { rounds: 1000 });
  await until(() => run.model.count("read") >= 3, "some reading");
  await run.handle.signal("stop");
  await run.finished();
  assert.equal(run.status(), "done");
  assert.ok(run.store.report(run.runId, "final"));
});

const park = {
  topics: ["only"],
  parked: [{ question: "Gas or electric?", options: ["Gas", "Electric"], assumption: "Electric" }],
};

test("a decision leaves a draft and waits; agreeing with the assumption keeps the draft", async () => {
  const run = await start(park);
  await until(() => run.status() === "waiting", "the draft");
  const [parked] = run.store.parked(run.runId);
  assert.ok(run.store.report(run.runId, "draft"));
  assert.equal(run.store.report(run.runId, "final"), undefined);

  run.store.answerParked(parked.id, "Electric");
  await run.handle.signal("answer", { id: parked.id, answer: "Electric" });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("report"), 1);
  assert.equal(run.model.count("find"), 1);
  assert.equal(run.store.report(run.runId, "final"), run.store.report(run.runId, "draft"));
});

test("an answer that contradicts the assumption is researched as a new part and the report rewritten", async () => {
  const run = await start(park);
  await until(() => run.status() === "waiting", "the draft");
  const [parked] = run.store.parked(run.runId);
  run.store.answerParked(parked.id, "Gas");
  await run.handle.signal("answer", { id: parked.id, answer: "Gas" });
  await run.finished();

  assert.equal(run.status(), "done");
  const parts = run.store.subquestions(run.runId);
  assert.equal(parts.length, 2);
  assert.match(parts[1].text, /decided "Gas"/);
  assert.equal(run.model.count("find"), 2);
  assert.equal(run.store.sections(run.runId).length, 2);
  assert.match(run.store.report(run.runId, "final") ?? "", /Report number 2/);
  assert.match(
    run.model.calls.findLast((call) => call.purpose === "report")?.prompt ?? "",
    /The owner decided: Gas/,
  );
});

const limit = () => new ModelError("usage-limit", "You have hit your usage limit.");

test("a usage limit is waited out and the same job tried again", async () => {
  // The first search meets the limit. (Counted by job, as the opening jobs run side by side.)
  let searches = 0;
  const run = await start({
    topics: ["only"],
    fail: (request) => (request.purpose === "find" && ++searches === 1 ? limit() : undefined),
  });
  await run.finished();
  assert.equal(run.status(), "done");
  const steps = run.store.steps(run.runId);
  assert.equal(kinds(run).rest, 1);
  assert.match(steps.find((step) => step.kind === "rest")?.label ?? "", /usage limit/);
  assert.equal(steps.find((step) => step.kind === "find")?.attempts, 2);
  assert.equal(run.store.pages(run.runId).length, 2);
});

test("a usage limit that outlasts the deadline still ends in a report once it lifts", async () => {
  const started = Date.now();
  const run = await start(
    {
      topics: ["one", "two"],
      fail: (request) =>
        request.purpose !== "plan" && Date.now() - started < 2500 ? limit() : undefined,
    },
    { deadlineMs: started + 1500 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.store.pages(run.runId).length, 0);
  assert.ok(run.store.report(run.runId, "final"));
});

test("a lost sign-in fails the run with the reason and keeps what was found", async () => {
  const run = await start({
    topics: ["only"],
    fail: (request) =>
      request.purpose === "support"
        ? new ModelError("not-signed-in", "ChatGPT is not signed in.")
        : undefined,
  });
  await run.finished();
  assert.equal(run.status(), "failed");
  assert.equal(run.store.run(run.runId)?.failure, "not-signed-in");
  assert.equal(run.store.claims(run.runId).length, 2);
});

test("with the night not over, the run reads its draft, looks further and rewrites it", async () => {
  const run = await start(
    { topics: ["only"], next: (call) => (call === 1 ? ["A rival worth a look?"] : []) },
    { cycles: 10 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  // Written, looked further once, rewritten; then three looks in a row found nothing to ask.
  assert.equal(run.model.count("next"), 4);
  assert.equal(run.model.count("report"), 2);
  assert.equal(run.model.count("find"), 2);
  assert.deepEqual(
    run.store.subquestions(run.runId).map((part) => part.text),
    ["only", "A rival worth a look?"],
  );
  assert.match(run.store.report(run.runId, "final") ?? "", /Report number 2/);
  assert.deepEqual(
    run.store
      .cycles(run.runId)
      .map((cycle) => [cycle.n, cycle.parts, cycle.pagesRead, cycle.supported]),
    [
      [1, 1, 2, 2],
      [2, 2, 4, 4],
    ],
  );
});

test("one look that adds nothing does not end the night; three in a row do", async () => {
  let asked = 0;
  const run = await start(
    {
      topics: ["only"],
      next: () => [`Another angle ${++asked}?`],
      // Only what the first search found holds up.
      supported: (claim) => claim.includes("example.com/1/"),
    },
    { cycles: 10 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("next"), 3);
  assert.equal(run.model.count("report"), 4);
});

test("a look that adds something after a dry one starts the count again", async () => {
  let asked = 0;
  const run = await start(
    {
      topics: ["only"],
      next: () => [`Another angle ${++asked}?`],
      // The first search holds up, the next two do not, the fourth does, then nothing.
      supported: (claim) => /example\.com\/(1|4)\//.test(claim),
    },
    { cycles: 10 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  // Dry, dry, found, dry, dry, dry.
  assert.equal(run.model.count("next"), 6);
});

test("looks alternate between widening the report and deepening it", async () => {
  const aims: string[] = [];
  let asked = 0;
  const run = await start(
    {
      topics: ["only"],
      next: (_call, aim) => {
        aims.push(aim);
        return [`Another angle ${++asked}?`];
      },
    },
    { cycles: 5 },
  );
  await run.finished();
  assert.deepEqual(aims, ["wider", "deeper", "wider", "deeper"]);
});

test("every answer the owner might give is worked out overnight, so choosing one needs no more research", async () => {
  const run = await start(park, { cycles: 2 });
  await until(() => run.status() === "waiting", "the draft");
  const parts = run.store.subquestions(run.runId);
  assert.equal(parts.length, 2);
  assert.match(parts[1].text, /answers "Gas or electric\?" with "Gas"/);
  const searches = run.model.count("find");
  assert.equal(searches, 2);

  const [parked] = run.store.parked(run.runId);
  run.store.answerParked(parked.id, "Gas");
  await run.handle.signal("answer", { id: parked.id, answer: "Gas" });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("find"), searches);
  assert.equal(run.store.subquestions(run.runId).length, 2);
  assert.match(
    run.model.calls.findLast((call) => call.purpose === "report")?.prompt ?? "",
    /The owner decided: Gas/,
  );
  assert.match(run.store.report(run.runId, "final") ?? "", /Report number 3/);
});

test("claims that look contradictory are compared before the part is written up", async () => {
  const run = await start({ topics: ["only"], pairs: () => [[1, 2]] });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(kinds(run).sift, 1);
  assert.equal(kinds(run).compare, 1);
  assert.equal(run.store.conflicts(run.runId).length, 1);
  assert.match(
    run.store.report(run.runId, "final") ?? "",
    /### Where sources disagree\n- One says/,
  );
});

test("a page that would not load is tried once more", async () => {
  const tried = new Map<string, number>();
  const run = await start({
    topics: ["only"],
    pageText: (url) => {
      tried.set(url, (tried.get(url) ?? 0) + 1);
      // The first page refuses once; the second refuses every time.
      const refuses = url.endsWith("/a") ? tried.get(url) === 1 : true;
      return refuses ? null : `Intro. this page at ${url} states one plain fact for certain.`;
    },
  });
  await run.finished();
  assert.deepEqual(
    run.store.pages(run.runId).map((page) => page.status),
    ["read", "failed"],
  );
  assert.deepEqual([...tried.values()], [2, 2]);
  assert.equal(run.store.claims(run.runId).length, 1);
});

test("stop calls off the jobs still waiting; what was under way is kept and written up", async () => {
  const run = await start({
    topics: ["only"],
    pages: () => [1, 2, 3, 4, 5, 6].map((n) => `https://example.com/${n}`),
    delayMs: 600,
  });
  await until(() => run.model.count("read") === 6, "the pages to be opened");
  await run.handle.signal("stop");
  await run.finished();
  assert.equal(run.status(), "done");
  // The six pages were being read when the stop came. Checking their claims had not
  // started and never does.
  assert.equal(run.model.count("support"), 0);
  assert.equal(run.model.count("sift"), 0);
  assert.equal(run.model.count("write"), 1);
  assert.ok(run.store.report(run.runId, "final"));
  assert.ok(run.store.steps(run.runId).every((step) => step.status !== "failed"));
});

test("a decision changed after the night's deadline is still researched", async () => {
  const deadlineMs = Date.now() + 2500;
  const run = await start(park, { deadlineMs });
  await until(() => run.status() === "waiting", "the draft");
  await until(() => Date.now() > deadlineMs, "the deadline to pass");
  const [parked] = run.store.parked(run.runId);
  run.store.answerParked(parked.id, "Gas");
  await run.handle.signal("answer", { id: parked.id, answer: "Gas" });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("find"), 2);
  assert.equal(run.store.sections(run.runId).length, 2);
  assert.ok(run.store.claims(run.runId).length > 2);
});

test("a usage limit that says it lifts after the morning is not waited for: the run writes up what it has", async () => {
  const run = await start(
    {
      topics: ["one", "two"],
      fail: (request) =>
        request.purpose === "find" && request.prompt.includes("two")
          ? new ModelError(
              "usage-limit",
              "You’ve hit your usage limit. Upgrade, or try again at Jan 10th, 2099 10:08 AM.",
            )
          : undefined,
    },
    // A rest of the usual length would outlast the test.
    { restMs: 600_000, deadlineMs: Date.now() + 60_000 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  const steps = run.store.steps(run.runId);
  const rests = steps.filter((step) => step.kind === "rest");
  assert.equal(rests.length, 1);
  assert.match(rests[0].label, /does not lift before morning/);
  // The part that could search was researched; the other was written up with nothing.
  assert.equal(run.store.pages(run.runId).length, 2);
  assert.equal(run.store.sections(run.runId).length, 2);
  assert.ok(run.store.report(run.runId, "final"));
});

test("a usage limit that says when it lifts is waited out for exactly that long", async () => {
  let refused = false;
  const run = await start(
    {
      topics: ["only"],
      fail: (request) => {
        if (request.purpose !== "find" || refused) return undefined;
        refused = true;
        return new ModelError("usage-limit", "Usage limit reached. Try again in 1 second.");
      },
    },
    { restMs: 600_000 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.store.pages(run.runId).length, 2);
  assert.match(
    run.store.steps(run.runId).find((step) => step.kind === "rest")?.label ?? "",
    /Resting for 1 minutes/,
  );
});

test("a run stops researching once it has used its share of the account's allowance", async () => {
  // The account stood at 30% when the run began; each look further costs it 12 more.
  let asked = 0;
  let used = 30;
  const run = await start(
    {
      topics: ["only"],
      next: () => {
        used += 12;
        return [`Another angle ${++asked}?`];
      },
    },
    { cycles: 10 },
    async () => used,
  );
  await run.finished();
  assert.equal(run.status(), "done");
  // Two looks took it from 30% to 54%: past a fifth of the allowance, so no third.
  assert.equal(run.model.count("next"), 2);
  assert.equal(run.store.run(run.runId)?.stoppedEarly, "allowance");
  assert.equal(run.store.receipt(run.runId, Date.now())?.allowanceUsed, 24);
  assert.match(
    run.store.steps(run.runId).find((step) => step.kind === "rest")?.label ?? "",
    /used its share of your ChatGPT allowance/,
  );
  assert.ok(run.store.report(run.runId, "final"));
});

test("when ChatGPT does not say how much is used, the run carries on without a cap", async () => {
  const run = await start(
    { topics: ["only"], next: (call) => (call === 1 ? ["More?"] : []) },
    { cycles: 5 },
    async () => undefined,
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("report"), 2);
  assert.equal(run.store.run(run.runId)?.stoppedEarly, null);
  assert.equal(run.store.receipt(run.runId, Date.now())?.allowanceUsed, null);
});

test("what is written is checked: what does not hold up is rewritten once, then cut or left out", async () => {
  // The Proofreader passes nothing.
  const run = await start({ topics: ["only"], unbacked: () => true });
  await run.finished();
  assert.equal(run.status(), "done");
  // The section mended, the finding amended, the short answer rewritten.
  assert.equal(run.model.count("mend"), 3);
  // The section as written and as mended, the finding as written and as amended, the answer.
  assert.equal(run.model.count("proof"), 5);
  const report = run.store.report(run.runId, "final") ?? "";
  assert.match(report, /## The short answer\nAnswer rewritten \d\./);
  assert.match(report, /### About only\n\nThe research found nothing reliable on this\./);
  assert.doesNotMatch(report, /Mended section|Section number|It holds\.|## Findings/);
  assert.equal(run.store.receipt(run.runId, Date.now())?.caught, 5);
});

test("a finding that holds up once rewritten stays in the report as rewritten", async () => {
  const run = await start({
    topics: ["only"],
    unbacked: (passage) => passage === "It holds.",
    amended: "It mostly holds.",
  });
  await run.finished();
  const report = run.store.report(run.runId, "final") ?? "";
  assert.match(report, /## Findings\n- It mostly holds\. /);
  assert.match(report, /## The short answer\nReport number 1\./);
  assert.equal(run.store.receipt(run.runId, Date.now())?.caught, 1);
});

test("what holds up is left as written, with no second pass", async () => {
  const run = await start({ topics: ["only"] });
  await run.finished();
  assert.equal(run.model.count("mend"), 0);
  assert.equal(run.model.count("proof"), 3);
  assert.match(run.store.report(run.runId, "final") ?? "", /Section number 1\./);
  assert.equal(run.store.receipt(run.runId, Date.now())?.caught, 0);
});

test("a check that cannot be made leaves what was written as it is", async () => {
  const run = await start({
    topics: ["only"],
    fail: (request) =>
      request.purpose === "proof" ? new ModelError("temporary", "No answer.") : undefined,
  });
  await run.finished();
  assert.equal(run.status(), "done");
  assert.match(run.store.report(run.runId, "final") ?? "", /Section number 1\.[\s\S]*/);
  assert.match(run.store.report(run.runId, "final") ?? "", /It holds\./);
});

const asks = [{ question: "Beach or city?", options: ["Beach", "City"], assumption: "Beach" }];
const prompts = (run: Run, purpose: string) =>
  run.model.calls.filter((call) => call.purpose === purpose).map((call) => call.prompt);

test("before researching, the run works out what a full answer covers and what to ask first", async () => {
  const run = await start({ topics: ["only"], matters: ["Weather", "Costs"], asks });
  await until(() => run.status() === "waiting", "the draft");
  assert.deepEqual(
    run.store.matters(run.runId).map((matter) => [matter.text, matter.coverage]),
    [
      ["Weather", "settled"],
      ["Costs", "settled"],
    ],
  );
  const [parked] = run.store.parked(run.runId);
  assert.equal(parked.question, "Beach or city?");
  // The plan is made knowing both.
  const [plan] = prompts(run, "plan");
  // (The matters are numbered, so the Planner can say which part takes up which.)
  assert.match(plan, /1\. Weather\n2\. Costs/);
  assert.match(plan, /Beach or city\?\n {2}Not answered yet\. Assume: Beach/);
  assert.equal(kinds(run).brief, 2);
  // One draft, two matters held against it.
  assert.equal(kinds(run).cover, 2);
  const receipt = run.store.receipt(run.runId, Date.now());
  assert.equal(receipt?.matters, 2);
  assert.equal(receipt?.settled, 2);
  run.store.answerParked(parked.id, "Beach");
  await run.handle.signal("answer", { id: parked.id, answer: "Beach" });
  await run.finished();
  assert.equal(run.status(), "done");
});

test("a run that waits for the owner before planning starts on its own when they do not come", async () => {
  const run = await start(
    { topics: ["only"], matters: ["Weather"], delayMs: 20 },
    { briefMs: 1500 },
  );
  await until(() => run.status() === "asking", "the run to ask");
  assert.equal(kinds(run).plan, undefined);
  assert.ok((run.store.run(run.runId)?.askingUntilMs ?? 0) > Date.now());
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(kinds(run).plan, 1);
});

test("what the owner answers and changes before the start shapes the plan", async () => {
  const run = await start({ topics: ["only"], matters: ["Weather"], asks }, { briefMs: 60_000 });
  await until(() => run.status() === "asking", "the run to ask");
  const [parked] = run.store.parked(run.runId);
  run.store.setMatters(run.runId, ["Crowds"]);
  run.store.answerParked(parked.id, "City");
  await run.handle.signal("begin", { answers: [{ id: parked.id, answer: "City" }] });
  await run.finished();
  // Answered before the start: nothing is left to decide, and nothing to rework.
  assert.equal(run.status(), "done");
  const [plan] = prompts(run, "plan");
  assert.match(plan, /1\. Crowds/);
  assert.doesNotMatch(plan, /\d\. Weather/);
  assert.match(plan, /The owner decided: City/);
  assert.equal(run.model.count("report"), 1);
});

test("a widening look goes to the matters the findings do not settle", async () => {
  const run = await start(
    {
      topics: ["only"],
      matters: ["Weather", "Costs"],
      coverage: (matter) => (matter === "Weather" ? "missing" : "settled"),
      next: (call) => (call === 1 ? ["What is the weather like?"] : []),
    },
    { cycles: 2 },
  );
  await run.finished();
  const [wider] = prompts(run, "next");
  assert.match(wider, /do not settle/);
  assert.match(wider, /- Weather/);
  assert.doesNotMatch(wider, /- Costs/);
  assert.deepEqual(
    run.store.matters(run.runId).map((matter) => [matter.text, matter.coverage, matter.looks]),
    [
      ["Weather", "missing", 1],
      ["Costs", "settled", 0],
    ],
  );
  const receipt = run.store.receipt(run.runId, Date.now());
  assert.equal(receipt?.matters, 2);
  assert.equal(receipt?.settled, 1);
});

test("a matter looked into twice and still not settled is left alone", async () => {
  let asked = 0;
  const run = await start(
    {
      topics: ["only"],
      matters: ["Weather"],
      coverage: () => "thin",
      next: () => [`Another angle ${++asked}?`],
    },
    { cycles: 7 },
  );
  await run.finished();
  const wider = prompts(run, "next").filter((_, index) => index % 2 === 0);
  assert.equal(wider.length, 3);
  assert.match(wider[0], /- Weather/);
  assert.match(wider[1], /- Weather/);
  // The third widening look is free to go anywhere.
  assert.match(wider[2], /has not covered/);
  assert.equal(run.store.matters(run.runId)[0].looks, 2);
});

test("what the owner asked to be handed is made from the findings and put under the short answer", async () => {
  const run = await start({ topics: ["only"], askedFor: ["A plan", "A plan", " A shortlist "] });
  await run.finished();
  assert.deepEqual(run.store.run(run.runId)?.askedFor, ["A plan", "A shortlist"]);
  const made = run.model.calls.filter((call) => call.purpose === "deliver");
  assert.equal(made.length, 1);
  assert.match(made[0].prompt, /- A plan\n- A shortlist/);
  assert.match(made[0].prompt, /1\. It holds\./);
  assert.match(
    run.store.report(run.runId, "final") ?? "",
    /## The short answer\n.*\n\n## What you asked for\n### What you wanted\nDelivery number 1\.\n\n## Findings/,
  );
  // The planner and the look for what to research next are told what is to be handed over.
  const plan = run.model.calls.find((call) => call.purpose === "plan");
  assert.match(plan?.prompt ?? "", /asked to be handed:\n- A plan\n- A shortlist/);
});

test("a run whose owner asked for nothing beyond an answer makes nothing more", async () => {
  const run = await start({ topics: ["only"] });
  await run.finished();
  assert.equal(run.model.count("deliver"), 0);
  assert.doesNotMatch(run.store.report(run.runId, "final") ?? "", /What you asked for/);
});

test("what is handed over is checked: made once more if it says too much, left out if it still does", async () => {
  const once = await start({
    topics: ["only"],
    askedFor: ["A plan"],
    unbacked: (passage) => passage.includes("Delivery number 1."),
  });
  await once.finished();
  assert.equal(once.model.count("deliver"), 2);
  assert.match(
    once.model.calls.findLast((call) => call.purpose === "deliver")?.prompt ?? "",
    /It says more than the page/,
  );
  assert.match(once.store.report(once.runId, "final") ?? "", /Delivery number 2\./);

  const never = await start({
    topics: ["only"],
    askedFor: ["A plan"],
    unbacked: (passage) => passage.includes("Delivery number"),
  });
  await never.finished();
  assert.equal(never.model.count("deliver"), 2);
  assert.doesNotMatch(never.store.report(never.runId, "final") ?? "", /What you asked for/);
});

test("the findings are carried from one writing to the next, and what is carried is not checked twice", async () => {
  const run = await start(
    { topics: ["only"], next: (call) => (call === 1 ? ["A rival worth a look?"] : []) },
    { cycles: 3 },
  );
  await run.finished();
  const [first, second] = run.model.calls.filter((call) => call.purpose === "report");
  assert.match(first.prompt, /\(this is the first writing\)/);
  assert.match(
    second.prompt,
    /after the last writing, each already checked:\n- \{"text":"It holds\."/,
  );
  // The fake writer gives the same finding again: it was checked the first time only.
  const checked = run.model.calls.filter(
    (call) => call.purpose === "proof" && call.prompt.includes('"""It holds."""'),
  );
  assert.equal(checked.length, 1);
  assert.match(run.store.report(run.runId, "final") ?? "", /- It holds\./);
});

test("up to five things are asked before the start, and what is left unanswered leaves less to ask in the morning", async () => {
  const asks = [1, 2, 3, 4, 5, 6].map((n) => ({
    question: `Question ${n}?`,
    options: ["Yes", "No"],
    assumption: "Yes",
  }));
  const run = await start({
    topics: ["only"],
    asks,
    parked: [{ question: "Later?", options: ["Yes", "No"], assumption: "Yes" }],
  });
  await until(() => run.status() === "waiting", "the draft");
  assert.deepEqual(
    run.store.parked(run.runId).map((p) => p.question),
    ["Question 1?", "Question 2?", "Question 3?", "Question 4?", "Question 5?"],
  );
  for (const parked of run.store.parked(run.runId)) {
    run.store.answerParked(parked.id, "Yes");
    await run.handle.signal("answer", { id: parked.id, answer: "Yes" });
  }
  await run.finished();
});

test("questions for the owner offer only complete answers, and the plan invents nothing they did not say", async () => {
  const run = await start({
    topics: ["only"],
    matters: ["Costs"],
    asks,
    parked: [{ question: "Later?", options: ["Yes", "No"], assumption: "Yes" }],
  });
  await until(() => run.status() === "waiting", "the draft");
  for (const purpose of ["clarify", "decide"]) {
    const [prompt] = prompts(run, purpose);
    assert.match(prompt, /complete answer on its own/, purpose);
    assert.match(prompt, /can type their own answer/, purpose);
  }
  assert.match(prompts(run, "plan")[0], /Do not invent a specific the owner has not given/);
  for (const parked of run.store.parked(run.runId)) {
    run.store.answerParked(parked.id, "Yes");
    await run.handle.signal("answer", { id: parked.id, answer: "Yes" });
  }
  await run.finished();
});

test("the searcher is told to give only addresses its search returned", async () => {
  const run = await start({ topics: ["only"] });
  await until(() => run.status() === "done", "the run to finish");
  assert.match(prompts(run, "find")[0], /only addresses that your search returned/);
  await run.finished();
});

test("a rewrite of the report that keeps failing leaves the last report standing and the run done", async () => {
  let reports = 0;
  const run = await start(
    {
      topics: ["only"],
      next: (call) => (call === 1 ? ["A rival worth a look?"] : []),
      fail: (request) =>
        request.purpose === "report" && ++reports > 1
          ? new ModelError("temporary", "The model runtime is not answering.")
          : undefined,
    },
    { cycles: 10 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  const final = run.store.report(run.runId, "final");
  assert.ok(final);
  assert.equal(final, run.store.report(run.runId, "draft"));
  // The rewrite is shown as failed, and the night's looking ends there.
  const rewrite = run.store.steps(run.runId).filter((step) => step.kind === "report");
  assert.deepEqual(
    rewrite.map((step) => step.status),
    ["done", "failed"],
  );
  assert.equal(run.model.count("next"), 1);
});

test("a matter the plan leaves out gets a part of its own, so every matter is researched", async () => {
  const run = await start({
    topics: ["What does it cost?", "What does it cost to run?"],
    covers: [[1], [1]],
    matters: ["Costs", "Noise", "Upkeep"],
  });
  await run.finished();
  assert.equal(run.status(), "done");
  const parts = run.store.subquestions(run.runId).map((part) => part.text);
  assert.equal(parts.length, 4);
  assert.deepEqual(parts.slice(0, 2), ["What does it cost?", "What does it cost to run?"]);
  assert.match(parts[2], /Noise/);
  assert.match(parts[3], /Upkeep/);
  // Each added part is researched like any other.
  assert.equal(run.store.sections(run.runId).length, 4);
});

test("a plan that takes up every matter is left as the Planner made it", async () => {
  const run = await start({
    topics: ["one", "two"],
    covers: [[1, 2], [3]],
    matters: ["Costs", "Noise", "Upkeep"],
  });
  await run.finished();
  assert.equal(run.store.subquestions(run.runId).length, 2);
});

test("an empty first search gets distinct, focused follow-ups within the round budget", async () => {
  const run = await start(
    {
      topics: ["Local demand?"],
      pages: (query) => (query === "County awards?" ? ["https://example.com/award"] : []),
      gaps: () => ["local demand?", "County awards?", " COUNTY AWARDS? ", "Operator prices?"],
    },
    { rounds: 3 },
  );
  await run.finished();
  assert.equal(run.status(), "done");
  assert.equal(run.model.count("find"), 3);
  assert.equal(run.model.count("support"), 1);
  const receipt = run.store.receipt(run.runId, Date.now());
  assert.equal(receipt?.searchJobs, 3);
  assert.equal(receipt?.withoutNewPages, 2);
});

test("a fruitless recovery ends the part, and a nap stays one round", async () => {
  for (const rounds of [1, 3]) {
    const run = await start(
      {
        topics: ["Local demand?"],
        pages: () => [],
        gaps: (_, n) => [`Source ${n}?`],
      },
      { rounds },
    );
    await run.finished();
    assert.equal(run.model.count("find"), rounds === 1 ? 1 : 2);
  }
});
