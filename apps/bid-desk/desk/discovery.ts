import { z } from "zod";
import type { Business } from "./profile.ts";

const link = z.object({
  title: z.string().max(500),
  url: z.url({ protocol: /^https?$/ }).max(2000),
});
export type Link = z.infer<typeof link>;

const bid =
  /\b(?:bids?|bidding|rf[qp]s?|ifbs?|proposals?|quotations?|addend(?:um|a)|solicitations?|procurement|tenders?)\b/i;
const generic =
  /^(?:(?:click here(?: to)?|view|open|download|read|see|the|full|for|documents?|bid|package|packet|pdf|file|notice|rf[qp]|ifb|specifications?|details|link|here|more|request for proposals?|invitation to bid)[\s:().-]*)*$/i;
export function documentTitle(url: URL) {
  const last = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
  try {
    return decodeURIComponent(last).replace(/\s+/g, " ").trim() || url.hostname;
  } catch {
    return last.slice(0, 200);
  }
}
function fileLabel(url: URL) {
  return documentTitle(url)
    .replace(/\.pdf$/i, "")
    .replace(/[_+-]+/g, " ")
    .trim()
    .slice(0, 200);
}
function titleFor(url: URL, label: string, heading = "") {
  const title = label.trim();
  const file = fileLabel(url);
  const name = heading.trim();
  const context =
    name &&
    !generic.test(name) &&
    !/^(?:bids?|open bids|procurement|opportunities|documents|current solicitations|downloads)$/i.test(
      name,
    );
  const numbered = title.match(
    /^(?:(?:view|open|download)\s+)?(?:solicitation|rf[qp]|ifb|bid)\s+(?:no\.?\s*|#\s*)?([\w.-]*\d[\w.-]*)$/i,
  );
  if (numbered && /\.pdf$/i.test(url.pathname)) {
    const name = documentTitle(url)
      .replace(/\.pdf$/i, "")
      .replace(/[_+]+/g, " ");
    const at = name.toLowerCase().indexOf(numbered[1].toLowerCase());
    if (at >= 0 && /[a-z]{4,}/i.test(name.slice(at + numbered[1].length)))
      return name.slice(0, 300);
  }
  if (generic.test(title)) {
    if (context && (bid.test(name) || !/[a-z]{4}/i.test(file))) return name;
    if (/[a-z]{3}/i.test(file) && !generic.test(file)) return file;
    if (context) return name;
  }
  if (context && /^addend(?:um|a)\b/i.test(title) && !name.includes(title))
    return `${name} · ${title}`.slice(0, 500);
  return title || file || url.hostname;
}

function listingURL(address: string) {
  const url = URL.parse(address);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return;
  if (!/^#!?\//.test(url.hash)) url.hash = "";
  return url;
}

/** Drop links back to this page and unrelated navigation before spending a
 * match on them. A weakly described opportunity still goes to review. */
export function boardLinks(source: string, links: (Link & { heading?: string })[]): Link[] {
  const page = listingURL(source);
  const rows = new Map<string, Link>();
  for (const entry of links) {
    const url = listingURL(entry.url);
    if (!url || page?.href === url.href) continue;
    if (
      url.origin === page?.origin &&
      url.pathname === page.pathname &&
      url.searchParams.has("oc_lang")
    )
      continue;
    const text = `${entry.title} ${fileLabel(url)}`;
    const pdf = /\.pdf$/i.test(url.pathname);
    if (!pdf && !bid.test(text) && !bid.test(url.pathname)) continue;
    if (
      !bid.test(text) &&
      (/\b(?:job posting|job description|employment application|(?:current|session|meeting) agenda|meeting minutes)\b/i.test(
        text,
      ) ||
        /^(?:(?:staff|county|department|phone) )?directory(?: \(downloadable\))?$/i.test(
          entry.title.trim(),
        ))
    )
      continue;
    const title = titleFor(url, entry.title, entry.heading);
    const previous = rows.get(url.href);
    if (!previous || generic.test(previous.title)) rows.set(url.href, { url: url.href, title });
  }
  return [...rows.values()];
}
export interface Lead extends Link {
  match: "Likely" | "Review";
  why: string;
  origin: string;
  assessed?: boolean;
  attachments?: Link[];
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
/** Pair only explicitly labelled companions with one unambiguous main
 * document on the same buyer page. Search results from the web stay separate. */
function packets(rows: Lead[], origin: string) {
  const page = listingURL(origin);
  if (page?.protocol !== "https:") return rows;
  const groups = new Map<string, { title: string; main: Lead[]; extra: Lead[] }>();
  for (const lead of rows) {
    const url = new URL(lead.url);
    if (url.origin !== page.origin || !/\.pdf$/i.test(url.pathname)) continue;
    const pieces = lead.title.match(
      /^(.+?)\s+[-–—·|]\s+(bid documents?|bid packet|bid package|legal notice|advertisement for bids|addendum\s+#?\d+)$/i,
    );
    if (!pieces) continue;
    const title = pieces[1].trim();
    if (title.split(/\s+/).length < 3 || generic.test(title)) continue;
    const key = title.replace(/\s+/g, " ").toLowerCase();
    const group = groups.get(key) ?? { title, main: [], extra: [] };
    (/^bid /i.test(pieces[2]) ? group.main : group.extra).push(lead);
    groups.set(key, group);
  }
  const included = new Set<string>();
  for (const { title, main, extra } of groups.values()) {
    if (main.length !== 1 || !extra.length || extra.length > 5) continue;
    const first = main[0];
    first.title = title;
    first.attachments = extra.map(({ title, url }) => ({ title, url }));
    for (const file of extra) included.add(file.url);
  }
  return rows.filter((l) => !included.has(l.url));
}
export function documentsFor(l: Lead): Link[] {
  return [{ url: l.url, title: l.title }, ...(l.attachments ?? [])];
}
export function rankLeads(profile: Business, links: Link[], origin = "Web search"): Lead[] {
  const unique = new Map<string, Lead>();
  for (const entry of links) {
    if (!link.safeParse(entry).success) continue;
    const url = listingURL(entry.url);
    if (!url) continue;
    const title = titleFor(url, entry.title);
    const text = `${title} ${fileLabel(url)}`.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
    const offer = profile.offers.find((o) =>
      o
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .every((w) => text.split(" ").includes(w)),
    );
    const lead: Lead = {
      url: url.href,
      title,
      origin,
      assessed: false,
      match: offer ? "Likely" : "Review",
      why: offer
        ? `The listing mentions ${offer}. Verify the requirements in the packet.`
        : "The title alone doesn’t establish fit. Check the scope before ruling it out.",
    };
    if (!unique.has(url.href) || offer) unique.set(url.href, lead);
  }
  return packets([...unique.values()], origin).sort((a, b) => a.match.localeCompare(b.match));
}
