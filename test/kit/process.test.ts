import assert from "node:assert/strict";
import { test } from "node:test";
import { childEnvironment, systemEnvironment } from "../../kit/engine/process.ts";

test("a child gets a short path and a few named settings, never the whole environment", () => {
  const from = { HOME: "/home/me", LANG: "en_US.UTF-8", SECRET_KEY: "s", NODE_OPTIONS: "-r x" };
  const env = childEnvironment("/app/bin/node", { EXTRA: "1" }, "darwin", from);
  assert.deepEqual(env, {
    PATH: "/app/bin:/usr/bin:/bin",
    HOME: "/home/me",
    LANG: "en_US.UTF-8",
    EXTRA: "1",
  });
});

test("on Windows a child also gets what no Windows program starts without", () => {
  const from = {
    SystemRoot: "C:\\Windows",
    USERPROFILE: "C:\\Users\\me",
    LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
    TEMP: "C:\\Users\\me\\AppData\\Local\\Temp",
    SECRET_KEY: "s",
    NODE_OPTIONS: "-r x",
  };
  const env = childEnvironment("C:\\app\\bin\\node.exe", { EXTRA: "1" }, "win32", from);
  assert.equal(env.PATH, "C:\\app\\bin;C:\\Windows\\System32;C:\\Windows");
  assert.equal(env.SystemRoot, "C:\\Windows");
  assert.equal(env.USERPROFILE, "C:\\Users\\me");
  assert.equal(env.TEMP, "C:\\Users\\me\\AppData\\Local\\Temp");
  assert.equal(env.EXTRA, "1");
  assert.equal(env.SECRET_KEY, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
});

test("the system part alone carries no home folder, so a tool can be given its own", () => {
  assert.deepEqual(systemEnvironment("/app/bin/codex", "darwin", { HOME: "/home/me" }), {
    PATH: "/app/bin:/usr/bin:/bin",
  });
  const windows = systemEnvironment("C:\\app\\bin\\codex.exe", "win32", {
    SystemRoot: "C:\\Windows",
    USERPROFILE: "C:\\Users\\me",
  });
  assert.equal(windows.SystemRoot, "C:\\Windows");
  assert.equal(windows.USERPROFILE, undefined);
});
