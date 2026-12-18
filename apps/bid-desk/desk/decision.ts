import type { Brief } from "./brief.ts";

export const priorities = ["Overall fit", "Pricing risk", "Qualifications", "Deadlines"] as const;
const actions = [
  "review for estimate",
  "resolve a question",
  "explore as a sub",
  "recommend pass",
] as const;
interface Path {
  answer: string;
  action: (typeof actions)[number];
  reason: string;
}
export interface DecisionTree {
  question: number;
  paths: Path[];
}

/** The only executable part of a model suggestion is a reference to an existing question.
 * Paths change advice only. No model output becomes a command or a policy. */
export function branchFor(
  value: unknown,
  b: Pick<Brief, "recommendation" | "open">,
): DecisionTree | undefined {
  if (!value || typeof value !== "object" || !b.recommendation.claimIds.length) return;
  const { question, paths } = value as Partial<DecisionTree>;
  if (
    !question ||
    !Number.isInteger(question) ||
    !Array.isArray(paths) ||
    paths.length < 2 ||
    paths.length > 4
  )
    return;
  const q = b.open[question - 1];
  if (!q?.claimIds.length || !q.question.trim() || q.question.length > 500) return;
  const clean: Path[] = [];
  for (const p of paths) {
    if (
      !p ||
      !actions.includes(p.action) ||
      typeof p.answer !== "string" ||
      typeof p.reason !== "string"
    )
      return;
    const answer = p.answer.trim(),
      reason = p.reason.trim();
    if (
      !answer ||
      answer.length > 120 ||
      !reason ||
      reason.length > 500 ||
      clean.some((a) => a.answer.toLowerCase() === answer.toLowerCase())
    )
      return;
    clean.push({ answer, reason, action: p.action });
  }
  return { question, paths: clean };
}

export function recommendationFor(b: Brief, answers: Record<string, string>) {
  const tree = branchFor(b.tree, b);
  const original = b.recommendation;
  const trigger = tree
    ? b.open[tree.question - 1]
    : original.action.toLowerCase() === "resolve a question"
      ? b.open[0]
      : undefined;
  const answer =
    trigger && Object.hasOwn(answers, trigger.question.trim())
      ? answers[trigger.question.trim()]
      : undefined;
  const followed = answer ? tree?.paths.find((p) => p.answer === answer) : undefined;
  return {
    action: followed?.action ?? original.action,
    reason: followed?.reason ?? original.reason,
    blocker: answer ? undefined : trigger,
    trigger,
    answer,
    followed,
    paths: tree?.paths ?? [],
  };
}
