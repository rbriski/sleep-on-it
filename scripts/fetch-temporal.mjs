// Downloads the pinned Temporal CLI for this machine into vendor/temporal and checks it
// against the checksum Temporal published for that release. Run once after `npm install`.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const version = "1.10.2";
// From https://github.com/temporalio/cli/releases/download/v1.10.2/checksums.txt
const checksums = {
  darwin_amd64: "84bf3eadb793f8c20ec1703b26eca2233480257ea920ff5e48de1c5084328ee4",
  darwin_arm64: "517b60d811253a8e2b109896ae6fbbd2f261d67bd07f8da85ba78e331f2bc0dc",
  linux_amd64: "83393382bc386e64e6b18fd62e2f145662e38a130b075c9c71c4ff65eacf7894",
  linux_arm64: "f56b84b9df7c2cccd066e6e6bced63692b15783b7876b456410cc3d7974fbcc3",
};

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const vendor = join(root, "vendor");
const target = join(vendor, "temporal");
const stamp = join(vendor, "temporal.version");
const platform = `${process.platform}_${process.arch === "x64" ? "amd64" : process.arch}`;
const expected = checksums[platform];
if (!expected) throw new Error(`No pinned Temporal build for ${platform}.`);

const installed = await readFile(stamp, "utf8").catch(() => "");
if (installed.trim() === `${version} ${platform}`) {
  console.log(`Temporal ${version} is already in vendor/.`);
  process.exit(0);
}

const name = `temporal_cli_${version}_${platform}.tar.gz`;
const url = `https://github.com/temporalio/cli/releases/download/v${version}/${name}`;
console.log(`Downloading ${name}`);
const response = await fetch(url);
if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
const archive = Buffer.from(await response.arrayBuffer());
const actual = createHash("sha256").update(archive).digest("hex");
if (actual !== expected) throw new Error(`Checksum mismatch for ${name}: got ${actual}`);

// Unpack in an empty temporary folder and take only the one binary out of it.
const scratch = await mkdtemp(join(tmpdir(), "sleep-on-it-temporal-"));
try {
  const file = join(scratch, name);
  const unpacked = join(scratch, "unpacked");
  await writeFile(file, archive);
  await mkdir(unpacked);
  await promisify(execFile)("tar", ["-xzf", file, "-C", unpacked, "temporal"]);
  await mkdir(vendor, { recursive: true });
  await rm(target, { force: true });
  await rename(join(unpacked, "temporal"), target).catch(async (error) => {
    if (error.code !== "EXDEV") throw error;
    await writeFile(target, await readFile(join(unpacked, "temporal")));
  });
  await chmod(target, 0o755);
  await writeFile(stamp, `${version} ${platform}\n`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
console.log(`Temporal ${version} is in vendor/temporal.`);
