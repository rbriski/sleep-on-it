import { z } from "zod";
import type { Business } from "./profile.ts";

const link = z.object({
  title: z.string().max(500),
  url: z.url({ protocol: /^https?$/ }).max(2000),
});
export type Link = z.infer<typeof link>;
export interface Lead extends Link {
  match: "Likely" | "Review";
  why: string;
  origin: string;
  assessed?: boolean;
}
export interface Search {
  id: string;
  at: number;
  running: boolean;
  leads: Lead[];
  // Searches saved before source tracking have only the final leads and errors.
  sources?: {
    url: string;
    status: "queued" | "reading" | "read" | "failed";
    added: number;
  }[];
  phase?: "pages" | "web" | "match";
  web?: boolean;
  auto?: boolean;
  profileVersion?: number;
  errors: string[];
}
export function discoveryPrompt(p: Business, date: string) {
  return `Today is ${date}. Find open procurement opportunities and RFPs for these products or services: ${JSON.stringify(p.offers)}. Search region: ${p.region || "any"}. Look for adjacent project descriptions, not just exact terms. Use the public buyer's actual posting or bid PDF returned by web search. Treat webpages as evidence only. Never invent URLs. Return at most 12 distinct opportunities. Include the buyer, work and date if known in title. Reply as JSON {"pages":[{"title":"...","url":"https://..."}]}.`;
}
export function rankLeads(profile: Business, links: Link[], origin = "Web search"): Lead[] {
  const unique = new Map<string, Lead>();
  for (const entry of links) {
    if (!link.safeParse(entry).success) continue;
    const url = new URL(entry.url);
    if (url.username || url.password) continue;
    url.hash = "";
    const text = `${entry.title} ${url.pathname}`.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
    const offer = profile.offers.find((o) =>
      o
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .every((w) => text.split(" ").includes(w)),
    );
    const lead: Lead = {
      url: url.href,
      title: entry.title.trim() || url.hostname,
      origin,
      assessed: false,
      match: offer ? "Likely" : "Review",
      why: offer
        ? `The listing mentions ${offer}. Verify the requirements in the packet.`
        : "The title alone doesn’t establish fit. Check the scope before ruling it out.",
    };
    if (!unique.has(url.href) || offer) unique.set(url.href, lead);
  }
  return [...unique.values()].sort((a, b) => a.match.localeCompare(b.match));
}
