import type { RunStatus } from "../store/store.ts";

// What a run is busy with, how far along it is, and when to tell the owner about it.

export type Work = "researching" | "rewriting";

interface Decided {
  answer: string | null;
  assumption: string;
}

/**
 * A run is at work while it researches, and again after the draft once every decision
 * is in: it then follows up the ones that changed and rewrites the report.
 */
export function workOf(run: { status: string; parked: Decided[] }): Work | null {
  if (run.status === "running") return "researching";
  const decided = run.parked.length > 0 && run.parked.every((p) => p.answer !== null);
  return run.status === "waiting" && decided ? "rewriting" : null;
}

/** How far along the work is, strictly between 0 and 1. */
export function progressOf(
  run: {
    status: string;
    parked: Decided[];
    steps: { kind: string; status: string }[];
    createdMs: number;
    deadlineMs: number;
  },
  nowMs: number,
): number {
  let done: number;
  if (workOf(run) === "rewriting") {
    // After the draft: one follow-up for each decision that changed, then the rewrite.
    const changed = run.parked.filter((p) => p.answer !== p.assumption).length;
    const draft = run.steps.findIndex((step) => step.kind === "report");
    const since = run.steps.slice(draft + 1).filter((step) => step.status !== "running").length;
    done = since / (changed + 1);
  } else {
    done = (nowMs - run.createdMs) / (run.deadlineMs - run.createdMs);
  }
  return Math.min(0.97, Math.max(0.03, done));
}

interface Seen {
  status: RunStatus;
  work: Work | null;
}

/** What to tell the owner when a run goes from `before` to `after`, if anything. */
export function announcement(
  before: Seen | undefined,
  after: Seen,
  question: string,
  decisions: number,
  stoppedEarly: "allowance" | "limit" | null = null,
): { title: string; body: string } | null {
  if (!before?.work || after.work) return null;
  // The owner should hear that the night was cut short, and that it was to spare them.
  const why =
    stoppedEarly === "allowance"
      ? "I stopped early to keep within your ChatGPT allowance. "
      : stoppedEarly === "limit"
        ? "I stopped early: ChatGPT's usage limit ran out. "
        : "";
  const say = (title: string) => ({ title, body: `${why}${question}` });
  if (after.status === "failed") return say("I could not finish this one");
  if (after.status === "waiting") {
    const need = decisions === 1 ? "1 decision needs you" : `${decisions} decisions need you`;
    return say(`A draft is ready, and ${need}`);
  }
  if (after.status !== "done") return null;
  return say(
    before.work === "rewriting"
      ? "Your report is rewritten with your decisions"
      : "Your report is ready",
  );
}
