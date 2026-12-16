import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The largest file fetched. */
const MOST_BYTES = 200_000_000;
const FETCH_MS = 180_000;

export interface KeptFile {
  /** What the file contains, as a SHA-256 digest. Two copies of one file share it. */
  sha256: string;
  /** Where the file is kept. */
  path: string;
  bytes: number;
}

export type Fetched =
  | ({ ok: true; url: string; contentType: string } & KeptFile)
  | { ok: false; url: string; status?: number; reason: string };

/**
 * Keeps a file in the folder under the digest of what it contains. The same contents
 * kept twice are one file, which is how an unchanged document is told from a new version.
 */
export function keepFile(bytes: Uint8Array, folder: string): KeptFile {
  mkdirSync(folder, { recursive: true });
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const path = join(folder, sha256);
  if (!existsSync(path)) {
    // Written beside itself and moved into place, so a half-written file is never read.
    writeFileSync(`${path}.part`, bytes);
    renameSync(`${path}.part`, path);
  }
  return { sha256, path, bytes: bytes.length };
}

/**
 * Fetches what is at an address, as anyone signed out could, and keeps it. A refusal,
 * a missing file or one too large is reported with its reason and nothing is kept: it is
 * never taken to mean there is nothing there.
 */
export async function fetchFile(url: string, folder: string): Promise<Fetched> {
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { ok: false, url, status: response.status, reason: `HTTP ${response.status}` };
    }
    if (Number(response.headers.get("content-length") ?? 0) > MOST_BYTES) {
      await response.body?.cancel();
      return { ok: false, url, status: response.status, reason: "too large" };
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MOST_BYTES) return { ok: false, url, reason: "too large" };
    const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim();
    return { ok: true, url, contentType, ...keepFile(bytes, folder) };
  } catch (error) {
    return { ok: false, url, reason: (error as Error).message };
  }
}
