// Downloads the four tools the Windows app carries, as Windows x64 programs, into
// vendor/win32-x64/, each checked against a published checksum. It runs on a Mac or on
// Linux: nothing is compiled, and nothing fetched is run.
//
//   temporal.exe   Temporal's release, against its checksums.txt
//   node.exe       Node's release, against its SHASUMS256.txt
//   opencode.exe   the npm package opencode-windows-x64, against package-lock.json
//   codex/         the npm package @openai/codex (win32-x64), against package-lock.json
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "vendor", "win32-x64");
const stamp = join(out, "versions.json");

const temporal = {
  version: "1.10.2",
  // From https://github.com/temporalio/cli/releases/download/v1.10.2/checksums.txt
  sha256: "0fbdf9df7e1d5d024cd032d011c4b59215e90cc9123cec0caa03ec76b4bd23a2",
};
const node = {
  version: "22.22.1",
  // From https://nodejs.org/dist/v22.22.1/SHASUMS256.txt
  sha256: "877cb93829e14fffbbc7903e7d8037336c9a79f3ea43c5d0b8c2379b79da56de",
};
// The lockfile pins every platform's build of these, whichever machine ran npm install.
const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8")).packages;
const locked = (name) => {
  const entry = lock[`node_modules/${name}`];
  if (!entry?.resolved || !entry.integrity?.startsWith("sha512-")) {
    throw new Error(`package-lock.json does not pin ${name}.`);
  }
  return entry;
};
const openCode = locked("opencode-windows-x64");
const codex = locked("@openai/codex-win32-x64");

const wanted = JSON.stringify({
  temporal: temporal.version,
  node: node.version,
  openCode: openCode.version,
  codex: codex.version,
});
if ((await readFile(stamp, "utf8").catch(() => "")) === wanted) {
  console.log("The Windows tools are already in vendor/win32-x64/.");
  process.exit(0);
}

/** Downloads a file and refuses it unless its checksum is the pinned one. */
async function fetched(url, algorithm, expected) {
  console.log(`Downloading ${url.split("/").at(-1)}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const hash = createHash(algorithm).update(bytes);
  const actual = algorithm === "sha512" ? `sha512-${hash.digest("base64")}` : hash.digest("hex");
  if (actual !== expected) throw new Error(`Checksum mismatch for ${url}: got ${actual}`);
  return bytes;
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
// Each archive is unpacked in an empty temporary folder and only what is named is taken.
const scratch = await mkdtemp(join(tmpdir(), "sleep-on-it-win-"));
try {
  const unpack = async (name, bytes, args) => {
    const file = join(scratch, name);
    const folder = join(scratch, `${name}.unpacked`);
    await writeFile(file, bytes);
    await mkdir(folder);
    await run(...args(file, folder));
    return folder;
  };
  const tar = (member) => (file, folder) => ["tar", ["-xzf", file, "-C", folder, member]];

  const temporalName = `temporal_cli_${temporal.version}_windows_amd64.tar.gz`;
  const temporalFrom = await unpack(
    temporalName,
    await fetched(
      `https://github.com/temporalio/cli/releases/download/v${temporal.version}/${temporalName}`,
      "sha256",
      temporal.sha256,
    ),
    tar("temporal.exe"),
  );
  await cp(join(temporalFrom, "temporal.exe"), join(out, "temporal.exe"));

  const nodeFolder = `node-v${node.version}-win-x64`;
  const nodeFrom = await unpack(
    `${nodeFolder}.zip`,
    await fetched(
      `https://nodejs.org/dist/v${node.version}/${nodeFolder}.zip`,
      "sha256",
      node.sha256,
    ),
    (file, folder) => ["unzip", ["-q", file, `${nodeFolder}/node.exe`, "-d", folder]],
  );
  await cp(join(nodeFrom, nodeFolder, "node.exe"), join(out, "node.exe"));

  const openCodeFrom = await unpack(
    "opencode.tgz",
    await fetched(openCode.resolved, "sha512", openCode.integrity),
    tar("package/bin/opencode.exe"),
  );
  await cp(join(openCodeFrom, "package", "bin", "opencode.exe"), join(out, "opencode.exe"));

  // Codex looks for its helper programs beside its bin folder: the folder is kept whole.
  const codexInside = "package/vendor/x86_64-pc-windows-msvc";
  const codexFrom = await unpack(
    "codex.tgz",
    await fetched(codex.resolved, "sha512", codex.integrity),
    tar(codexInside),
  );
  await cp(join(codexFrom, ...codexInside.split("/")), join(out, "codex"), { recursive: true });

  await writeFile(stamp, wanted);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
console.log("The Windows tools are in vendor/win32-x64/.");
