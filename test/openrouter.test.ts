import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { ModelError } from "../src/providers/model.ts";
import { keyInfo, openRouter } from "../src/providers/openrouter.ts";
import { signIn } from "../src/providers/sign-in.ts";
import { fakeOpenRouter } from "./fixtures/fake-openrouter.ts";

let server: Awaited<ReturnType<typeof fakeOpenRouter>>;
before(async () => {
  server = await fakeOpenRouter();
});
after(() => server.close());
beforeEach(() => {
  server.seen.length = 0;
  server.state.status = 200;
});

const client = () =>
  openRouter({ apiKey: "sk-or-test", model: "some/model", baseUrl: server.baseUrl });
const request = { purpose: "investigate", system: "Be careful.", prompt: "Look it up." } as const;

test("a search request sends the key, the model and the search tool, and reads the reply", async () => {
  const reply = await client().complete({ ...request, search: true });
  const [sent] = server.seen;
  assert.equal(sent.authorization, "Bearer sk-or-test");
  assert.equal(sent.body.model, "some/model");
  assert.equal(sent.body.instructions, "Be careful.");
  assert.equal(sent.body.input, "Look it up.");
  assert.equal((sent.body.tools as { type: string }[])[0].type, "openrouter:web_search");

  assert.match(reply.text, /^Found \[a page\]/);
  assert.equal(reply.costUsd, 0.0123);
  assert.equal(reply.searches, 2);
  assert.deepEqual(reply.sources, [
    { url: "https://example.com/a", title: "A page" },
    { url: "https://example.com/b", title: "B page" },
  ]);
});

test("a request without search sends no tools", async () => {
  const reply = await client().complete({ ...request, purpose: "report", search: false });
  assert.equal(server.seen[0].body.tools, undefined);
  assert.equal(reply.searches, 0);
  assert.deepEqual(reply.sources, []);
});

for (const [status, failure] of [
  [401, "not-signed-in"],
  [402, "out-of-credit"],
  [429, "temporary"],
  [503, "temporary"],
] as const) {
  test(`a ${status} reply is reported as ${failure}`, async () => {
    server.state.status = status;
    await assert.rejects(client().complete({ ...request, search: false }), (error) => {
      assert.ok(error instanceof ModelError);
      assert.equal(error.failure, failure);
      return true;
    });
  });
}

test("a server that cannot be reached is a temporary failure", async () => {
  const unreachable = openRouter({ apiKey: "k", model: "m", baseUrl: "http://127.0.0.1:1/api/v1" });
  await assert.rejects(unreachable.complete({ ...request, search: false }), (error) => {
    assert.ok(error instanceof ModelError);
    assert.equal(error.failure, "temporary");
    return true;
  });
});

test("key information gives the limit and what is left of it", async () => {
  assert.deepEqual(await keyInfo({ apiKey: "sk-or-test", baseUrl: server.baseUrl }), {
    label: "Sleep On It",
    limitUsd: 5,
    remainingUsd: 3.5,
    usedUsd: 1.5,
  });
});

/** Plays the browser: checks the sign-in address, then returns to the app's callback. */
function browser(reply: (callback: URL, state: string) => Promise<unknown>) {
  let opened: URL | undefined;
  return {
    opened: () => opened as URL,
    open: async (address: string) => {
      opened = new URL(address);
      server.state.challenge = opened.searchParams.get("code_challenge") ?? "";
      const callback = new URL(opened.searchParams.get("callback_url") ?? "");
      await reply(callback, opened.searchParams.get("state") ?? "");
    },
  };
}

test("sign-in opens OpenRouter with a spend limit and returns the key it is given", async () => {
  const visit = browser(async (callback, state) => {
    const page = await fetch(`${callback}?code=the-code&state=${state}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Sleep On It/);
  });
  const key = await signIn({
    open: visit.open,
    limitUsd: 5,
    baseUrl: server.baseUrl,
    authUrl: "https://openrouter.example/auth",
  });
  assert.equal(key, "sk-or-fake");
  const opened = visit.opened();
  assert.equal(opened.origin + opened.pathname, "https://openrouter.example/auth");
  assert.equal(opened.searchParams.get("code_challenge_method"), "S256");
  assert.equal(opened.searchParams.get("limit"), "5");
  assert.equal(opened.searchParams.get("key_label"), "Sleep On It");
  assert.match(opened.searchParams.get("callback_url") ?? "", /^http:\/\/localhost:\d+\/callback$/);
});

test("a callback with the wrong state is refused and sign-in keeps waiting", async () => {
  const visit = browser(async (callback, state) => {
    const forged = await fetch(`${callback}?code=the-code&state=not-${state}`);
    assert.equal(forged.status, 400);
    await fetch(`${callback}?code=the-code&state=${state}`);
  });
  assert.equal(
    await signIn({ open: visit.open, limitUsd: 5, baseUrl: server.baseUrl }),
    "sk-or-fake",
  );
});

test("sign-in gives up after its time limit", async () => {
  await assert.rejects(
    signIn({ open: async () => {}, limitUsd: 5, baseUrl: server.baseUrl, timeoutMs: 50 }),
    /timed out/i,
  );
});
