import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fetchFile, keepFile } from "../../kit/files/files.ts";

test("a fetched file is kept under what it contains, so the same file twice is one file", async () => {
  let body = "first version of the notice";
  const server = createServer((request, response) => {
    if (request.url === "/gated") {
      response.writeHead(403);
      return response.end("Sign in to download.");
    }
    if (request.url === "/huge") {
      response.writeHead(200, { "content-length": "999999999" });
      return response.end("x");
    }
    response.writeHead(200, { "content-type": "application/pdf" });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const folder = mkdtempSync(join(tmpdir(), "kit-files-"));
  try {
    const first = await fetchFile(`${base}/notice.pdf`, folder);
    const again = await fetchFile(`${base}/notice.pdf`, folder);
    assert.ok(first.ok && again.ok);
    assert.equal(first.sha256, again.sha256);
    assert.equal(first.path, again.path);
    assert.equal(first.bytes, body.length);
    assert.equal(first.contentType, "application/pdf");
    assert.equal(readFileSync(first.path, "utf8"), body);
    assert.equal(readdirSync(folder).length, 1);

    // The same address with something new behind it is a new version.
    body = "second version of the notice";
    const changed = await fetchFile(`${base}/notice.pdf`, folder);
    assert.ok(changed.ok);
    assert.notEqual(changed.sha256, first.sha256);
    assert.equal(readdirSync(folder).length, 2);

    // A refusal is reported as one, with what the site answered, and nothing is kept.
    const gated = await fetchFile(`${base}/gated`, folder);
    assert.deepEqual(gated, { ok: false, url: `${base}/gated`, status: 403, reason: "HTTP 403" });
    const huge = await fetchFile(`${base}/huge`, folder);
    assert.equal(huge.ok, false);
    const gone = await fetchFile("http://127.0.0.1:1/nothing", folder);
    assert.equal(gone.ok, false);
    assert.equal(readdirSync(folder).length, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a file the owner hands over is kept the same way", () => {
  const folder = mkdtempSync(join(tmpdir(), "kit-files-"));
  const kept = keepFile(new TextEncoder().encode("an addendum"), folder);
  assert.equal(kept.bytes, 11);
  assert.equal(readFileSync(kept.path, "utf8"), "an addendum");
  assert.equal(keepFile(new TextEncoder().encode("an addendum"), folder).path, kept.path);
});
