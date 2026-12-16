// Fetches the documents the Bid Desk cases name, once, and measures them: pages, and how
// many pages have real text. They are the districts' files, so they are kept in .data,
// outside git. Nothing is logged in to, paid for or requested.
//
//   node --experimental-strip-types scripts/bid-desk-fixtures.ts
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const cases = JSON.parse(readFileSync(here("../apps/bid-desk/docs/Bid-Desk-Cases.json"), "utf8"));
const folder = here("../.data/bid-desk/fixtures");
mkdirSync(folder, { recursive: true });
/** A page with fewer characters than this has no text to speak of: a scan or a drawing. */
const LEAST_TEXT = 200;

const rows: Record<string, unknown>[] = [];
for (const one of cases.cases) {
  for (const document of one.documents) {
    const file = `${folder}/${one.id}-${document.key}.pdf`;
    const row: Record<string, unknown> = { case: one.id, key: document.key, url: document.url };
    try {
      if (!existsSync(file)) {
        const response = await fetch(document.url, { signal: AbortSignal.timeout(120_000) });
        row.status = response.status;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
      }
      const bytes = new Uint8Array(readFileSync(file));
      row.bytes = bytes.length;
      row.sha256 = createHash("sha256").update(bytes).digest("hex");
      const proxy = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
      const { text } = await extractText(proxy, { mergePages: false });
      const lengths = text.map((page) => page.trim().length);
      row.pages = lengths.length;
      row.withText = lengths.filter((length) => length >= LEAST_TEXT).length;
      row.chars = lengths.reduce((sum, length) => sum + length, 0);
    } catch (error) {
      row.error = (error as Error).message;
    }
    rows.push(row);
    console.log(JSON.stringify(row));
  }
}
writeFileSync(`${folder}/measured.json`, JSON.stringify(rows, null, 2));
