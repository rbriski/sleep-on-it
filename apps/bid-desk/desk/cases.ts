import type { Brief } from "./brief.ts";
import { recommendationFor } from "./decision.ts";
import type { Opinion, ResponseDraft } from "./response.ts";

export type Question = Brief["open"][number];
export type DecisionCase = Question & {
  title: string;
  sections: string[];
  level: "blocking" | "important" | "background";
  options: { answer: string; effect: string }[];
  opinion?: Opinion;
  internal?: boolean;
  primary?: boolean;
};
export const batchSize = 5;
export function pendingCases(d: ResponseDraft | undefined, answers: Record<string, string>) {
  return (d?.cases ?? [])
    .filter((c) => c.level !== "background" && !Object.hasOwn(answers, c.question))
    .sort((a, b) => Number(b.level === "blocking") - Number(a.level === "blocking"));
}
export function reviewNotes(d: ResponseDraft | undefined, answers: Record<string, string>) {
  if (!d?.audit) return;
  const pending = new Set(pendingCases(d, answers).map((c) => c.question));
  return d.audit.filter((item) => !pending.has(item));
}
export function forSection(d: ResponseDraft, answers: Record<string, string>, id: string) {
  return pendingCases(d, answers).filter((c) => c.sections.includes(id));
}
export function enumerate(b: Brief): DecisionCase[] {
  const seen = new Map<string, DecisionCase>();
  const advice = recommendationFor(b, {});
  for (const q of b.open) {
    const name = q.question.trim();
    if (!name) continue;
    const previous = seen.get(name);
    if (previous) {
      previous.claimIds = [...new Set([...previous.claimIds, ...q.claimIds])];
      continue;
    }
    const primary = q.question === advice.trigger?.question;
    seen.set(name, {
      ...q,
      question: name,
      title: name,
      primary,
      level: primary ? "blocking" : "important",
      options: primary ? advice.paths.map((p) => ({ answer: p.answer, effect: p.reason })) : [],
      sections: [],
    });
  }
  return Array.from(seen.values());
}
// Missing impact mapping is a reason to recheck the entire draft.
export function unapplied(d: ResponseDraft, answers: Record<string, string>) {
  const changed = Object.keys({ ...d.basis.answers, ...answers }).filter(
    (q) => d.basis.answers[q] !== answers[q],
  );
  const all = d.sections.map((p) => p.id);
  if (!changed.length) return [];
  const ids = new Set<string>();
  for (const q of changed) {
    const decision = d.cases.find((c) => c.question === q);
    if (!decision?.sections.length) return all;
    for (const id of decision.sections) ids.add(id);
  }
  return [...ids];
}
export function affected(d: ResponseDraft, answers: Record<string, string>) {
  const pending = unapplied(d, answers);
  return pending.length ? pending : d.sections.map((p) => p.id);
}
export function questionSet(b: Brief, d?: ResponseDraft): Question[] {
  return [...enumerate(b), ...(d?.cases?.filter((c) => c.internal) ?? [])];
}
