import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { startHost } from "../../apps/sleep-on-it/host/host.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The installed app has no TypeScript and no build tools at hand: its worker is built
// ahead of time, with the workflow already bundled beside it.
test("the worker built for the installed app runs a question with plain Node", async () => {
  const out = here("../../.data/test-built");
  execFileSync(process.execPath, [here("../../scripts/build.mjs"), "--worker-only", out]);
  assert.ok(existsSync(join(out, "worker.mjs")));
  assert.ok(existsSync(join(out, "workflows.js")));

  const root = await mkdtemp(join(tmpdir(), "sleep-on-it-built-"));
  const dataDir = join(root, "data");
  mkdirSync(join(dataDir, "opencode", "data", "opencode"), { recursive: true });
  writeFileSync(
    join(dataDir, "opencode", "data", "opencode", "auth.json"),
    JSON.stringify({ openai: { type: "oauth", access: "good", accountId: "acct" } }),
  );
  const host = await startHost({
    dataDir,
    engine: {
      temporalBinary: here("../../vendor/temporal"),
      nodeBinary: process.execPath,
      workerArgs: [join(out, "worker.mjs")],
    },
    openCode: {
      command: process.execPath,
      leadingArgs: [
        "--experimental-strip-types",
        "--disable-warning=ExperimentalWarning",
        here("../fixtures/fake-opencode.ts"),
      ],
    },
    codex: {
      command: process.execPath,
      leadingArgs: [
        "--experimental-strip-types",
        "--disable-warning=ExperimentalWarning",
        here("../fixtures/fake-codex.ts"),
      ],
    },
    openExternal: () => {},
    exportReport: () => {},
    publish: () => {},
    notify: () => {},
  });
  try {
    await host.handle({ type: "start", question: "Which heat pump?", mode: "nap" });
    const deadline = Date.now() + 90_000;
    while (host.state().run?.status !== "done") {
      if (Date.now() > deadline) throw new Error("Timed out waiting for the run to finish");
      const run = host.state().run;
      // The run waits for its owner before it starts: say go, changing nothing.
      if (run?.status === "asking")
        await host.handle({
          type: "begin",
          runId: run.id,
          answers: [],
          matters: run.matters.map((matter) => matter.text),
        });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.match(host.state().run?.report ?? "", /The short answer/);
  } finally {
    await host.close();
    await rm(root, { recursive: true });
  }
});
