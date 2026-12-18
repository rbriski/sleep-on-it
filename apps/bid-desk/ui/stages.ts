import { pendingCases, unapplied } from "../desk/cases.ts";
import type { StepKind } from "../desk/ledger.ts";
import type { Item, State } from "../host/protocol.ts";

type Role = { id: StepKind; name: string; task: string; handoff: string };
const role = (id: StepKind, name: string, task: string, handoff: string): Role => ({
  id,
  name,
  task,
  handoff,
});
const clerks = [
  role(
    "find",
    "Bid finder",
    "Look for public solicitations in the profile’s region and on the buyer pages you choose.",
    "Matching clerk",
  ),
  role(
    "match",
    "Matching clerk",
    "Compare what the buyer wants with your offers, location and priorities. Keep uncertain matches for review.",
    "Collector",
  ),
  role(
    "collect",
    "Collector",
    "Fetch the PDFs you select or attach, identify changed versions and separate readable pages from scans and drawings.",
    "Sorter",
  ),
  role(
    "screen",
    "Sorter",
    "Tag each readable page for seven topics including trade scope, responsibilities, deadlines, requirements and missing documents. A title alone never rules out a bid.",
    "Reader",
  ),
  role(
    "read",
    "Reader",
    "Read each page for each relevant topic. Extract a claim, an exact passage and the site or date when stated.",
    "Checker",
  ),
  role(
    "check",
    "Checker",
    "Test whether the quote is really on the page and supports the claim. Only supported claims go forward.",
    "Comparer and Briefer",
  ),
  role(
    "compare",
    "Comparer",
    "Look for changes and conflicts where two or more files address the same topic. Check which revision takes precedence.",
    "Briefer",
  ),
  role(
    "brief",
    "Briefer",
    "Combine verified findings. Decide which uncertainty changes the recommendation and outline what each possible answer means.",
    "Specialist clerks and Decision analyst",
  ),
  role(
    "scope",
    "Scope",
    "Define the work, boundaries and timeline. Flag disputed responsibilities before pricing them.",
    "Response writer",
  ),
  role(
    "qualifications",
    "Qualifications",
    "Match credentials to requirements. Identify mandatory forms, proof still needed and deadlines.",
    "Response writer",
  ),
  role(
    "terms",
    "Terms",
    "Look for exceptions, contract risks and changes that warrant professional advice.",
    "Response writer",
  ),
  role(
    "estimating",
    "Estimator",
    "Identify quantities, costs and missing quotes. Leave unconfirmed prices open.",
    "Response writer",
  ),
  role(
    "assess",
    "Decision analyst",
    "Weigh opportunity, risk and alternatives using verified evidence, your profile and relevant prior decisions. Show what could reverse the call.",
    "You",
  ),
  role(
    "write",
    "Response writer",
    "Draft each section as its specialist finishes. Keep unknowns visible and preserve your edits.",
    "Compliance checker",
  ),
  role(
    "verify",
    "Compliance checker",
    "Read each draft section against its cited passages, your profile and your answers. Flag unsupported promises and remaining gaps.",
    "Final reviewer",
  ),
  role(
    "audit",
    "Final reviewer",
    "Check the full response for inconsistencies, omitted items and remaining commitments. You decide what to approve.",
    "You",
  ),
  role(
    "discuss",
    "Follow-up",
    "Revisit quoted passages and earlier findings to address your challenge without changing confirmed facts.",
    "You",
  ),
];
export function clerkName(id: StepKind) {
  return clerks.find((c) => c.id === id)?.name ?? "Clerk";
}
export type Stage = Role & {
  status:
    | "preview"
    | "waiting"
    | "running"
    | "done"
    | "skipped"
    | "reused"
    | "failed"
    | "attention";
  note: string;
  verified?: string[];
  stale?: boolean;
};
export const count = (n: number, word: string, plural = `${word}s`) =>
  `${n} ${n === 1 ? word : plural}`;
export function pageChecks(state: State, j: Item) {
  const d = j.draft;
  const open = pendingCases(d, j.answers);
  const profile = !state.demo && (j.profileVersion ?? 0) !== (state.settings.revision ?? 0);
  const changed = d ? unapplied(d, j.answers) : [];
  const stale = new Set<string>();
  const verified = new Set<string>();
  for (const p of d?.sections ?? []) {
    if (profile || j.error || changed.includes(p.id) || (j.draftError && !changed.length))
      stale.add(p.id);
    else if (p.status === "checked" && !open.some((q) => q.sections.includes(p.id)))
      verified.add(p.id);
  }
  return { stale, verified };
}
export function stages(state: State, j?: Item): Stage[] {
  const activity = j?.activity ?? {};
  const b = j?.brief;
  const open = pendingCases(j?.draft, j?.answers ?? {});
  const evidenceDone = !!b && !j?.pending && !j?.error;
  const parts = j?.draft?.sections ?? [];
  const checks = j && pageChecks(state, j);
  const ordered = clerks.filter((c) => {
    if (c.id === "discuss") return !!j?.draft?.comments.length;
    if (c.id === "find" || c.id === "match") return !j || !!j.listing || !!j.origin;
    return true;
  });
  return ordered.map((c): Stage => {
    const id = c.id;
    const result = (status: Stage["status"], note: string): Stage => ({
      ...c,
      status,
      note,
      verified:
        id === "verify"
          ? parts.filter((p) => checks?.verified.has(p.id)).map((p) => p.title)
          : undefined,
    });
    if (!j) {
      const preview: Partial<Record<StepKind, string>> = {
        find: "Public opportunities",
        match: "Fit with the business",
        collect: "Bid documents",
        screen: "Pages by topic",
        read: "Exact passages",
        check: "Evidence for each claim",
        compare: "Changes and conflicts",
        brief: "Bid recommendation",
        scope: "Work and schedule",
        qualifications: "Eligibility and forms",
        terms: "Exceptions and risks",
        estimating: "Costs and missing quotes",
        assess: "Your judgment calls",
        write: "Response sections",
        verify: "Facts and figures",
        audit: "Final gaps",
      };
      return result("preview", preview[id] ?? c.name);
    }
    const step = activity[id];
    const packet = ["collect", "screen", "read", "check", "compare", "brief"].includes(id);
    const active = packet ? j.pending : j.writing;
    const t = j.totals;
    if (id === "find")
      return result(
        "done",
        j.listing?.origin === "Web search"
          ? "Web search"
          : state.demo
            ? "District bid page"
            : "Public bid page",
      );
    if (id === "match")
      return result(
        "done",
        j.listing?.match === "Review"
          ? "Fit uncertain"
          : j.listing?.assessed === false
            ? "Title match"
            : b?.scope[0]?.work || "Profile match",
      );
    if (step?.running && active) return result("running", step.label || "In progress");
    if (step?.failed || (step?.running && !active)) return result("failed", "Interrupted");
    if (packet) {
      if (evidenceDone && id === "collect" && b?.coverage !== "all identified files checked")
        return result("attention", "Check gaps");
      if (id === "compare" && evidenceDone && !step && j.totals.pages && j.files.length < 2)
        return result("skipped", "Single file");
      if (step?.done || evidenceDone) {
        const label: Partial<Record<StepKind, string>> = {
          collect: count(step?.done ?? b?.fileIds?.length ?? j.files.length, "file"),
          screen: count(t.sorted, "page"),
          read: count(t.claims, "claim"),
          check: `${t.supported} verified`,
          compare: count(b?.changes.length ?? 0, "change"),
          brief: "Recommendation",
        };
        // Pages are processed in batches. A quiet clerk may still have work upstream.
        if (
          j.pending &&
          !activity.compare &&
          !activity.brief &&
          ((["screen", "read", "check"].includes(id) &&
            (t.sorted < t.readable || activity.screen?.running)) ||
            (id === "check" && (activity.read?.running || t.supported + t.rejected < t.claims)))
        ) {
          return result("waiting", `${label[id]} so far`);
        }
        if (evidenceDone && !step && !state.demo) {
          if (id === "compare" && activity.brief) return result("skipped", "No overlap");
          if (!activity.screen && t.readable === 0 && id !== "brief")
            return result("skipped", "No text");
          if (activity.screen && ["read", "check"].includes(id) && !t.claims)
            return result("skipped", "No claims");
          return result("reused", "Saved result");
        }
        return result("done", label[id] || "Complete");
      }
      if (j.error && id === "collect" && !j.steps) return result("failed", "Interrupted");
    } else if (evidenceDone) {
      if (parts.some((p) => p.clerk === id && checks?.stale.has(p.id)))
        return {
          ...result(
            j.writing ? "waiting" : "attention",
            j.writing ? "Update queued" : "Recheck needed",
          ),
          stale: true,
        };
      if (id === "estimating" && !j.writing && !open.some((q) => q.sections.includes("pricing"))) {
        const subtotal = parts
          .find((p) => p.id === "pricing" && p.status !== "blocked")
          ?.text.match(/^Subtotal +([$][0-9,]+)$/m);
        if (subtotal) return result("done", `${subtotal[1]} subtotal`);
      }
      if (id === "assess" && open.length)
        return result("attention", `${count(open.length, "decision")} open`);
      if (id === "assess" && j.draft?.cases.length && !j.writing)
        return result("done", `${count(j.draft.cases.length, "issue")} reviewed`);
      if (id === "audit" && j.draft?.audit?.length)
        return result("attention", count(j.draft.audit.length, "item"));
      if (id === "discuss" && j.draft?.comments.at(-1)?.answer) return result("done", "Answered");
      if (id === "write" || id === "verify") {
        const finished = parts.filter((p) =>
          id === "write"
            ? p.text.trim() && p.status !== "waiting" && p.status !== "writing"
            : checks?.verified.has(p.id),
        );
        if (parts.length)
          return result(
            finished.length === parts.length ? "done" : j.writing ? "waiting" : "attention",
            `${finished.length} of ${parts.length} ${id === "write" ? "written" : "checked"}`,
          );
      } else if (parts.length && ["scope", "qualifications", "estimating", "terms"].includes(id)) {
        const owned = parts.filter((p) => p.clerk === id);
        if (!owned.length) return result("skipped", "Not required");
        const unresolved = open.filter((q) => owned.some((p) => q.sections.includes(p.id)));
        if (unresolved.length)
          return result(
            "attention",
            unresolved[0].title + (unresolved.length > 1 ? ` +${unresolved.length - 1}` : ""),
          );
        const blocked = owned.find((p) => p.status === "blocked");
        if (!j.writing && blocked)
          return result(
            "attention",
            blocked.findings?.label || blocked.reason || "Missing information",
          );
        if (!j.writing && owned.every((p) => p.text))
          return result(
            "done",
            owned[0].findings?.label ??
              (id === "qualifications"
                ? "Eligibility and forms"
                : owned.map((p) => p.title).join(" · ")),
          );
      }
      if (
        parts.length &&
        !step &&
        j.writing &&
        parts.filter((p) => p.clerk === id).some((p) => p.text && p.status !== "waiting")
      )
        return result("reused", "Saved result");
      if (step?.done || (id === "assess" && j.draft?.opinion) || (id === "audit" && j.draft?.audit))
        return result("done", "Complete");
    }
    return result("waiting", j.error || j.draftError ? "On hold" : "Waiting");
  });
}
