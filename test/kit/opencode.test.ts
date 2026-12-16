import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { availablePort } from "../../kit/engine/ports.ts";
import { ModelError } from "../../kit/model/model.ts";
import {
  isConnected,
  openCode,
  openCodeService,
  planOf,
  signIn,
  signOut,
  waitForOpenCode,
} from "../../kit/model/opencode.ts";

const children: ChildProcess[] = [];
const roots: string[] = [];
after(() => {
  for (const child of children) child.kill("SIGKILL");
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Starts the fake OpenCode the same way the app starts the real one. */
async function start(
  options: { signedIn?: boolean; limitFirst?: number; refuseModel?: string; slowMs?: number } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "sleep-on-it-opencode-"));
  roots.push(root);
  const { server, service } = openCodeService({
    command: process.execPath,
    leadingArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      fileURLToPath(new URL("../fixtures/fake-opencode.ts", import.meta.url)),
    ],
    root,
    port: await availablePort(),
    password: "secret",
  });
  if (options.signedIn) {
    mkdirSync(join(root, "data", "opencode"), { recursive: true });
    writeFileSync(join(root, "data", "opencode", "auth.json"), "{}");
  }
  writeFileSync(join(root, "data", "fake.json"), JSON.stringify(options));
  children.push(spawn(service.command, service.args, { env: service.env, cwd: service.cwd }));
  await waitForOpenCode(server);
  const calls = () =>
    readFileSync(join(root, "data", "fake-calls.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { route: string; body: Record<string, unknown> });
  return { server, service, calls };
}

const request = { purpose: "find", system: "Be careful.", prompt: "Look it up." } as const;

test("OpenCode is started shut in its own folder, allowed only to read web pages it is given", async () => {
  const { service, server } = await start();
  assert.deepEqual(service.args.slice(-6), [
    "serve",
    "--pure",
    "--hostname",
    "127.0.0.1",
    "--port",
    new URL(server.url).port,
  ]);
  const config = JSON.parse(service.env.OPENCODE_CONFIG_CONTENT);
  assert.deepEqual(config.permission, { "*": "deny" });
  assert.deepEqual(config.agent.thinker.permission, { "*": "deny" });
  assert.deepEqual(config.agent.reader.permission, { "*": "deny", webfetch: "allow" });
  // Its own web search is a free shared service; searches go through Codex instead.
  assert.equal(config.agent.researcher, undefined);
  assert.ok(!("OPENCODE_ENABLE_EXA" in service.env));
  assert.deepEqual(config.enabled_providers, ["openai"]);
  assert.ok(service.env.XDG_DATA_HOME.startsWith(join(server.directory, "..")));
});

test("a writing step uses the agent with no tools", async () => {
  const { server, calls } = await start({ signedIn: true });
  const reply = await openCode({ server, model: "openai/m" }).complete({
    ...request,
    purpose: "report",
    search: false,
  });
  assert.match(reply.text, /It depends/);
  assert.equal(reply.searches, 0);
  assert.equal(
    calls().find((call) => call.route.startsWith("POST") && call.route.endsWith("/message"))?.body
      .agent,
    "thinker",
  );
});

const fails = async (promise: Promise<unknown>, failure: string) =>
  assert.rejects(promise, (error) => {
    assert.ok(error instanceof ModelError);
    assert.equal(error.failure, failure);
    return true;
  });

test("a usage limit, a missing sign-in and a dead runtime are told apart", async () => {
  const limited = await start({ signedIn: true, limitFirst: 1 });
  const client = openCode({ server: limited.server, model: "openai/m" });
  await fails(client.complete({ ...request, search: false }), "usage-limit");
  assert.ok((await client.complete({ ...request, search: false })).text);

  const signedOut = await start();
  await fails(
    openCode({ server: signedOut.server, model: "openai/m" }).complete({
      ...request,
      search: false,
    }),
    "not-signed-in",
  );

  const dead = { url: "http://127.0.0.1:1", password: "x", directory: "/tmp" };
  await fails(
    openCode({ server: dead, model: "openai/m" }).complete({ ...request, search: false }),
    "temporary",
  );
});

test("signing in opens the ChatGPT page and leaves the account connected; signing out undoes it", async () => {
  const { server } = await start();
  assert.equal(await isConnected(server), false);
  let opened = "";
  await signIn(server, (address) => {
    opened = address;
  });
  assert.equal(opened, "https://auth.example/chatgpt");
  assert.equal(await isConnected(server), true);
  await signOut(server);
  assert.equal(await isConnected(server), false);
});

test("a sign-in made while OpenCode is running is not used until it is restarted", async () => {
  const { server } = await start();
  await signIn(server, () => {});
  assert.equal(await isConnected(server), true);
  await assert.rejects(
    openCode({ server, model: "openai/gpt-6.1-sol" }).complete({
      purpose: "plan",
      system: "s",
      prompt: "p",
      search: false,
    }),
    (error: unknown) =>
      error instanceof ModelError &&
      error.failure === "temporary" &&
      /refused a request \(500\): Unexpected server error/.test(error.message),
  );
});

test("an account refused the usual model is served by the smaller one from then on", async () => {
  const { server, calls } = await start({ signedIn: true, refuseModel: "big" });
  const client = openCode({ server, model: "openai/big", fallback: "openai/small" });
  assert.ok((await client.complete({ ...request, search: false })).text);
  assert.ok((await client.complete({ ...request, search: false })).text);
  const asked = calls()
    .filter((call) => call.route.startsWith("POST") && call.route.endsWith("/message"))
    .map((call) => (call.body.model as { modelID: string }).modelID);
  assert.deepEqual(asked, ["big", "small", "small"]);

  // With no smaller model to turn to, the refusal is reported.
  const only = openCode({ server, model: "openai/big" });
  await fails(only.complete({ ...request, search: false }), "temporary");
});

test("a reading step hands back the page it was shown, and the conversation is removed", async () => {
  const { server, calls } = await start({ signedIn: true });
  const reply = await openCode({ server, model: "openai/m" }).complete({
    ...request,
    purpose: "read",
    search: false,
    read: true,
  });
  assert.deepEqual(reply.pages, [{ url: "https://example.com/a", text: "The page says so." }]);
  assert.equal(reply.searches, 0);
  const sent = calls().find(
    (call) => call.route.startsWith("POST") && call.route.endsWith("/message"),
  );
  assert.equal(sent?.body.agent, "reader");
  assert.equal(sent?.body.system, "Be careful.");
  assert.deepEqual(sent?.body.model, { providerID: "openai", modelID: "m" });
  assert.ok(
    calls().some((call) => call.route.startsWith("DELETE /session/")),
    "the conversation is removed",
  );
});

test("a small job goes to the smaller model when there is one", async () => {
  const { server, calls } = await start({ signedIn: true });
  const client = openCode({ server, model: "openai/big", small: "openai/small" });
  await client.complete({ ...request, search: false, size: "small" });
  await client.complete({ ...request, search: false, size: "large" });
  await client.complete({ ...request, search: false });
  await openCode({ server, model: "openai/big" }).complete({
    ...request,
    search: false,
    size: "small",
  });
  const asked = calls()
    .filter((call) => call.route.startsWith("POST") && call.route.endsWith("/message"))
    .map((call) => (call.body.model as { modelID: string }).modelID);
  assert.deepEqual(asked, ["small", "big", "big", "big"]);
});

test("the saved sign-in says which plan the account is on, and nothing else is taken from it", () => {
  const root = mkdtempSync(join(tmpdir(), "sleep-on-it-plan-"));
  try {
    const token = (plan: unknown) =>
      `h.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_plan_type: plan } })).toString("base64url")}.s`;
    const file = join(root, "auth.json");
    const save = (access: string) => writeFileSync(file, JSON.stringify({ openai: { access } }));
    save(token("free"));
    assert.equal(planOf(file), "free");
    save(token("pro"));
    assert.equal(planOf(file), "pro");
    save("not-a-token");
    assert.equal(planOf(file), undefined);
    assert.equal(planOf(join(root, "missing.json")), undefined);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a job may be given longer than usual to answer, and is cut off when that runs out", async () => {
  const { server } = await start({ signedIn: true, slowMs: 600 });
  const model = openCode({ server, model: "openai/m" });
  const ask = { ...request, purpose: "report", search: false };
  await fails(model.complete({ ...ask, longestMs: 150 }), "temporary");
  const reply = await model.complete({ ...ask, longestMs: 5_000 });
  assert.match(reply.text, /It depends/);
});
