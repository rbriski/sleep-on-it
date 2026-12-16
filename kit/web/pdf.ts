import { extractText, getDocumentProxy } from "unpdf";
import type { Page } from "../model/model.ts";
import { usable } from "./browser.ts";

/** The largest PDF fetched. Longer ones are reports nobody reads in one job anyway. */
const MOST_BYTES = 25_000_000;
/** The most of a PDF handed on: what a model can usefully be shown in one job. */
const MOST_TEXT = 50_000;
const FETCH_MS = 60_000;
const MARK = "%PDF-";

const isPdf = (bytes: Uint8Array) =>
  new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes(MARK);

/** The text of a PDF, page after page. Empty when it is not a PDF or cannot be read. */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  if (!isPdf(bytes)) return "";
  try {
    // The library takes the bytes for its own, so it is given a copy.
    const document = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    const { text } = await extractText(document, { mergePages: true });
    return text;
  } catch {
    return "";
  }
}

export interface PdfPage {
  /** The page's number in the file, from 1. */
  number: number;
  text: string;
}

/**
 * A PDF page by page, each with the text on it. A page that is a scan or a drawing has
 * little or no text, and it is for the caller to say what that means. Empty when the
 * bytes are not a PDF or cannot be read.
 */
export async function pdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  if (!isPdf(bytes)) return [];
  try {
    const document = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    const { text } = await extractText(document, { mergePages: false });
    return text.map((page, index) => ({ number: index + 1, text: page }));
  } catch {
    return [];
  }
}

/** True for an address that names a PDF file. */
export const namesPdf = (url: string) => /\.pdf($|[?#])/i.test(url);

/**
 * Fetches the PDF at an address and gives its text as a page. Null when the address does
 * not hold a PDF, when it cannot be fetched, or when it has next to no text in it (a scan).
 */
export async function pdfPage(url: string): Promise<Page | null> {
  try {
    const response = await fetch(url, {
      headers: { accept: "application/pdf,*/*;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_MS),
    });
    const kind = response.headers.get("content-type") ?? "";
    const length = Number(response.headers.get("content-length") ?? 0);
    // A web page is not downloaded to find out it is not a PDF.
    if (!response.ok || /^text\//i.test(kind) || length > MOST_BYTES) {
      await response.body?.cancel();
      return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MOST_BYTES) return null;
    const text = (await pdfText(bytes)).slice(0, MOST_TEXT);
    return usable(text) ? { url, text } : null;
  } catch {
    return null;
  }
}
