import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { EngineBusyError, startEngine } from "../../kit/engine/engine.ts";
import { engineOptions } from "../fixtures/engine-options.ts";

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sleep-on-it-engine-"));
  const marks = join(root, "marks");
  await mkdir(marks);
  return { dataDir: join(root, "data"), marks, remove: () => rm(root, { recursive: true }) };
}

async function until(condition: () => boolean, what: string, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("a run finishes after the server and the worker are killed mid-run", async () => {
  const { dataDir, marks, remove } = await workspace();
  const engine = await startEngine(engineOptions(dataDir));
  try {
    const handle = await engine.client.workflow.start("toy", {
      taskQueue: "toy",
      workflowId: "toy",
      args: [marks],
    });
    await until(() => existsSync(join(marks, "first")), "the first step");
    const before = engine.pids();
    process.kill(before.worker, "SIGKILL");
    process.kill(before.server, "SIGKILL");

    assert.equal(await handle.result(), "done");
    assert.ok(existsSync(join(marks, "second")));
    const after = engine.pids();
    assert.notEqual(after.server, before.server);
    assert.notEqual(after.worker, before.worker);
  } finally {
    await engine.stop();
    await remove();
  }
});

test("a new engine clears the processes a killed app left behind and finishes its run", async () => {
  const { dataDir, marks, remove } = await workspace();
  const parent = spawn(
    process.execPath,
    [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      fileURLToPath(new URL("../fixtures/engine-parent.ts", import.meta.url)),
      dataDir,
      marks,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let engine: Awaited<ReturnType<typeof startEngine>> | undefined;
  try {
    const [line] = (await once(parent.stdout, "data")) as [Buffer];
    const left = JSON.parse(line.toString()) as { server: number; worker: number };
    await until(() => existsSync(join(marks, "first")), "the first step");
    parent.kill("SIGKILL");
    await once(parent, "exit");
    assert.ok(alive(left.server), "the server outlives the killed app");

    engine = await startEngine(engineOptions(dataDir));
    assert.ok(!alive(left.server), "the old server is gone");
    assert.ok(!alive(left.worker), "the old worker is gone");
    assert.equal(await engine.client.workflow.getHandle("toy").result(), "done");
    assert.ok(existsSync(join(marks, "second")));
  } finally {
    parent.kill("SIGKILL");
    await engine?.stop();
    await remove();
  }
});

test("a second engine on the same data folder is refused", async () => {
  const { dataDir, remove } = await workspace();
  const engine = await startEngine(engineOptions(dataDir));
  try {
    await assert.rejects(startEngine(engineOptions(dataDir)), EngineBusyError);
  } finally {
    await engine.stop();
    await remove();
  }
});

const sleeper = (seconds: number) => ({
  name: "sleeper",
  command: "/bin/sleep",
  args: [String(seconds)],
});

test("stop ends every process, including an extra service", async () => {
  const { dataDir, remove } = await workspace();
  const engine = await startEngine({ ...engineOptions(dataDir), services: [sleeper(3601)] });
  const pids = engine.pids();
  assert.ok(alive(pids.services.sleeper));
  await engine.stop();
  await remove();
  assert.ok(!alive(pids.server));
  assert.ok(!alive(pids.worker));
  assert.ok(!alive(pids.services.sleeper));
});

test("an extra service is started again when it dies", async () => {
  const { dataDir, remove } = await workspace();
  const engine = await startEngine({ ...engineOptions(dataDir), services: [sleeper(3602)] });
  try {
    const first = engine.pids().services.sleeper;
    process.kill(first, "SIGKILL");
    await until(() => {
      const now = engine.pids().services.sleeper;
      return now !== first && alive(now);
    }, "the service to restart");
  } finally {
    await engine.stop();
    await remove();
  }
});

test("a service can be restarted on request", async () => {
  const { dataDir, remove } = await workspace();
  const engine = await startEngine({ ...engineOptions(dataDir), services: [sleeper(3603)] });
  try {
    const first = engine.pids().services.sleeper;
    await engine.restart("sleeper");
    assert.ok(!alive(first));
    const now = engine.pids().services.sleeper;
    assert.ok(now !== first && alive(now));
    await assert.rejects(engine.restart("nobody"), /No service named nobody/);
  } finally {
    await engine.stop();
    await remove();
  }
});
