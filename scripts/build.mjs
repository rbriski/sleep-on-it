// Builds the Electron app into dist/: the main process, the preload bridge and the screens.
//
//   node scripts/build.mjs                       for running from source
//   node scripts/build.mjs --packaged            also the worker, for the installed app
//   node scripts/build.mjs --worker-only <dir>   only the worker, into <dir> (inside the repo)
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

/**
 * The worker as plain JavaScript with the workflow bundled beside it, so the installed
 * app needs neither TypeScript nor a bundler at run time. Temporal's own packages stay
 * in node_modules: they load a native module.
 */
const deck = process.argv.includes("--bid-deck");
const app = deck ? "apps/bid-desk" : "apps/sleep-on-it";
const worker = deck ? "desk" : "research";
async function buildWorker(out) {
  await mkdir(out, { recursive: true });
  await build({
    entryPoints: [join(app, worker, "worker.ts")],
    outfile: join(out, "worker.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["@temporalio/*"],
  });
  const { bundleWorkflowCode } = await import("@temporalio/worker");
  const { code } = await bundleWorkflowCode({
    workflowsPath: join(process.cwd(), app, worker, "workflows.ts"),
    logger: {
      log() {},
      trace() {},
      debug() {},
      info() {},
      warn: console.warn,
      error: console.error,
    },
  });
  await writeFile(join(out, "workflows.js"), code);
}

const [mode, target] = process.argv.slice(2);
if (mode === "--worker-only") {
  if (!target) throw new Error("Give the folder to build the worker into.");
  await buildWorker(target);
  process.exit(0);
}

await rm("dist", { recursive: true, force: true });
await mkdir("dist/ui", { recursive: true });
const node = { bundle: true, platform: "node", format: "cjs", target: "node24" };
await build({
  ...node,
  entryPoints: [join(app, "shell/main.ts")],
  outfile: "dist/main.cjs",
  // Temporal's client loads its own files at run time, so it stays in node_modules.
  external: ["electron", "@temporalio/*"],
});
await build({
  ...node,
  entryPoints: [join(app, "shell/preload.ts")],
  outfile: "dist/preload.cjs",
  external: ["electron"],
});
await build({
  entryPoints: [join(app, "ui/app.ts")],
  outfile: "dist/ui/app.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome140",
});
for (const file of ["index.html", "app.css"])
  await copyFile(join(app, "ui", file), `dist/ui/${file}`);
if (process.argv.includes("--packaged")) await buildWorker("dist");
