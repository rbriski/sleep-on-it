import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClaim,
  findPages,
  quoteOnPage,
  readPage,
} from "../../apps/sleep-on-it/research/clerks.ts";
import type { ModelClient, ModelReply, ModelRequest } from "../../kit/model/model.ts";

const page =
  "# Heat pumps\n\nAs it transfers rather than generates heat, it is more energy-efficient than " +
  'heating by [gas boiler](/wiki/Boiler "Boiler").[\\[3\\]](#cite_note-3) The typical price ' +
  "is **$4,000** \u2013 not counting\n   installation.";

function model(text: string, pages: ModelReply["pages"] = []) {
  const calls: ModelRequest[] = [];
  const client: ModelClient = {
    async complete(request) {
      calls.push(request);
      return { text, costUsd: 0, searches: 0, pages };
    },
  };
  return { client, calls };
}

test("a quote counts as on the page despite links, footnotes, emphasis and spacing", () => {
  assert.ok(
    quoteOnPage(
      "it is more energy-efficient than heating by gas boiler. The typical price is $4,000 - not counting installation.",
      page,
    ),
  );
  assert.ok(quoteOnPage("\u201cAs it transfers rather than generates heat\u201d", page));
  assert.ok(!quoteOnPage("it is less energy-efficient than heating by gas boiler", page));
  // A few words prove nothing.
  assert.ok(!quoteOnPage("heat", page));
});

test("the reader fetches one page with the small model and keeps only what the page says", async () => {
  const reply = JSON.stringify({
    claims: [
      {
        text: "Heat pumps beat gas boilers on efficiency.",
        quote: "it is more energy-efficient than heating by gas boiler",
      },
      { text: "They cost $9,000.", quote: "The typical price is $9,000" },
    ],
  });
  const { client, calls } = model(`Here: ${reply}`, [
    { url: "https://example.com/hp", text: page },
  ]);
  const result = await readPage(client, "small", {
    question: "Which heat pump?",
    subquestion: "How efficient are they?",
    url: "https://example.com/hp",
  });
  assert.equal(result.fetched, true);
  assert.deepEqual(
    result.claims.map((claim) => [claim.text, claim.onPage]),
    [
      ["Heat pumps beat gas boilers on efficiency.", true],
      ["They cost $9,000.", false],
    ],
  );
  assert.equal(calls[0].read, true);
  assert.equal(calls[0].search, false);
  assert.equal(calls[0].size, "small");
  assert.match(calls[0].prompt, /https:\/\/example\.com\/hp/);
});

test("a page that could not be fetched gives no claims", async () => {
  const { client } = model('{"claims": [{"text": "Made up.", "quote": "Made up entirely."}]}');
  const result = await readPage(client, "small", { question: "q", subquestion: "s", url: "u" });
  assert.equal(result.fetched, false);
  assert.deepEqual(result.claims, []);
});

test("the checker answers yes or no, and anything unclear is no", async () => {
  const pair = { claim: "It costs $4,000.", quote: "The typical price is $4,000" };
  assert.equal(await checkClaim(model('{"supported": true}').client, "small", pair), true);
  assert.equal(await checkClaim(model('{"supported": false}').client, "small", pair), false);
  assert.equal(await checkClaim(model("Probably.").client, "small", pair), false);
  const { client, calls } = model('{"supported": true}');
  await checkClaim(client, "large", pair);
  assert.equal(calls[0].size, "large");
  assert.equal(calls[0].search, false);
  assert.ok(!calls[0].read);
});

test("the searcher returns distinct web addresses, at most eight", async () => {
  const pages = [
    ...Array.from({ length: 10 }, (_, i) => ({
      url: `https://example.com/${i}`,
      title: `Page ${i}`,
    })),
    { url: "https://example.com/0", title: "Again" },
    { url: "not an address", title: "Bad" },
  ];
  const { client, calls } = model(JSON.stringify({ pages }));
  const found = await findPages(client, "small", { question: "q", subquestion: "s" });
  assert.equal(found.pages.length, 8);
  assert.deepEqual(found.pages[0], { url: "https://example.com/0", title: "Page 0" });
  assert.equal(calls[0].search, true);
  assert.equal(calls[0].size, "small");
});

test("a malformed search reply is distinguishable from an empty result", async () => {
  const job = { question: "q", subquestion: "s" };
  for (const text of ["no JSON", '{"pages":[{"url":"invented"}]}']) {
    await assert.rejects(findPages(model(text).client, "small", job), /search reply/i);
  }
  const empty = await findPages(model('{"pages":[]}').client, "small", job);
  assert.deepEqual(empty.pages, []);
});

test("a quote cannot start inside a word or cut a number short", () => {
  assert.equal(quoteOnPage("eligible for this program", "Ineligible for this program."), false);
  assert.equal(quoteOnPage("The monthly fee is $12", "The monthly fee is $125."), false);
  assert.equal(
    quoteOnPage("The monthly fee is $12", "The monthly fee is $125. The monthly fee is $12."),
    true,
  );
});

test("the shared Reader keeps the sentence identifying what a quoted deadline applies to", async () => {
  const context = "The supplier must collect all empty containers.";
  const deadline = "Removal must be completed within two weeks of the request.";
  const claim = "The supplier must remove empty containers within two weeks.";
  const request = {
    question: "What is the return period?",
    subquestion: "Delivery",
    url: "https://buyer.example/terms",
  };
  async function read(text: string, quote = deadline) {
    const { client } = model(JSON.stringify({ claims: [{ text: claim, quote }] }));
    return (await readPage(client, "small", request, { url: request.url, text })).claims[0];
  }
  const before = "The hourly rate is confidential. ";
  const page =
    before +
    context +
    " " +
    deadline.replace("within two", "within\ntwo") +
    " The next section concerns insurance.";
  const result = await read(page);
  assert.equal(result.onPage, true);
  assert.ok(quoteOnPage(result.quote, page));
  assert.equal(result.quote.replace(/\s+/g, " "), `${context} ${deadline}`);
  assert.equal((await read(`${page} ${deadline}`)).quote, deadline);
  assert.equal((await read(`The price is fixed. ${deadline}`)).quote, deadline);
  assert.equal((await read(`${context}\n\n${deadline}`)).quote, deadline);
  assert.equal((await read(page, "two weeks")).onPage, false);
  assert.equal((await read(page, deadline.replace("two", "three"))).onPage, false);
});

test("a quote or its context must never span fetched pages", async () => {
  const { client } = model(
    JSON.stringify({
      claims: [
        { text: "The supplier has four days.", quote: "The supplier has four days." },
        { text: "The supplier has four days for pickup.", quote: "Pickup must happen on time." },
      ],
    }),
    [
      { url: "https://buyer.example/a", text: "The supplier has" },
      { url: "https://buyer.example/b", text: "four days." },
      { url: "https://buyer.example/c", text: "Pickup must happen on time." },
    ],
  );
  const result = await readPage(client, "small", {
    question: "Supplier terms?",
    subquestion: "Timing",
    url: "https://buyer.example/a",
  });
  assert.deepEqual(
    result.claims.map((c) => c.onPage),
    [false, true],
  );
  assert.equal(result.claims[1].quote, "Pickup must happen on time.");
});
