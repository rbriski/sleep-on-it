import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { searchPages } from "../../kit/clerks/search.ts";
import { codexSearch, searchingWith } from "../../kit/model/codex.ts";
import { type ModelClient, ModelError, type ModelRequest, retryAt } from "../../kit/model/model.ts";

const roots: string[] = [];
test("the shared Searcher skips malformed or credentialed links and counts one PDF once across page fragments", async () => {
  const pages = [
    { url: "https://[invalid", title: "Invalid" },
    { url: "https://user@buyer.example/protected.pdf", title: "Restricted" },
    { url: "https://buyer.example/public.pdf#page=5", title: "Packet" },
    { url: "https://BUYER.example/public.pdf#page=1", title: "Same packet" },
    { url: "https://buyer.example/public.pdf?revision=2", title: "Revision" },
    { url: "https://buyer.example/#/bid/2", title: "Another listing" },
    { url: "https://buyer.example/#/bid/3", title: "Distinct listing" },
  ];
  const model: ModelClient = {
    async complete() {
      return { text: JSON.stringify({ pages }), searches: 1, costUsd: 0, pages: [] };
    },
  };
  const result = await searchPages(model, {
    system: "Test",
    prompt: "Public solicitations",
    size: "small",
    limit: 4,
  });
  assert.deepEqual(
    result.pages.map((p) => p.title),
    ["Packet", "Revision", "Another listing", "Distinct listing"],
  );
});
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A folder with OpenCode's saved sign-in in it, and a searcher pointed at the fake Codex. */
function setup(access?: string, expires = Date.now() + 60_000) {
  const root = mkdtempSync(join(tmpdir(), "sleep-on-it-codex-"));
  roots.push(root);
  const signIn = join(root, "opencode-auth.json");
  if (access) {
    const openai = { type: "oauth", access, refresh: "keep-me-out", expires, accountId: "acct" };
    writeFileSync(signIn, JSON.stringify({ openai }));
  }
  const home = join(root, "codex");
  const client = codexSearch({
    command: process.execPath,
    leadingArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      fileURLToPath(new URL("../fixtures/fake-codex.ts", import.meta.url)),
    ],
    home,
    signIn,
    model: "openai/small-one",
  });
  return { client, home };
}

const request: ModelRequest = {
  purpose: "find",
  system: "Be careful.",
  prompt: "Find pages.",
  outputSchema: { type: "object" },
  search: true,
};

const fails = async (promise: Promise<unknown>, failure: string) =>
  assert.rejects(promise, (error) => {
    assert.ok(error instanceof ModelError);
    assert.equal(error.failure, failure);
    return true;
  });

test("a search runs through Codex on the sign-in the app already has", async () => {
  const { client, home } = setup("good");
  const reply = await client.complete(request);
  assert.equal(reply.text, '{"pages": [{"url": "https://example.com/a", "title": "A"}]}');
  // Opening a page is not a search.
  assert.equal(reply.searches, 2);

  const call = JSON.parse(readFileSync(join(home, "fake-call.json"), "utf8"));
  assert.ok(call.args.includes("--search"));
  const schema = call.args[call.args.indexOf("--output-schema") + 1];
  assert.deepEqual(JSON.parse(readFileSync(schema, "utf8")), request.outputSchema);
  assert.equal(call.args[call.args.indexOf("-m") + 1], "small-one");
  assert.equal(call.args[call.args.indexOf("-s") + 1], "read-only");
  assert.ok(call.args.includes("--ephemeral"));
  assert.match(call.prompt, /Be careful\.[\s\S]*Find pages\./);

  // Codex gets the short-lived token only. The one that renews the sign-in stays with
  // OpenCode, so the two can never invalidate each other's copy.
  const given = JSON.parse(readFileSync(join(home, "auth.json"), "utf8"));
  assert.equal(given.tokens.access_token, "good");
  assert.equal(given.tokens.refresh_token, "");
  assert.equal(given.tokens.account_id, "acct");
  assert.ok(!readFileSync(join(home, "auth.json"), "utf8").includes("keep-me-out"));
  assert.equal(statSync(join(home, "auth.json")).mode & 0o777, 0o600);
});

test("without a sign-in, or at the usage limit, the search says which", async () => {
  await fails(setup().client.complete(request), "not-signed-in");
  await fails(setup("limited").client.complete(request), "usage-limit");
});

test("only requests that search go to the searcher", async () => {
  const asked: string[] = [];
  const named = (name: string): ModelClient => ({
    async complete() {
      asked.push(name);
      return { text: name, costUsd: 0, searches: 0, pages: [] };
    },
  });
  const client = searchingWith(named("main"), named("searcher"));
  await client.complete(request);
  await client.complete({ ...request, search: false });
  await client.complete({ ...request, search: false, read: true });
  assert.deepEqual(asked, ["searcher", "main", "main"]);
});

test("a token past its time is waited out, for OpenCode to renew, not taken for signed out", async () => {
  const { client } = setup("good", Date.now() - 1000);
  await assert.rejects(client.complete(request), (error) => {
    assert.ok(error instanceof ModelError);
    assert.equal(error.failure, "temporary");
    return true;
  });
});

test("a usage limit's own words say when it lifts", () => {
  const now = new Date(2026, 11, 11, 10, 0).getTime();
  assert.equal(
    retryAt(
      "You’ve hit your usage limit. To continue, start a free trial of Plus today (https://chatgpt.com/explore/plus), or try again at Jan 10th, 2027 10:08 AM.",
      now,
    ),
    new Date(2027, 0, 10, 10, 8).getTime(),
  );
  assert.equal(
    retryAt("Rate limit reached. Try again in 3 hours 20 minutes.", now),
    now + 12_000_000,
  );
  assert.equal(retryAt("Try again in 45 seconds", now), now + 45_000);
  assert.equal(retryAt("You have hit your usage limit.", now), undefined);
});
