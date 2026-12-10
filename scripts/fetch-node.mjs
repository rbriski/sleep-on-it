// Downloads the pinned Node for Apple-silicon Macs into vendor/node and checks it against
// the checksum Node published. The installed app carries it to run the worker, so nobody
// needs Node on their Mac. Only packaging needs this; running from source does not.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const version = "22.22.1";
const platform = "darwin-arm64";
// From https://nodejs.org/dist/v22.22.1/SHASUMS256.txt
const expected = "679ad4966339e4ef4900f57996714864e4211b898825bb840c3086c419fbcef2";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const vendor = join(root, "vendor");
const target = join(vendor, "node");
const stamp = join(vendor, "node.version");

const installed = await readFile(stamp, "utf8").catch(() => "");
if (installed.trim() === `${version} ${platform}`) {
  console.log(`Node ${version} is already in vendor/.`);
  process.exit(0);
}

const folder = `node-v${version}-${platform}`;
const name = `${folder}.tar.gz`;
console.log(`Downloading ${name}`);
const response = await fetch(`https://nodejs.org/dist/v${version}/${name}`);
if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
const archive = Buffer.from(await response.arrayBuffer());
const actual = createHash("sha256").update(archive).digest("hex");
if (actual !== expected) throw new Error(`Checksum mismatch for ${name}: got ${actual}`);

// Unpack in an empty temporary folder and take only the one binary out of it.
const scratch = await mkdtemp(join(tmpdir(), "sleep-on-it-node-"));
try {
  const file = join(scratch, name);
  const unpacked = join(scratch, "unpacked");
  await writeFile(file, archive);
  await mkdir(unpacked);
  await promisify(execFile)("tar", ["-xzf", file, "-C", unpacked, `${folder}/bin/node`]);
  await mkdir(vendor, { recursive: true });
  await rm(target, { force: true });
  await writeFile(target, await readFile(join(unpacked, folder, "bin", "node")));
  await chmod(target, 0o755);
  await writeFile(stamp, `${version} ${platform}\n`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
console.log(`Node ${version} is in vendor/node.`);
