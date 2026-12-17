// Builds the Windows app as an unpacked x64 folder, release/win-unpacked, with
// "Sleep On It.exe" at its root. Run on a Mac (or Linux); nothing here runs on Windows.
//
//   npm run package:win
//
// It does not sign anything and makes no installer: the Mac build agent's Windows helper
// signs the launcher, builds the installer and tests it on a Windows machine.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Arch, build, Platform } from "electron-builder";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const deck = process.argv.includes("--bid-deck");
const product = deck ? "Bid Deck" : "Sleep On It";
const output = deck ? "release/bid-deck" : "release";
const config = deck
  ? {
      appId: "com.signalandengine.bid-deck",
      win: { icon: "build/bid-deck.ico" },
      productName: product,
      directories: { output },
      extraMetadata: (await import("../apps/bid-desk/package.json", { with: { type: "json" } }))
        .default,
    }
  : {};
const flags = deck ? ["--bid-deck"] : [];
const step = (script, ...args) =>
  execFileSync(process.execPath, [script, ...args], { stdio: "inherit" });

step("scripts/fetch-win.mjs");
step("scripts/build.mjs", "--packaged", ...flags);
await build({
  targets: Platform.WINDOWS.createTarget("dir", Arch.x64),
  publish: "never",
  config: { extends: "electron-builder.win.yml", ...config },
});

// Check the result here, so a folder that cannot start never looks like a success.
const out = join(root, output, "win-unpacked");
const app = join(out, "resources", "app");
const bridge = join(app, "node_modules", "@temporalio", "core-bridge", "releases");
const needed = [
  join(out, `${product}.exe`),
  join(out, "resources", "bin", "temporal.exe"),
  join(out, "resources", "bin", "node.exe"),
  join(out, "resources", "bin", "opencode.exe"),
  join(out, "resources", "bin", "codex", "bin", "codex.exe"),
  join(app, "dist", "main.cjs"),
  join(app, "dist", "worker.mjs"),
  join(app, "dist", "workflows.js"),
  join(bridge, "x86_64-pc-windows-msvc"),
];
const missing = needed.filter((path) => !existsSync(path));
if (missing.length > 0) throw new Error(`Missing from the Windows folder:\n${missing.join("\n")}`);
const others = readdirSync(bridge).filter((name) => name !== "x86_64-pc-windows-msvc");
if (others.length > 0) {
  throw new Error(`Temporal's native module for other platforms was packed: ${others.join(", ")}`);
}
console.log(`\nWindows folder: ${out}`);
console.log(`Windows launcher: ${product}.exe (not signed)`);
