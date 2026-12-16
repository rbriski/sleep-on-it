import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { pdfPage, pdfText } from "../src/providers/pdf.ts";

/** A one-page PDF that says the lines given. */
function pdf(lines: string[]): Uint8Array {
  const shown = lines.map((line, index) => `${index ? "0 -16 Td " : ""}(${line}) Tj`).join(" ");
  const stream = `BT /F1 12 Tf 72 720 Td ${shown} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) body += `${String(at).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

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
