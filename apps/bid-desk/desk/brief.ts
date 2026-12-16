import { z } from "zod";
import type { FileVersion } from "./ledger.ts";
import type { Routing } from "./policy.ts";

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
export const briefReply = z.object({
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
  solicitation: Sourced<Reply["solicitation"]>;
  sites: Sourced<Reply["sites"][number]>[];
  scope: Sourced<Reply["scope"][number]>[];
  events: Sourced<Reply["events"][number]>[];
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
export function sourced(
  reply: Reply,
  idOf: (number: number) => string | undefined,
): Omit<Brief, "coverage" | "made" | "gaps" | "supplied" | "routing"> {
  const ids = (numbers: number[]) => [
    ...new Set(numbers.map(idOf).filter((id): id is string => id !== undefined)),
  ];
  const keep = <T extends { claims: number[] }>(items: T[]): Sourced<T>[] =>
    items.flatMap(({ claims, ...rest }) => {
      const claimIds = ids(claims);
      return claimIds.length ? [{ ...rest, claimIds } as Sourced<T>] : [];
    });
  const one = <T extends { claims: number[] }>({ claims, ...rest }: T): Sourced<T> =>
    ({ ...rest, claimIds: ids(claims) }) as Sourced<T>;
  const solicitation = one(reply.solicitation);
  const recommendation = one(reply.recommendation);
  const unsourced = recommendation.claimIds.length === 0;
  return {
    solicitation: solicitation.claimIds.length
      ? solicitation
      : { district: "", number: "", title: "", claimIds: [] },
    sites: keep(reply.sites),
    scope: keep(reply.scope),
    events: keep(reply.events),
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
