import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { pdfPage, pdfPages, pdfText } from "../../kit/web/pdf.ts";
import { pdf } from "../fixtures/pdf.ts";

const lines = Array.from(
  { length: 12 },
  (_, n) => `Line ${n + 1}: a 7(a) loan may be used to buy an existing business.`,
);

test("the text of a PDF is read out of it", async () => {
  const text = await pdfText(pdf(lines));
  assert.match(text, /Line 1: a 7\(a\) loan may be used to buy an existing business\./);
  assert.match(text, /Line 12:/);
});

test("something that is not a PDF gives no text", async () => {
  assert.equal(await pdfText(new TextEncoder().encode("<html>Not a PDF</html>")), "");
});

test("a PDF is fetched and handed on as a page; anything else at the address is not", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/report.pdf") {
      response.writeHead(200, { "content-type": "application/pdf" });
      return response.end(pdf(lines));
    }
    if (request.url === "/unlabelled") {
      response.writeHead(200, { "content-type": "application/octet-stream" });
      return response.end(pdf(lines));
    }
    if (request.url === "/scan.pdf") {
      response.writeHead(200, { "content-type": "application/pdf" });
      return response.end(pdf(["x"]));
    }
    if (request.url === "/missing.pdf") {
      response.writeHead(404, { "content-type": "application/pdf" });
      return response.end(pdf(lines));
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<html>${"A web page, not a PDF. ".repeat(40)}</html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const page = await pdfPage(`${base}/report.pdf`);
    assert.equal(page?.url, `${base}/report.pdf`);
    assert.match(page?.text ?? "", /Line 3: a 7\(a\) loan/);
    // Told by its first bytes, whatever the site calls it.
    assert.match((await pdfPage(`${base}/unlabelled`))?.text ?? "", /Line 3:/);
    // A PDF with next to no text in it, as a scan has, is no use to a reader.
    assert.equal(await pdfPage(`${base}/scan.pdf`), null);
    assert.equal(await pdfPage(`${base}/missing.pdf`), null);
    assert.equal(await pdfPage(`${base}/page.html`), null);
    assert.equal(await pdfPage("http://127.0.0.1:1/nothing.pdf"), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a PDF is read page by page, each with its number, and a page without text says so", async () => {
  const pages = await pdfPages(
    pdf(lines, ["x"], ["Third page: the bid is due at ten in the morning."]),
  );
  assert.deepEqual(
    pages.map((page) => page.number),
    [1, 2, 3],
  );
  assert.match(pages[0].text, /Line 12:/);
  assert.match(pages[2].text, /Third page: the bid is due at ten/);
  assert.equal(pages.length, 3);
  assert.deepEqual(await pdfPages(new TextEncoder().encode("not a PDF")), []);
});
