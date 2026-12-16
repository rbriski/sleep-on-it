/**
 * What every app's reader and checker share: a claim rests on a passage, and whether the
 * passage is really on the page is settled here by code, never by a model.
 */

/** A claim a page makes, with the passage that says so. */
export interface Claim {
  text: string;
  quote: string;
  /** Whether the quote really appears on the page, checked here and not by a model. */
  onPage: boolean;
}

/** The first JSON object in a reply, or nothing: models wrap JSON in prose often enough. */
export function jsonIn(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/** Text as it reads, without the markup and typography that differ between copies. */
export function plain(text: string): string {
  return text
    .replace(/\[\\?\[[^\]]*\\?\]\]\([^)]*\)/g, "") // linked footnote marks: [\[3\]](#note)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // links and images keep their words
    .replace(/\[\d+\]/g, "") // bare footnote marks
    .replace(/[*_`#>|\\]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d"]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** A quote shorter than this could match by chance. */
const FEWEST_WORDS = 4;

export function quoteOnPage(quote: string, page: string): boolean {
  const wanted = plain(quote);
  if (wanted.split(" ").length < FEWEST_WORDS) return false;
  return plain(page).includes(wanted);
}

/**
 * The claims in a reader's reply, each marked by whether its quote is on the page. A reply
 * that is not the JSON asked for gives none.
 */
export function claimsIn(reply: string, page: string, most: number): Claim[] {
  const found = (jsonIn(reply) as { claims?: unknown } | undefined)?.claims;
  return (Array.isArray(found) ? found : [])
    .filter(
      (claim): claim is { text: string; quote: string } =>
        typeof claim?.text === "string" && typeof claim?.quote === "string",
    )
    .slice(0, most)
    .map(({ text, quote }) => ({ text, quote, onPage: quoteOnPage(quote, page) }));
}
