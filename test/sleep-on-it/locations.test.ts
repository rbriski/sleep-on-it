import assert from "node:assert/strict";
import { test } from "node:test";
import { locations } from "../../apps/sleep-on-it/shell/locations.ts";

test("from source, the pieces come from the repo and the worker runs as TypeScript", () => {
  const found = locations({
    packaged: false,
    appPath: "/repo",
    resourcesPath: "/electron/resources",
    platform: "linux",
    arch: "arm64",
    env: { npm_node_execpath: "/usr/bin/node" },
  });
  assert.equal(found.temporalBinary, "/repo/vendor/temporal");
  assert.equal(found.nodeBinary, "/usr/bin/node");
  assert.deepEqual(found.workerArgs, [
    "--experimental-strip-types",
    "--disable-warning=ExperimentalWarning",
    "/repo/apps/sleep-on-it/research/worker.ts",
  ]);
  assert.equal(found.openCode, "/repo/node_modules/opencode-ai/bin/opencode.exe");
  assert.equal(
    found.codex,
    "/repo/node_modules/@openai/codex-linux-arm64/vendor/aarch64-unknown-linux-musl/bin/codex",
  );
});

test("from source, SLEEP_ON_IT_NODE names the Node to use", () => {
  const found = locations({
    packaged: false,
    appPath: "/repo",
    resourcesPath: "/r",
    platform: "linux",
    arch: "arm64",
    env: { SLEEP_ON_IT_NODE: "/opt/node", npm_node_execpath: "/usr/bin/node" },
  });
  assert.equal(found.nodeBinary, "/opt/node");
});

test("installed, everything comes from inside the app and nothing from the computer", () => {
  const app = "/Applications/Sleep On It.app/Contents/Resources";
  const found = locations({
    packaged: true,
    appPath: `${app}/app`,
    resourcesPath: app,
    platform: "linux",
    arch: "arm64",
    env: { SLEEP_ON_IT_NODE: "/opt/node", npm_node_execpath: "/usr/bin/node" },
  });
  assert.equal(found.temporalBinary, `${app}/bin/temporal`);
  assert.equal(found.codex, `${app}/bin/codex`);
  assert.equal(found.nodeBinary, `${app}/bin/node`);
  assert.deepEqual(found.workerArgs, [`${app}/app/dist/worker.mjs`]);
  assert.equal(found.openCode, `${app}/bin/opencode`);
});
