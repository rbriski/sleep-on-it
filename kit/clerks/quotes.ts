import type { ModelClient, ModelSize } from "../model/model.ts";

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
  // A substring alone can turn "ineligible" into "eligible" or "$125" into "$12".
  const text = plain(page);
  // PDF extraction can run section numbers directly into the following heading.
  const split = (a: string, b: string) => /^(?:\p{L}{2}|\p{N}{2})$/u.test(a + b);
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
    const end = at + wanted.length;
    if (at && split(text[at - 1], wanted[0])) continue;
    if (end < text.length && split(wanted[wanted.length - 1], text[end])) continue;
    return true;
  }
  return false;
}

/** If the quote leaves out its subject, retain one adjoining sentence from
 * the same paragraph. The Checker still has to accept the resulting passage.
 * Never repair a quote that did not match, or guess between occurrences. */
function withSubject(text: string, quote: string, page: string) {
  if (quote.length > 480) return quote;
  const terms = (value: string) => plain(value).match(/\p{L}{4,}/gu) ?? [];
  const present = new Set(terms(quote));
  const missing = new Set(
    terms(text).filter(
      (word) =>
        !present.has(word) &&
        !/^(?:must|shall|will|from|that|this|they|with|after|before|within|each|only|their|have|requires?|required|should|which|when|than|more|also|same)$/.test(
          word,
        ),
    ),
  );
  if (missing.size < 2) return quote;
  const pattern = quote
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const read = new RegExp(pattern, "gi");
  const match = read.exec(page);
  if (!match || read.exec(page)) return quote;
  const prefix = page.slice(0, match.index);
  if (!/[.?!]\s+$/.test(prefix) || /\n\s*\n\s*$/.test(prefix)) return quote;
  const prior = prefix
    .trimEnd()
    .split(/(?<=[.?!])\s+|\n\s*\n/)
    .at(-1)
    ?.trim();
  if (!prior || prior.length > 240 || new Set(terms(prior).filter((w) => missing.has(w))).size < 2)
    return quote;
  const start = prefix.lastIndexOf(prior);
  const passage = page.slice(start, match.index + match[0].length);
  return passage.length <= 620 && quoteOnPage(passage, page) ? passage : quote;
}

interface Job {
  system: string;
  prompt: string;
  size: ModelSize;
}

/** One page, supplied by the app or fetched by the model. Keep each claim's
 * extra fields with its quote so repeated passages need no second lookup. */
export async function readClaims<T>(
  model: ModelClient,
  job: Job,
  shown: string | undefined,
  most: number,
  project: (claim: Claim, raw: Record<string, unknown>) => T,
) {
  const reply = await model.complete({ ...job, purpose: "read", search: false, read: !shown });
  const pages = shown === undefined ? reply.pages.map((fetched) => fetched.text) : [shown];
  const found = (jsonIn(reply.text) as { claims?: unknown } | undefined)?.claims;
  const fetched = pages.some((page) => page.trim().length > 0);
  const claims: T[] = [];
  if (fetched && Array.isArray(found)) {
    for (const item of found) {
      if (claims.length >= most) break;
      if (typeof item?.text !== "string" || typeof item.quote !== "string") continue;
      const { text, quote } = item;
      const matches = pages.filter((page) => quoteOnPage(quote, page));
      const passage = matches.length === 1 ? withSubject(text, quote, matches[0]) : quote;
      claims.push(project({ text, quote: passage, onPage: matches.length > 0 }, item));
    }
  }
  return { fetched, claims, searches: reply.searches, costUsd: reply.costUsd };
}

/** Only an explicit boolean verdict counts as support. Checking never fetches a page. */
export async function checkSupport(model: ModelClient, job: Job): Promise<boolean> {
  const reply = await model.complete({ ...job, purpose: "support", search: false });
  return (jsonIn(reply.text) as { supported?: unknown } | undefined)?.supported === true;
}
