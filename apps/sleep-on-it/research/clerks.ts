import { type Claim, checkSupport, readClaims } from "../../../kit/clerks/quotes.ts";
import { searchPages } from "../../../kit/clerks/search.ts";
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
  return readClaims(
    model,
    {
      system: prompts.system,
      prompt: prompts.readPrompt(job.question, job.subquestion, job.url, shown?.text),
      size,
    },
    shown?.text,
    MOST_CLAIMS,
    (claim) => claim,
  );
}

/** The Checker: does this passage say what the claim says? Anything but a clear yes is no. */
export async function checkClaim(
  model: ModelClient,
  size: ModelSize,
  pair: { claim: string; quote: string },
): Promise<boolean> {
  return checkSupport(model, {
    system: prompts.system,
    prompt: prompts.supportPrompt(pair.claim, pair.quote),
    size,
  });
}

const MOST_PAGES = 8;
/** The Searcher: one part of the question in, the pages worth reading out. */
export async function findPages(
  model: ModelClient,
  size: ModelSize,
  job: { question: string; subquestion: string },
): Promise<{ pages: Source[]; searches: number; costUsd: number }> {
  return searchPages(model, {
    system: prompts.system,
    prompt: prompts.findPrompt(job.question, job.subquestion),
    size,
    limit: MOST_PAGES,
  });
}
