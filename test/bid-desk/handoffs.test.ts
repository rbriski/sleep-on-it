import assert from "node:assert/strict";
import { test } from "node:test";
import type { Search } from "../../apps/bid-desk/desk/discovery.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import type { Job } from "../../apps/bid-desk/desk/portfolio.ts";
import { exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import { exportResponse } from "../../apps/bid-desk/desk/response.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { finder } from "../../apps/bid-desk/host/discovery.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";
import { answerUpdate, draftPages, fullDraft, section } from "../../apps/bid-desk/ui/response.ts";
import { workflow } from "../../apps/bid-desk/ui/workflow.ts";
import { bids, discover, top } from "../../apps/bid-desk/ui/workspace.ts";
import type { Stack } from "../../kit/stack/stack.ts";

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

test("v1 keeps the prepared profile out of navigation and begins the sample at the listing pages", () => {
  const s = example();
  for (const demo of [true, false]) {
    const nav = top({ ...s, demo }, "workflow");
    assert.doesNotMatch(nav, /data-id="profile"|Business profile/);
    assert.match(nav, /data-id="find"/);
  }
  assert.ok(s.search && !s.search.running);
  const page = discover(s);
  assert.match(page, /Fictional/);
  assert.match(page, /Bid finder/);
  assert.match(page, /Matching clerk/);
  assert.match(page, /Collector/);
  assert.match(page, /Watch the walkthrough/);
  assert.doesNotMatch(page, /data-action="(posting|discover|lead|connect|setup|packet)"/);
  for (const j of s.jobs) {
    assert.ok(j.listing);
    assert.ok(s.search.sources?.some((r) => r.url === j.listing?.origin));
    assert.ok(s.search.leads.some((l) => l.url === j.listing?.url));
    assert.ok(page.includes(`data-action="job" data-id="${j.id}"`));
    assert.ok(page.includes(j.listing.why));
    const bid = workflow(s, j);
    assert.doesNotMatch(bid, /Replay clerks|data-action="play"/);
    assert.ok(workflow(s, j, "match").includes(j.listing.why));
  }
});

test("clerk findings have a full report, and never become draft wording or a second list of decisions", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.draft);
  const price = j.draft.sections.find((p) => p.id === "pricing");
  assert.ok(price?.findings);
  price.findings.text = "Private check of quote <Q>";
  price.findings.missing = "Ask purchasing.";
  const html = workflow(s, j, "estimating");
  const report = html.match(/<dialog id="clerk-report"[\s\S]*?<\/dialog>/)?.[0];
  assert.ok(report);
  assert.match(report, /Private check of quote &lt;Q&gt;/);
  assert.match(report, /Ask purchasing\./);
  assert.match(report, /page 5/);
  assert.match(report, /Passes to/);
  assert.match(report, /Response writer/);
  assert.doesNotMatch(html.replace(report, ""), /Private check of quote|Ask purchasing/);
  assert.doesNotMatch(report, /class="prose"|class="sheet"/);
  const copy = section(s, j, price);
  assert.match(copy, /\$64,000/);
  assert.match(copy, /data-action="clerk" data-id="estimating"/);
  assert.match(copy, /data-action="related" data-id="pricing"/);
  assert.doesNotMatch(
    copy,
    /Private check of quote|Ask purchasing|data-action="case"|See the sample wording/,
  );
  price.text = "";
  price.status = "writing";
  assert.doesNotMatch(
    draftPages(s, { ...j, writing: "r" }),
    /Private check of quote|Ask purchasing/,
  );
});

test("the workflow keeps the decision in one place even during the final review", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.draft);
  const question = j.draft.cases[0].question;
  assert.ok(j.draft.audit?.includes(question));
  const html = workflow(s, j);
  const final = html.split('<section class="final">')[1];
  assert.ok(final && !final.includes(question));
  assert.match(final, /data-action="clerk" data-id="audit"/);
  assert.ok(workflow(s, j, "audit").includes(question));
});

test("saved searches show real collection progress and retain the original listing on automatic checks", async () => {
  const db = new Ledger(":memory:");
  try {
    const sources = [
      "https://district.example/bids",
      "https://other.example/rfps",
      "https://closed.example/bids",
    ];
    db.setProfile({ ...db.profile(), business: { ...exampleBusiness, sources } });
    const read = () => db.get<Search>("search", "latest");
    const jobs: Job[] = [];
    const observed: Search[] = [];
    const capture = () => {
      const s = read();
      assert.ok(s);
      observed.push(s);
    };
    const stack = {
      engine: { client: { workflow: { start: async () => ({ result: async () => capture() }) } } },
    } as unknown as Stack;
    const url = "https://district.example/rigging.pdf";
    const search = finder(
      db,
      stack,
      async (page) => {
        capture();
        if (page === sources[2]) throw Error("private error");
        return [
          { url: `${url}#p2`, title: "Stage rigging" },
          { url: "https://elsewhere.example/rigging.pdf", title: "Stage rigging" },
        ];
      },
      () => false,
      async (j) => {
        jobs.push(j);
      },
    );
    await search(false, true);
    const result = read();
    assert.ok(result?.sources);
    assert.equal(result.running, false);
    assert.deepEqual(
      observed[0].sources?.map((p) => p.status),
      ["reading", "queued", "queued"],
    );
    assert.deepEqual(
      observed[1].sources?.map((p) => p.status),
      ["read", "reading", "queued"],
    );
    assert.deepEqual(
      result.sources.map((p) => [p.status, p.added]),
      [
        ["read", 2],
        ["read", 0],
        ["failed", 0],
      ],
    );
    assert.equal(result.leads.length, 2);
    assert.equal(result.errors.length, 1);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].listing?.url, url);
    assert.equal(jobs[0].listing?.origin, sources[0]);
    const s = { ...example(), demo: false, connected: true, jobs: [] };
    const inProgress = discover({ ...s, search: observed[1] });
    assert.match(inProgress, /district.example/);
    assert.match(inProgress, /other.example/);
    assert.doesNotMatch(inProgress, /likely matches|data-action="lead"|data-action="discover"/i);
    const page = discover({ ...s, search: result });
    assert.match(page, /closed.example/);
    assert.doesNotMatch(page, /private error/);
    assert.match(page, /data-action="lead"/);
    // Old searches have no source counts. Do not fabricate any from today's profile.
    const legacy = discover({
      ...s,
      search: { id: "old", at: now, running: false, errors: [], leads: result.leads },
    });
    assert.ok(legacy.includes(result.leads[0].title));
    assert.doesNotMatch(legacy, /3 pages read|3 pages checked/);
  } finally {
    db.close();
  }
});

test("the recommendation never preselects unconfirmed facts or calls an open bid reviewed", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.brief && j.draft);
  const bid = workflow(s, j);
  const branches = [...bid.matchAll(/<button [^>]*data-action="branch"[^>]*>/g)];
  assert.equal(branches.length, 2);
  for (const [button] of branches) assert.doesNotMatch(button, /primary|selected/);
  const walk = workflow(s, j, "", j.draft.cases[2].question);
  assert.ok(walk.includes(j.brief.recommendation.action));
  assert.ok(!walk.includes(j.brief.recommendation.reason));
  assert.match(walk, /Bid recommendation/);
  assert.ok(j.brief.events[0].when < s.now);
  assert.match(bids(s), /12 open decisions/);
  assert.doesNotMatch(bids(s), />Reviewed</);
});

test("a single unranked title is labelled and the count stays singular", () => {
  const s = example();
  assert.ok(s.search);
  const lead = { ...s.search.leads[0], assessed: false };
  const page = discover({
    ...s,
    demo: false,
    connected: true,
    search: { ...s.search, leads: [lead] },
  });
  assert.match(page, /1 likely match\b/i);
  assert.doesNotMatch(page, /1 listings|1 likely matches/i);
  assert.match(page, /Title only/);
});

test("the response retains independent citations even when the specialist has a different source", () => {
  const s = example(),
    j = s.jobs[0];
  const part = j.draft?.sections.find((p) => p.id === "pricing");
  assert.ok(part?.findings && j.draft);
  const change = j.draft.basis.evidence.findIndex((e) => e.text.startsWith("Change")) + 1;
  const scope = j.draft.basis.evidence.findIndex((e) => e.text.startsWith("Scope")) + 1;
  part.sources = [scope];
  part.findings.sources = [change];
  const view = section(s, j, part);
  assert.match(view, /page 2/);
  assert.doesNotMatch(view, /Delete “Owner/);
  assert.match(workflow(s, j, "estimating"), /Delete “Owner/);
});

test("the walkthrough reveals results in order and keeps its sample decisions out of unfinished pages", () => {
  const s = example(),
    j = s.jobs[0];
  const start = workflow(s, j, "", "", 0);
  assert.match(start, /cedarvalley\.example\/purchasing\/bids/);
  assert.match(start, /Bid PDF/);
  for (let frame = 0; frame < 6; frame++) {
    const preview = workflow(s, j, "", "", frame);
    assert.doesNotMatch(preview, /data-action="related"|data-action="branch"/);
  }
  const preview = workflow(s, j, "scope", "", 3);
  assert.doesNotMatch(preview, /data-action="focusCase"/);
  assert.match(workflow(s, j), /data-action="related"/);
  const active = workflow(s, { ...j, pending: "checking" });
  assert.equal(active.match(/data-id="files"/g)?.length, 1);
  assert.match(active, /Stop check/);
});

test("a long handoff emphasizes the selected decision and avoids listing the same confirmations twice", () => {
  const s = example(),
    j = s.jobs.find((j) => j.id === "sample-2");
  const q = j?.draft?.cases.at(-1);
  assert.ok(j && q);
  const view = workflow(s, j, "scope", q.question);
  const dialog = view.match(/<dialog id="clerk-report"[\s\S]*?<\/dialog>/)?.[0];
  assert.ok(dialog);
  assert.doesNotMatch(dialog, /and controls compatibility and lift access/);
  assert.equal(dialog.match(/>Test records</g)?.length, 1);
  assert.match(dialog, /9 open decisions/);
  assert.match(dialog, /All decisions/);
});

test("title-only matches and interrupted searches never claim a completed profile comparison", () => {
  const s = example();
  assert.ok(s.search);
  const search = { ...s.search, leads: [{ ...s.search.leads[0], assessed: false }] };
  const page = discover({ ...s, demo: false, connected: true, search });
  assert.doesNotMatch(page, /By work, region and role/);
  const interrupted = {
    ...search,
    phase: "pages" as const,
    errors: ["Search interrupted. Run it again."],
    sources: [{ url: "https://district.example/bids", status: "reading" as const, added: 0 }],
  };
  const saved = discover({ ...s, demo: false, connected: true, search: interrupted });
  assert.doesNotMatch(saved, /Reading listings…|Comparing listings…|By work, region and role/);
  assert.match(saved, /Interrupted/i);
});

test("the full draft preserves independent review notes without copying the decision queue", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.draft);
  const html = fullDraft(j);
  assert.match(html, /Sign the bid form before submission/);
  assert.match(html, /open decisions affecting Pricing/);
  const saved = exportResponse(j.draft);
  for (const c of j.draft.cases) {
    assert.ok(!html.includes(c.question));
    assert.equal(saved.split(c.question).length, 2);
  }
});

test("the section view aligns every line of a quote including items past the card limit", () => {
  const s = example(),
    j = s.jobs[0];
  const price = j.draft?.sections.find((p) => p.id === "pricing");
  assert.ok(price);
  const rows = Array.from({ length: 8 }, (_, i) => `Lot <${i}>  ${i + 1} units  $${i + 1}00`);
  const html = section(s, j, { ...price, text: rows.join("\n") });
  assert.match(html, /Lot &lt;7&gt;<\/span><b>8 units · \$800/);
  assert.equal(html.match(/class="doc-row"/g)?.length, 8);
  assert.doesNotMatch(html, /Lot <7>/);
});

test("an open section tracks the writer until it becomes editable", () => {
  const s = example(),
    j = s.jobs[0];
  const p = j.draft?.sections.find((p) => p.id === "pricing");
  assert.ok(p?.findings);
  for (const status of ["waiting", "writing", "checking"] as const) {
    const active = section(s, { ...j, writing: "draft-r" }, { ...p, status });
    assert.match(active, /data-updating="pricing"/);
    assert.doesNotMatch(active, /data-action="edit"/);
  }
  const finished = section(s, j, p);
  assert.doesNotMatch(finished, /data-updating=/);
  assert.match(finished, /data-action="edit"/);
});

test("live decisions stay preliminary while the analyst works and draft actions wait for copy", () => {
  const s = { ...example(), demo: false, connected: true };
  const j = s.jobs[0];
  assert.ok(j.draft && j.brief && j.listing);
  j.brief.solicitation.number = "Not stated; the solicitation is identified as Website RFP.";
  j.brief.sites = [];
  j.listing.match = "Review";
  j.writing = "active";
  j.draft.comments = [];
  j.draft.sections = j.draft.sections.map((p) => ({ ...p, text: "", status: "waiting" }));
  const loading = workflow(s, j);
  assert.doesNotMatch(loading, /Not stated;|Read full draft|Ask the analyst|Export draft/);
  assert.match(loading, /Fit uncertain/);
  assert.match(loading, /Preliminary recommendation/);
  assert.match(loading, /Clerks are still checking/);
  j.draft.sections[0].text = "Initial wording.";
  assert.match(workflow(s, j), /Read full draft/);
  j.writing = undefined;
  assert.doesNotMatch(workflow(s, j), /Preliminary recommendation/);
  assert.match(workflow(s, j), /Ask a follow-up/);
});
test("only an interrupted follow-up on the current draft offers a direct retry", () => {
  const s = { ...example(), demo: false, connected: true };
  const j = s.jobs[0];
  assert.ok(j.draft);
  j.draft.comments = [
    { question: "Earlier packet?", answer: "", earlier: true, sources: [] },
    { question: "Current price?", answer: "The approved rate.", sources: [] },
    { question: "Does this cover freight?", answer: "", sources: [], run: "r" },
  ];
  const html = workflow(s, j);
  assert.equal(html.match(/data-action="retryDiscussion"/g)?.length, 1);
  assert.match(html, /data-action="retryDiscussion" data-id="2"[^>]*>Retry question/);
  assert.doesNotMatch(workflow({ ...s, connected: false }, j), /retryDiscussion/);
  j.writing = "r";
  assert.match(workflow(s, j), /Revisiting the evidence/);
  assert.doesNotMatch(workflow(s, j), /retryDiscussion/);
});
test("a non-answer is never offered as a one-click confirmation", () => {
  const s = example(),
    j = s.jobs[0];
  assert.ok(j.draft);
  const c = j.draft.cases[0];
  const answer = c.options[0].answer;
  c.options.unshift(
    { answer: "Requirements remain unverified", effect: "Verify later." },
    { answer: "Not sure yet", effect: "Check." },
  );
  const contents = workflow(s, j, "", c.question);
  assert.doesNotMatch(contents, /Requirements remain unverified|Not sure yet/);
  assert.ok(contents.includes(answer));
  assert.match(contents, /Next decision/);
});
test("while the Reader works the progress message names the next clerk", () => {
  const s = { ...example(), demo: false },
    j = s.jobs[0];
  j.pending = "reading";
  j.activity = { read: { running: 1, done: 0, failed: 0, label: "Opening page 2" } };
  const contents = workflow(s, j);
  assert.match(contents, /Opening page 2/);
  assert.match(contents, /Next[^<]*Checker/);
});

test("answer feedback survives clerk updates and distinguishes a draft from a verified response", () => {
  const s = { ...example(), demo: false },
    j = s.jobs[0];
  assert.ok(j.draft);
  const titles = ["Pricing", "Schedule"];
  const actual = { ...j, profileVersion: s.settings.revision };
  assert.equal(
    answerUpdate(s, { ...actual, writing: "run", refreshDraft: true }, titles),
    "Answer saved · Queued for recheck · Pricing · Schedule",
  );
  assert.equal(
    answerUpdate(s, { ...actual, writing: "run" }, titles),
    "Answer saved · Rechecking · Pricing · Schedule",
  );
  assert.equal(
    answerUpdate(s, { ...actual, draftError: "Paused" }, titles),
    "Answer saved · Awaiting a recheck · Pricing · Schedule",
  );
  assert.equal(answerUpdate(s, actual, titles), "Answer saved · Rechecked · Pricing · Schedule");
  assert.equal(
    answerUpdate({ ...s, demo: true }, actual, titles),
    "Answer saved · Revised · Pricing · Schedule",
  );
  const draft = {
    ...j.draft,
    sections: j.draft.sections.map((p, i) => ({
      ...p,
      status: "blocked" as const,
      text: i === 1 ? " " : p.text,
    })),
  };
  assert.match(draftPages(s, { ...actual, draft }), /5 drafted · 0 of 6 sections verified/);
});

test("automatic checks keep paired PDFs together within the three-file limit", async () => {
  const db = new Ledger(":memory:");
  try {
    const board = "https://public.example/bids";
    db.setProfile({ ...db.profile(), business: { ...exampleBusiness, sources: [board] } });
    const stack = {
      engine: { client: { workflow: { start: async () => ({ result: async () => {} }) } } },
    } as unknown as Stack;
    const jobs: Job[] = [];
    const search = finder(
      db,
      stack,
      async () =>
        ["High school", "Town hall"].flatMap((site, n) => [
          { title: `${site} stage rigging 2027 - Legal Notice`, url: `${board}/${n}/notice.pdf` },
          { title: `${site} stage rigging 2027 - Bid Documents`, url: `${board}/${n}/bid.pdf` },
        ]),
      () => false,
      async (j) => {
        jobs.push(j);
      },
    );
    await search(false, true);
    assert.equal(jobs.length, 1);
    assert.deepEqual(
      jobs[0].documents.map((d) => d.url),
      [`${board}/0/bid.pdf`, `${board}/0/notice.pdf`],
    );
    const s = {
      ...example(),
      jobs: [],
      demo: false,
      connected: true,
      configured: true,
      search: db.get<Search>("search", "latest"),
    };
    const html = discover(s);
    assert.match(html, /2 likely matches/);
    assert.match(html, /Check 2 PDFs/);
    assert.match(html, /Legal Notice/);
  } finally {
    db.close();
  }
});

test("a multi-file check shows real progress without declaring intermediate batches finished", () => {
  const s = { ...example(), demo: false },
    j = s.jobs[0];
  j.pending = "long";
  j.brief = undefined;
  j.activity = {
    screen: { running: 0, done: 26, failed: 0, label: "" },
    read: { running: 5, done: 44, failed: 0, label: "Reading the qualifications on page 9" },
    check: { running: 0, done: 72, failed: 0, label: "" },
  };
  j.totals = { pages: 29, readable: 29, sorted: 13, claims: 163, supported: 54, rejected: 18 };
  const html = workflow(s, j);
  assert.match(html, /13 of 29 pages sorted/);
  assert.match(html, /72 of 163 claims checked/);
  assert.match(html, /Reading the qualifications on page 9/);
  assert.doesNotMatch(html, /node done[^>]*><button[^>]*data-id="(?:screen|check)"/);
});

test("a busy board keeps matched packets visible and groups the remaining leads for review", () => {
  const s = { ...example(), demo: false };
  assert.ok(s.search);
  const lead = s.search.leads[0];
  const others = Array.from({ length: 9 }, (_, n) => ({
    ...lead,
    url: `https://buyer.example/${n}.pdf`,
    title: `Other opportunity ${n}`,
    match: "Review" as const,
  }));
  const page = discover({
    ...s,
    search: { ...s.search, leads: [{ ...lead, match: "Likely" }, ...others] },
  });
  assert.match(page, /9 other listings for review/);
  assert.ok(page.indexOf(lead.title) < page.indexOf("9 other listings for review"));
  assert.ok(page.indexOf("9 other listings for review") < page.indexOf(others[8].title));
  const undecided = discover({ ...s, search: { ...s.search, leads: others } });
  assert.doesNotMatch(undecided, /other listings for review/);
  assert.ok(undecided.includes(others[8].title));
});

test("multi-site draft previews keep long labels readable and blockers visible after four decisions become three", () => {
  const s = { ...example(), demo: false };
  const j = s.jobs[0];
  assert.ok(j.draft && j.brief);
  const price = j.draft.sections.find((p) => p.id === "pricing");
  assert.ok(price);
  price.manual = false;
  price.text =
    "Project design and implementation  Preliminary fixed fee, covering the website and the third party hosting integration.\nRate  $145/hr";
  j.brief.sites = ["North", "East", "South"].map((name) => ({ name, claimIds: [] }));
  j.draft.cases = j.draft.cases
    .slice(0, 3)
    .map((q, i) => ({ ...q, level: i === 0 ? "blocking" : "important" }));
  let html = workflow(s, j);
  assert.match(html, /1 blocking/);
  assert.match(html, /data-action="section" data-id="pricing"[\s\S]*?\/ 3 sites/);
  assert.match(html, /class="doc-row narrative"><span>Project design/);
  assert.match(html, /class="doc-row"><span>Rate/);
  assert.doesNotMatch(html, /\/ North</);
  j.draft.cases = j.draft.cases.slice(0, 1);
  html = workflow(s, j);
  assert.match(html, /1 blocking/);
});

test("a future service milestone does not hide a passed application deadline in the bids list", () => {
  const s = { ...example(), demo: false };
  const j = s.jobs[0];
  assert.ok(j.brief);
  j.brief.events = [
    { ...j.brief.events[0], name: "Applications due", when: "2026-08-14 15:00", zone: "EST" },
  ];
  j.event = { ...j.brief.events[0], name: "Remove snow stakes", when: "2027-05-01" };
  const html = bids({ ...s, jobs: [j] });
  assert.match(html, /Deadline passed · Aug 14, 2026, 3:00 PM EST/);
  assert.doesNotMatch(html, /Remove snow stakes/);
});

test("a posting deadline stays on the listing without displacing the project name and progress", () => {
  const s = { ...example(), demo: false },
    j = s.jobs[0];
  assert.ok(j.listing && s.search);
  const name = "2027 Lighting and stage equipment supply contract";
  const title = `BIDS ACCEPTED UNTIL 11 AM ON 12/22/26 for ${name}`;
  j.title = title;
  j.listing = { ...j.listing, title };
  j.pending = "r";
  const view = workflow(s, j);
  assert.match(view, /<h1>2027 Lighting and stage equipment supply contract<\/h1>/);
  const listing = discover({ ...s, search: { ...s.search, leads: [j.listing] } });
  assert.ok(listing.includes(title));
  assert.doesNotMatch(listing, /0 bids checked/);
  j.title = "Our school bid";
  assert.match(workflow(s, j), /<h1>Our school bid<\/h1>/);
});

test("proposing a start date cannot silently confirm the buyer's approval", () => {
  const s = { ...example(), demo: false, connected: true },
    j = s.jobs[0];
  assert.ok(j.draft);
  const q = j.draft.cases[0];
  q.primary = true;
  q.question = "Make a March start a condition of the offer?";
  const action = {
    answer: "Propose March subject to buyer approval",
    effect: "Condition the start.",
  };
  q.options = [
    "DTID accepts March commencement.",
    "DTID requires February commencement.",
    "The buyer has confirmed March.",
    "Yes",
    "No",
  ].map((answer) => ({ answer, effect: "Review delivery." }));
  const panel = () =>
    workflow(s, j, "", q.question).split('id="decisions"')[1].split("</section>")[0];
  assert.doesNotMatch(panel(), /data-action="branch"|DTID accepts|DTID requires/);
  assert.match(panel(), /Record answer/);
  q.options.push(action);
  assert.match(panel(), /data-action="branch".+Propose March/);
  q.opinion = undefined;
  assert.doesNotMatch(panel(), /data-action="branch"/);
});

test("a preliminary decision presents the question once while the analyst considers it", () => {
  const s = { ...example(), demo: false, connected: true };
  const j = s.jobs[0];
  assert.ok(j.draft);
  const q = j.draft.cases[0];
  q.question = "Which products will you offer and stand behind?";
  q.title = q.question;
  q.opinion = undefined;
  j.writing = "review";
  const panel = workflow(s, j, "", q.question).split('class="callout')[1].split("</section>")[0];
  assert.match(panel, /analyst is weighing alternatives/);
  // Button data IDs carry the full question for lookup, independently of its label.
  const text = panel.replace(/<[^>]*>/g, "");
  assert.equal(text.split(q.question).length - 1, 1);
  for (const action of ["copyCase", "answer", "nextCase"])
    assert.ok(panel.includes(`data-action="${action}" data-id="${q.question}"`));
  assert.match(panel, /Record answer/);
});

test("saved incomplete rates need an actual answer before the writer can use them", () => {
  const s = { ...example(), demo: false, connected: true },
    j = s.jobs[0];
  assert.ok(j.draft);
  const q = j.draft.cases[0];
  q.options = [
    "Authorize email [], text [], overages []",
    "Authorize revised fixed fee [amount]",
    "Include $___ per month",
    "Offer $X per unit",
    "Price TBD",
    "Accept {price} for the build",
  ].map((answer) => ({ answer, effect: "Set the rate." }));
  const panel = () =>
    workflow(s, j, "", q.question).split('id="decisions"')[1].split("</section>")[0];
  assert.match(panel(), /Record answer/);
  assert.doesNotMatch(panel(), /data-action="branch"|Authorize email|revised fixed fee/);
  q.options.push({ answer: "Keep the approved $125 hourly rate", effect: "Use that rate." });
  assert.equal(panel().match(/data-action="branch"/g)?.length, 1);
  assert.match(panel(), /Keep the approved \$125 hourly rate/);
});
