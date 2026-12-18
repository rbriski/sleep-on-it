import { z } from "zod";
import type { ModelClient, ModelSize, Source } from "../model/model.ts";
import { jsonIn } from "./quotes.ts";

const searchSchema = z.toJSONSchema(
  z.object({
    pages: z.array(z.object({ url: z.string(), title: z.string() })),
  }),
);

/** Keep the wire format, validation and deduplication identical for every web search. */
export async function searchPages(
  model: ModelClient,
  job: { system: string; prompt: string; size: ModelSize; limit: number },
) {
  const reply = await model.complete({
    purpose: "find",
    system: job.system,
    prompt: job.prompt,
    search: true,
    outputSchema: searchSchema,
    size: job.size,
  });
  const found = (jsonIn(reply.text) as { pages?: unknown } | undefined)?.pages;
  const pages = new Map<string, Source>();
  if (!Array.isArray(found)) throw new Error("The search reply had no list of pages.");
  for (const page of found) {
    if (typeof page?.url !== "string" || !/^https?:\/\/\S+$/.test(page.url)) continue;
    const url = URL.parse(page.url);
    if (!url || url.username || url.password) continue;
    // Different PDF page numbers still fetch the same file. Keep the first
    // deep link for readers and leave hash-based site routes distinct.
    if (/\.pdf$/i.test(url.pathname) && /^#page=\d+(?:&|$)/i.test(url.hash)) url.hash = "";
    if (pages.has(url.href)) continue;
    pages.set(url.href, { url: page.url, title: typeof page.title === "string" ? page.title : "" });
  }
  if (found.length && !pages.size) throw new Error("The search reply had no usable web addresses.");
  return {
    pages: [...pages.values()].slice(0, job.limit),
    searches: reply.searches,
    costUsd: reply.costUsd,
  };
}
