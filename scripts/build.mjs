// Builds the Electron app into dist/: the main process, the preload bridge and the screens.
import { copyFile, mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/ui", { recursive: true });
const node = { bundle: true, platform: "node", format: "cjs", target: "node24" };
await build({
  ...node,
  entryPoints: ["src/shell/main.ts"],
  outfile: "dist/main.cjs",
  // Temporal's client loads its own files at run time, so it stays in node_modules.
  external: ["electron", "@temporalio/*"],
});
await build({
  ...node,
  entryPoints: ["src/shell/preload.ts"],
  outfile: "dist/preload.cjs",
  external: ["electron"],
});
await build({
  entryPoints: ["src/ui/app.ts"],
  outfile: "dist/ui/app.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome140",
});
for (const file of ["index.html", "app.css"]) await copyFile(`src/ui/${file}`, `dist/ui/${file}`);
