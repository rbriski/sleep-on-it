import type { ModelClient, ModelSize, Page, Source } from "../../../kit/model/model.ts";
import * as prompts from "./prompts.ts";

/** A claim a page makes, with the passage that says so. */
export interface Claim {
  text: string;
  quote: string;
  /** Whether the quote really appears on the page, checked here and not by a model. */
  onPage: boolean;
}

/** The first JSON object in a reply, or nothing: models wrap JSON in prose often enough. */
function jsonIn(text: string): unknown {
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
function plain(text: string): string {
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

const MOST_CLAIMS = 8;

/**
 * The Reader: one page, one part of the question. Returns what the page says on it, each
 * claim with its passage, marked by whether that passage is really on the page.
 */
export async function readPage(
  model: ModelClient,
  size: ModelSize,
  job: { question: string; subquestion: string; url: string },
  /** The page as the app's own browser read it. Without it the model fetches the page. */
  shown?: Page,
): Promise<{ fetched: boolean; claims: Claim[]; searches: number; costUsd: number }> {
  const reply = await model.complete({
    purpose: "read",
    system: prompts.system,
    prompt: prompts.readPrompt(job.question, job.subquestion, job.url, shown?.text),
    search: false,
    read: !shown,
    size,
  });
  const cost = { searches: reply.searches, costUsd: reply.costUsd };
  const page = shown?.text ?? reply.pages.map((fetched) => fetched.text).join("\n");
  if (!page.trim()) return { fetched: false, claims: [], ...cost };
  const found = (jsonIn(reply.text) as { claims?: unknown } | undefined)?.claims;
  const claims = (Array.isArray(found) ? found : [])
    .filter(
      (claim): claim is { text: string; quote: string } =>
        typeof claim?.text === "string" && typeof claim?.quote === "string",
    )
    .slice(0, MOST_CLAIMS)
    .map(({ text, quote }) => ({ text, quote, onPage: quoteOnPage(quote, page) }));
  return { fetched: true, claims, ...cost };
}

/** The Checker: does this passage say what the claim says? Anything but a clear yes is no. */
export async function checkClaim(
  model: ModelClient,
  size: ModelSize,
  pair: { claim: string; quote: string },
): Promise<boolean> {
  const reply = await model.complete({
    purpose: "support",
    system: prompts.system,
    prompt: prompts.supportPrompt(pair.claim, pair.quote),
    search: false,
    size,
  });
  return (jsonIn(reply.text) as { supported?: unknown } | undefined)?.supported === true;
}

const MOST_PAGES = 8;

/** The Searcher: one part of the question in, the pages worth reading out. */
export async function findPages(
  model: ModelClient,
  size: ModelSize,
  job: { question: string; subquestion: string },
): Promise<{ pages: Source[]; searches: number; costUsd: number }> {
  const reply = await model.complete({
    purpose: "find",
    system: prompts.system,
    prompt: prompts.findPrompt(job.question, job.subquestion),
    search: true,
    size,
  });
  const found = (jsonIn(reply.text) as { pages?: unknown } | undefined)?.pages;
  const pages = new Map<string, Source>();
  for (const page of Array.isArray(found) ? found : []) {
    if (typeof page?.url !== "string" || !/^https?:\/\/\S+$/.test(page.url)) continue;
    if (pages.has(page.url)) continue;
    pages.set(page.url, { url: page.url, title: typeof page.title === "string" ? page.title : "" });
  }
  return {
    pages: [...pages.values()].slice(0, MOST_PAGES),
    searches: reply.searches,
    costUsd: reply.costUsd,
  };
}
