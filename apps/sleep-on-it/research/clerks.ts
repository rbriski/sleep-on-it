import { z } from "zod";
import { type Claim, claimsIn, jsonIn } from "../../../kit/clerks/quotes.ts";
import type { ModelClient, ModelSize, Page, Source } from "../../../kit/model/model.ts";
import * as prompts from "./prompts.ts";

export { type Claim, quoteOnPage } from "../../../kit/clerks/quotes.ts";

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
  const claims = claimsIn(reply.text, page, MOST_CLAIMS);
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
const searchSchema = z.toJSONSchema(
  z.object({
    pages: z.array(z.object({ url: z.string(), title: z.string() })),
  }),
);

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
    outputSchema: searchSchema,
    size,
  });
  const found = (jsonIn(reply.text) as { pages?: unknown } | undefined)?.pages;
  const pages = new Map<string, Source>();
  if (!Array.isArray(found)) throw new Error("The search reply had no list of pages.");
  for (const page of found) {
    if (typeof page?.url !== "string" || !/^https?:\/\/\S+$/.test(page.url)) continue;
    if (pages.has(page.url)) continue;
    pages.set(page.url, { url: page.url, title: typeof page.title === "string" ? page.title : "" });
  }
  if (found.length && !pages.size) throw new Error("The search reply had no usable web addresses.");
  return {
    pages: [...pages.values()].slice(0, MOST_PAGES),
    searches: reply.searches,
    costUsd: reply.costUsd,
  };
}
