import type { Brief } from "./brief.ts";
import { type DecisionCase, enumerate, forSection, pendingCases, reviewNotes } from "./cases.ts";
import { recommendationFor } from "./decision.ts";
import type { Ledger } from "./ledger.ts";
import type { Choice, Job } from "./portfolio.ts";
import type { Business } from "./profile.ts";

export type Specialist = "scope" | "qualifications" | "terms" | "estimating";
export type Plan = { id: string; title: string; clerk: Specialist; instruction: string };
export type Finding = { text: string; claimIds: string[] };
export type Basis = {
  business: Business;
  questions: DecisionCase[];
  evidence: Finding[];
  answers: Record<string, string>;
  precedents: string[];
  gaps: string[];
  question?: string;
  advice: string;
};
export interface Opinion {
  stance: string;
  reason?: string;
  recommend?: Choice["action"];
  opportunity: string;
  risk: string;
  unknown: string;
  reverse: string;
  alternatives: string[];
  sources: number[];
}
export type Copy = {
  text: string;
  status: "waiting" | "writing" | "checking" | "checked" | "review" | "blocked";
  reason: string;
  sources: number[];
  manual?: boolean;
  at: number;
  references: string[];
};
export interface Part extends Plan, Copy {
  findings?: { label?: string; text: string; missing: string; sources: number[] };
  proposal?: Copy;
  history: Copy[];
}
export interface ResponseDraft {
  title: string;
  run: string;
  basis: Basis;
  cases: DecisionCase[];
  sections: Part[];
  opinion?: Opinion;
  audit?: string[];
  comments: {
    question: string;
    answer: string;
    sources: number[];
    earlier?: boolean;
    run?: string;
  }[];
}
export function responseFor(db: Ledger, id: string) {
  return db.get<ResponseDraft>("response", id);
}
export function contextFor(
  db: Ledger,
  id: string,
  b: Brief,
  p: Business,
  answers: Record<string, string>,
): Basis {
  const evidence: Finding[] = [];
  const add = (kind: string, rows: { claimIds: string[] }[]) => {
    for (const row of rows) {
      const { claimIds, ...facts } = row;
      if (claimIds.length)
        evidence.push({
          text: `${kind} · ${Object.values(facts)
            .filter((v) => typeof v === "string" && v)
            .join(" · ")}`,
          claimIds,
        });
    }
  };
  add("Project", [b.solicitation]);
  add("Location", b.sites);
  add("Scope", b.scope);
  add("Deadline", b.events);
  add("Requirement", b.requirements);
  add("Change", b.changes);
  add("Question", b.open);
  add("Missing", b.missing);
  const gaps = [
    ...b.gaps.map((g) => `${g.file} · ${g.problem}`),
    ...b.missing.map((m) => m.document),
  ];
  const previous = responseFor(db, id);
  if (previous && !samePacket(previous, { business: p, evidence, gaps })) {
    // A new packet can ask the same business question on a different basis.
    const packet = new Set(b.open.map((q) => q.question.trim()));
    answers = Object.fromEntries(Object.entries(answers).filter(([q]) => packet.has(q)));
  }
  const advice = recommendationFor(b, answers);
  const focus = new Set(
    evidence
      .map((x) => x.text)
      .join(" ")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((x) => x.length >= 5),
  );
  const precedents = db
    .all<Job>("job")
    .flatMap((job) => {
      if (job.id === id || !job.run) return [];
      const origin =
        db.get<{ business?: Business }>("profileHistory", String(job.profileVersion))?.business ??
        responseFor(db, job.id)?.basis.business;
      if (origin && origin.name.trim().toLowerCase() !== p.name.trim().toLowerCase()) return [];
      const prior = db.brief(job.run);
      if (!prior) return [];
      const brief = JSON.parse(prior) as Brief;
      const choice = db.get<Choice>("choice", job.id);
      const notes = db
        .history(job.id)
        .filter((h) => h.what.startsWith("Answered "))
        .slice(-3)
        .map((h) => `${h.what} ${String(h.detail)}`);
      const what = brief.scope
        .slice(0, 5)
        .map((s) => s.work)
        .join(", ");
      const terms = new Set(
        `${job.title} ${what} ${brief.solicitation.district} ${brief.changes.map((c) => c.text).join(" ")}`
          .toLowerCase()
          .split(/[^\p{L}\p{N}]+/u),
      );
      const score = [...terms].filter((t) => focus.has(t)).length;
      if (!score) return [];
      return [
        {
          score,
          text: [
            job.title,
            what,
            choice ? `${choice.action} — ${choice.why}` : "No recorded decision",
            ...notes,
          ]
            .join(" · ")
            .slice(0, 900),
        },
      ];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((p) => p.text);
  return {
    business: p,
    questions: enumerate(b),
    evidence,
    answers,
    precedents,
    gaps,
    question: advice.blocker?.question,
    advice: `${advice.action} · ${advice.reason}`,
  };
}

export function sectionsFor(ctx: Basis): Plan[] {
  const has = (kind: string) => ctx.evidence.some((e) => e.text.startsWith(`${kind} ·`));
  const parts: Plan[] = [];
  const add = (id: string, title: string, clerk: Specialist, instruction: string) =>
    parts.push({ id, title, clerk, instruction });
  if (ctx.business.qualifications || ctx.business.references || has("Requirement"))
    add(
      "qualifications",
      "Qualifications",
      "qualifications",
      "Compare documented capabilities to eligibility and experience requirements. Flag unverified credentials.",
    );
  add(
    "scope",
    "Scope of work",
    "scope",
    "Describe goods, services or work, inclusions, exclusions and delivery responsibilities. Apply confirmed clarifications.",
  );
  if (has("Deadline"))
    add(
      "schedule",
      "Schedule",
      "scope",
      "List dates in chronological order, distinguishing obligations, deadlines and delivery milestones. One line per date.",
    );
  add(
    "pricing",
    "Pricing",
    "estimating",
    "Itemize known quantities and unit costs, allowances, exclusions, missing quotes and estimates. Do not invent rates or approve a final price. One line per item.",
  );
  if (has("Requirement") || has("Change"))
    add(
      "terms",
      "Terms and exceptions",
      "terms",
      "Identify exceptions, commercial exposure, delivery constraints, addenda and specific clauses warranting professional review. Do not give legal assurances.",
    );
  add(
    "submission",
    "Submission checklist",
    "qualifications",
    "List every required attachment, signature and acknowledgement with its source. Never say submitted or attached without evidence.",
  );
  return parts;
}
function copy(p: Copy): Copy {
  const { text, status, reason, sources, manual, at, references } = p;
  return { text, status, reason, sources, manual, at, references };
}
export function revise(d: ResponseDraft, part: Plan & Copy, at: number): ResponseDraft {
  const sections = d.sections.map((old) => {
    if (old.id !== part.id) return old;
    const proposed = { ...copy(part), manual: false, at };
    if (old.manual)
      return {
        ...old,
        status: "review" as const,
        reason: "Your edit is preserved. Compare the new suggestion.",
        proposal: proposed,
      };
    const changed = old.text && old.text !== part.text;
    return { ...old, ...proposed, history: changed ? [...old.history, copy(old)] : old.history };
  });
  return { ...d, sections };
}
export function edit(
  d: ResponseDraft,
  id: string,
  text: string,
  at: number,
  useProposal = false,
): ResponseDraft {
  const old = d.sections.find((s) => s.id === id);
  if (!old || (!text.trim() && !useProposal)) throw Error("Enter a response for this section.");
  if (useProposal && !old.proposal) throw Error("No new proposal to accept.");
  const replacement: Copy =
    useProposal && old.proposal
      ? old.proposal
      : {
          ...copy(old),
          text: text.trim(),
          status: "review",
          manual: true,
          reason: "Edited by you. Check this wording against the source.",
        };
  return {
    ...d,
    audit: undefined,
    sections: d.sections.map((s) =>
      s.id === id
        ? { ...s, ...replacement, at, proposal: undefined, history: [...s.history, copy(s)] }
        : s,
    ),
  };
}
export function samePacket(d: ResponseDraft, b: Pick<Basis, "business" | "evidence" | "gaps">) {
  return (
    !!d.cases &&
    JSON.stringify([d.basis.evidence, d.basis.gaps, d.basis.business]) ===
      JSON.stringify([b.evidence, b.gaps, b.business])
  );
}
export function beginDraft(
  title: string,
  run: string,
  basis: Basis,
  prior?: ResponseDraft,
): ResponseDraft {
  const plans = sectionsFor(basis);
  const same = prior && samePacket(prior, basis);
  for (const previous of prior?.sections ?? [])
    if (!plans.some((p) => p.id === previous.id) && previous.manual) plans.push(previous);
  return {
    title,
    run,
    basis,
    cases: same ? prior.cases : basis.questions,
    comments: prior?.comments.map((c) => (same ? c : { ...c, sources: [], earlier: true })) ?? [],
    sections: plans.map((plan) => {
      const old = prior?.sections.find((s) => s.id === plan.id);
      if (old)
        return {
          ...old,
          status: old.manual ? "review" : "waiting",
          reason: "Earlier wording. Rechecking against the latest information.",
          sources: [],
          findings: undefined,
          proposal: undefined,
        };
      return {
        ...plan,
        status: "waiting",
        reason: "Waiting for evidence",
        text: "",
        at: 0,
        sources: [],
        history: [],
        references: [],
      };
    }),
  };
}
export function illustrative(value: string) {
  return /\b(?:fictional|hypothetical|illustrative|mock quote|example only)\b/i.test(value);
}

/** An input cost or a mock quote is not a selling price. Catch copied dollar
 * amounts even when the Writer changes punctuation or currency notation.
 * Applies only to generated wording. A person's edits always stay intact. */
export function customerCopy(b: Basis, text: string) {
  const money = /(?:\$|\bUSD\s*)\s*((?:\d[\d,]*)?(?:\.\d+)|\d[\d,]*)/gi;
  const value = (n: string) => Number(n.replaceAll(",", ""));
  const withheld = new Set<number>();
  const collect = (s: string) => {
    for (const [, amount] of s.matchAll(money)) withheld.add(value(amount));
  };
  collect(b.business.preferences);
  collect(b.business.risk);
  for (const line of [b.business.pricing, ...Object.values(b.answers)]) {
    if (illustrative(line)) collect(line);
    for (const clause of line.split(/(?<=[.!?;])\s+|\n+/)) {
      if (
        /\b(?:private|internal|wholesale|supplier|material[s]?[- ]only|cost basis|our cost|profit margin|do not disclose|unverified|not for disclosure)\b/i.test(
          clause,
        )
      )
        collect(clause);
    }
  }
  if (!withheld.size) return text;
  // A price line can include both an unapproved monthly rate and its
  // extension. Masking just the rate still discloses it through division.
  // Preserve independently supplied figures such as a buyer's bid security.
  const supplied = new Set<number>();
  for (const s of [
    b.business.pricing,
    ...Object.values(b.answers),
    ...b.evidence.map((e) => e.text),
  ])
    for (const [, n] of s.matchAll(money)) supplied.add(value(n));
  return text
    .split("\n")
    .map((line) => {
      const pending =
        /\[pending\]/i.test(line) ||
        [...line.matchAll(money)].some(([, n]) => withheld.has(value(n)));
      if (!pending) return line;
      return line.replace(money, (original, n: string) =>
        withheld.has(value(n)) || !supplied.has(value(n)) ? "[pending]" : original,
      );
    })
    .join("\n");
}

export function exportResponse(d: ResponseDraft) {
  return [
    `DRAFT — ${d.title}`,
    d.basis.business.name,
    "For review. No bid has been submitted.",
    ...d.sections.map((s, i) =>
      [
        `${i + 1}. ${s.title}`,
        (s.manual ? s.text : customerCopy(d.basis, s.text)) || "[Awaiting information]",
        ...forSection(d, d.basis.answers, s.id).map((c) => `[Pending — ${c.title}]`),
        s.status !== "checked" ? "[Review needed]" : "",
        ...s.references.map((r) => `Source — ${r}`),
      ]
        .filter(Boolean)
        .join("\n"),
    ),
    "INTERNAL REVIEW · Remove before sharing",
    ...d.sections
      .filter((s) => s.status !== "checked" && s.reason)
      .map((s) => `${s.title} — ${s.reason}`),
    ...pendingCases(d, d.basis.answers).map((c) => `Open — ${c.question}`),
    ...d.basis.gaps,
    ...(reviewNotes(d, d.basis.answers) ?? ["Final review pending."]),
    ...Object.entries(d.basis.answers).map(([q, a]) => `${q} — ${a}`),
  ].join("\n\n");
}
