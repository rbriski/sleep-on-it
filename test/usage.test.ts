import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { allowance } from "../src/providers/usage.ts";

/** A stand-in for ChatGPT's usage address, and a saved sign-in to ask it with. */
async function setup(
  reply: (headers: Record<string, unknown>) => { status?: number; body: unknown },
) {
  const root = mkdtempSync(join(tmpdir(), "sleep-on-it-usage-"));
  const signIn = join(root, "auth.json");
  writeFileSync(signIn, JSON.stringify({ openai: { access: "good", accountId: "acct" } }));
  const server = createServer((request, response) => {
    const { status = 200, body } = reply(request.headers);
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/usage`,
    signIn,
    close() {
      server.close();
      rmSync(root, { recursive: true });
    },
  };
}

test("ChatGPT's own figures say how much of the allowance is used and when it resets", async () => {
  let seen: Record<string, unknown> = {};
  const it = await setup((headers) => {
    seen = headers;
    return {
      body: {
        plan_type: "pro",
        rate_limit: { primary_window: { used_percent: 4, reset_at: 1797520623 } },
      },
    };
  });
  try {
    assert.deepEqual(await allowance(it.url, it.signIn), {
      usedPercent: 4,
      resetAtMs: 1797520623000,
    });
    assert.equal(seen.authorization, "Bearer good");
    assert.equal(seen["chatgpt-account-id"], "acct");
  } finally {
    it.close();
  }
});

test("a refusal, a changed shape or a missing sign-in is taken as not knowing", async () => {
  const refused = await setup(() => ({ status: 403, body: {} }));
  const changed = await setup(() => ({ body: { usage: "lots" } }));
  try {
    assert.equal(await allowance(refused.url, refused.signIn), undefined);
    assert.equal(await allowance(changed.url, changed.signIn), undefined);
    assert.equal(await allowance(changed.url, join(tmpdir(), "no-such-sign-in.json")), undefined);
    assert.equal(await allowance("http://127.0.0.1:1/usage", changed.signIn), undefined);
  } finally {
    refused.close();
    changed.close();
  }
});

test("with a short window and a long one, the long one is the allowance", async () => {
  const it = await setup(() => ({
    body: {
      rate_limit: {
        primary_window: { used_percent: 80, reset_at: 1797000000, limit_window_seconds: 18000 },
        secondary_window: { used_percent: 12, reset_at: 1797520623, limit_window_seconds: 604800 },
      },
    },
  }));
  try {
    assert.deepEqual(await allowance(it.url, it.signIn), {
      usedPercent: 12,
      resetAtMs: 1797520623000,
    });
  } finally {
    it.close();
  }
});
