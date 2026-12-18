import { z } from "zod";
import { zoneFrom } from "./deadlines.ts";
import type { Change, ClaimRow, FileVersion } from "./ledger.ts";
import type { Routing } from "./policy.ts";
import type { Section } from "./types.ts";

// A model leaves a field out or gives null where it has nothing to say; both mean nothing.
const cited = {
  claims: z
    .array(z.number())
    .nullish()
    .transform((value) => value ?? []),
};
const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");
const flag = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false);

/** The brief as the model gives it: every item names the numbered claims it rests on. */
const briefReply = z.object({
  solicitation: z.object({ district: text, number: text, title: text, ...cited }).default({
    district: "",
    number: "",
    title: "",
    claims: [],
  }),
  sites: z.array(z.object({ name: z.string(), ...cited })).default([]),
  scope: z
    .array(z.object({ site: text, work: z.string(), basis: text, by: text, ...cited }))
    .default([]),
  events: z
    .array(z.object({ name: z.string(), when: text, mandatory: flag, ...cited }))
    .default([]),
  requirements: z
    .array(z.object({ text: z.string(), binds: text, when: text, ...cited }))
    .default([]),
  changes: z.array(z.object({ text: z.string(), ...cited })).default([]),
  open: z.array(z.object({ question: z.string(), why: text, ...cited })).default([]),
  missing: z.array(z.object({ document: z.string(), where: text, ...cited })).default([]),
  recommendation: z
    .object({ action: text, reason: text, ...cited })
    .default({ action: "", reason: "", claims: [] }),
});

type Reply = z.infer<typeof briefReply>;
type Sourced<T> = Omit<T, "claims"> & { claimIds: string[] };

/** How much of the solicitation's documents the brief rests on. */
export type Coverage = "all identified files checked" | "partial" | "source unavailable";

/** A file or part of one that could not be read: an open gap, never proof of absence. */
export interface Gap {
  file: string;
  url: string;
  problem: string;
}

/** A change of who is responsible for some work, and what the desk did about it. */
export interface Routed {
  work: string;
  from: string;
  to: string;
  routing: Routing;
}

/** The brief as kept: every item points at the claims, and so the passages, behind it. */
export interface Brief {
  tree?: import("./decision.ts").DecisionTree;
  priority?: string;
  /** Exact versions in packet order. Older briefs without this list must be regenerated. */
  fileIds?: string[];
  solicitation: Sourced<Reply["solicitation"]>;
  sites: Sourced<Reply["sites"][number]>[];
  scope: Sourced<Reply["scope"][number]>[];
  events: (Sourced<Reply["events"][number]> & { zone?: string })[];
  requirements: Sourced<Reply["requirements"][number]>[];
  changes: Sourced<Reply["changes"][number]>[];
  open: Sourced<Reply["open"][number]>[];
  /**
   * Documents the packet names or belongs to that were not among those checked: the rest
   * of an excerpt, a manual, plans. Each is unverified, never taken as saying nothing.
   */
  missing: Sourced<Reply["missing"][number]>[];
  recommendation: Sourced<Reply["recommendation"]>;
  coverage: Coverage;
  /** How the desk read and wrote when this was made; a brief made another way does not stand. */
  made: string;
  gaps: Gap[];
  /** Files the owner attached, by title. The desk did not fetch these. */
  supplied: string[];
  /** What became of each change of responsibility under the company's rules. */
  routing: Routed[];
}

/**
 * Holds a drafted brief to its sources. An item keeps only the claim numbers that exist,
 * and an item left with none is dropped: nothing reaches the estimator without a passage
 * behind it. The recommendation may rest on no claim only when it says a question is open.
 */
function sourced(
  reply: Reply,
  evidence: Evidence[],
): Omit<
  Brief,
  "coverage" | "made" | "gaps" | "supplied" | "routing" | "fileIds" | "tree" | "priority"
> {
  const ids = (numbers: number[]) => [
    ...new Set(numbers.flatMap((n) => evidence[n - 1]?.claimIds ?? [])),
  ];
  const keep = <T extends { claims: number[] }>(items: T[]): Sourced<T>[] =>
    items.flatMap(({ claims, ...rest }) => {
      const claimIds = ids(claims);
      return claimIds.length ? [{ ...rest, claimIds } as Sourced<T>] : [];
    });
  const one = <T extends { claims: number[] }>({ claims, ...rest }: T): Sourced<T> =>
    ({ ...rest, claimIds: ids(claims) }) as Sourced<T>;
  const solicitation = one(reply.solicitation);
  if (
    /^(?:not (?:stated|provided|specified|given|shown|listed|identified)|none|unknown|n\/?a|no (?:solicitation |bid |rfp )?number)\b/i.test(
      solicitation.number.trim(),
    )
  )
    solicitation.number = "";
  const recommendation = one(reply.recommendation);
  const unsourced = recommendation.claimIds.length === 0;
  return {
    solicitation: solicitation.claimIds.length
      ? solicitation
      : { district: "", number: "", title: "", claimIds: [] },
    sites: keep(reply.sites),
    scope: keep(reply.scope),
    events: keep(reply.events).map((event) => {
      const zone = zoneFrom(
        event.when,
        evidence.flatMap((e) =>
          e.quote && e.claimIds.some((id) => event.claimIds.includes(id)) ? [e.quote] : [],
        ),
      );
      return zone ? { ...event, zone } : event;
    }),
    requirements: keep(reply.requirements),
    changes: keep(reply.changes),
    open: keep(reply.open),
    missing: keep(reply.missing),
    // A recommendation with nothing behind it can only be to find out more.
    recommendation: unsourced
      ? {
          action: "resolve a question",
          reason: "Nothing verified supports a recommendation yet.",
          claimIds: [],
        }
      : recommendation,
  };
}

export interface Evidence {
  text: string;
  quote?: string;
  claimIds: string[];
}

const topics: Record<Section, string[]> = {
  solicitation: ["identity"],
  sites: ["identity"],
  scope: ["scope", "responsibility", "precedence"],
  events: ["dates", "precedence"],
  requirements: ["requirements", "precedence", "dates"],
  changes: ["precedence", "dates"],
  missing: ["completeness", "precedence", "identity"],
  open: [],
  recommendation: [],
};

/** Include both sides of relevant comparisons. Numbers are local to this section. */
export function evidenceFor(
  section: Section,
  claims: ClaimRow[],
  changes: Change[],
  files: FileVersion[],
) {
  const relevant = changes.filter(
    (change) =>
      section === "changes" ||
      (section === "open" && change.kind === "conflict") ||
      topics[section].includes(change.topic),
  );
  const compared = new Set(relevant.flatMap((change) => [change.older, change.newer]));
  const titles = new Map(files.map((file) => [file.id, file.title]));
  // The reader sorts by what it was asked, but a claim can serve several jobs.
  // A mandatory walk is both an event and a requirement, for example.
  const present = new Set(claims.map((claim) => claim.topic));
  const sites = new Set<string>();
  const shown = claims.filter((claim) => {
    if (topics[section].includes(claim.topic) || compared.has(claim.id)) return true;
    switch (section) {
      case "events":
        return !!(claim.event || claim.when);
      case "requirements":
        return (
          claim.topic === "completeness" &&
          /\b(forms?|submit|include|attach|return|provide|signatures?)\b/i.test(claim.text)
        );
      case "missing":
        return claim.topic === "dates" && /\baddend(um|a)\b/i.test(claim.text);
      case "scope":
        return !present.has("scope") && claim.topic === "identity";
      case "solicitation":
      case "sites":
        // Drawing-only packets can identify the job solely in site annotations.
        if (present.has("identity") || !claim.site || sites.has(claim.site)) return false;
        sites.add(claim.site);
        return true;
      default:
        return false;
    }
  });
  const evidence: Evidence[] = shown.map((claim) => {
    const details = [
      `[${claim.topic}]`,
      claim.text,
      claim.site && `[site: ${claim.site}]`,
      claim.event && `[event: ${claim.event}]`,
      claim.when && `[when: ${claim.when}]`,
      `(${titles.get(claim.fileId)})`,
    ];
    // A summary may omit a heading, a time zone or the exact wording of
    // submission instructions. Keep the original with the items it governs.
    const routing =
      /@|https?:|\b(subject line|submit|sealed|mail|portal|deliver to|receipt|due by|addend(?:um|a)|acknowledge|bid security|licen[cs]e|mandatory)\b/i;
    if (
      (section === "scope" && claim.topic === "scope") ||
      (section === "requirements" && (shown.length <= 100 || routing.test(claim.quote))) ||
      (section === "events" && (claim.when || claim.event))
    ) {
      details.push(`Passage: ${JSON.stringify(claim.quote)}`);
    }
    return {
      text: details.filter(Boolean).join(" "),
      claimIds: [claim.id],
      ...(section === "events" ? { quote: claim.quote } : {}),
    };
  });
  const numbers = new Map(shown.map((claim, i) => [claim.id, i + 1]));
  const notes = relevant
    .map(
      (change) =>
        `- ${change.kind === "conflict" ? "Unresolved conflict" : "Changed"} (claims ${numbers.get(change.older)} and ${numbers.get(change.newer)}): ${change.note}`,
    )
    .join("\n");
  return { evidence, notes };
}

export type Draft = ReturnType<typeof sourced>;

/** Discard any other sections the model volunteered before parsing or saving. */
export function partOf(
  section: Section,
  reply: Record<string, unknown>,
  evidence: Evidence[],
): Partial<Draft> {
  if (evidence.length && !(section in reply)) throw new Error(`Missing bid section: ${section}`);
  const parsed = briefReply.parse({ [section]: reply[section] });
  if (section === "sites" && Array.isArray(reply.siteQuestions)) {
    const questions = briefReply.parse({ open: reply.siteQuestions });
    return { sites: sourced(parsed, evidence).sites, open: sourced(questions, evidence).open };
  }
  const part = sourced(parsed, evidence)[section];
  return { [section]: part };
}

/** Later jobs cite numbered items. Each resolves to the original checked claims. */
export function summarized(part: Partial<Draft>): Evidence[] {
  return Object.entries(part).flatMap(([key, value]) =>
    (Array.isArray(value) ? value : [value]).flatMap(({ claimIds, ...item }) =>
      claimIds.length ? [{ text: `${key}: ${JSON.stringify(item)}`, claimIds }] : [],
    ),
  );
}

/** What could not be read, and so how far the brief can be trusted to be whole. */
export function gapsOf(
  files: FileVersion[],
  unreadable: Map<string, number[]>,
  /** How many documents the packet names that were not among those checked. */
  notChecked: number,
): { coverage: Coverage; gaps: Gap[] } {
  const gaps: Gap[] = [];
  for (const file of files) {
    if (file.status === "unavailable") {
      gaps.push({
        file: file.title,
        url: file.url,
        problem: `Could not be fetched (${file.problem}).`,
      });
      continue;
    }
    if (!file.pages) {
      gaps.push({
        file: file.title,
        url: file.url,
        problem: file.problem || "No readable document.",
      });
      continue;
    }
    const pages = unreadable.get(file.id) ?? [];
    if (pages.length) {
      const listed =
        pages.length > 12
          ? `${pages.slice(0, 12).join(", ")} and ${pages.length - 12} more`
          : pages.join(", ");
      gaps.push({
        file: file.title,
        url: file.url,
        problem: `${pages.length} of ${file.pages} pages have no text to read (scans or drawings): ${listed}.`,
      });
    }
  }
  const fetched = files.filter((file) => file.status !== "unavailable");
  const coverage: Coverage =
    files.length > 0 && fetched.length === 0
      ? "source unavailable"
      : gaps.length || notChecked
        ? "partial"
        : "all identified files checked";
  return { coverage, gaps };
}
