import type { Brief } from "../desk/brief.ts";
import { recommendationFor } from "../desk/decision.ts";
import { demoProfile, type Ledger } from "../desk/ledger.ts";
import { Policy, type Situation } from "../desk/policy.ts";
import { type Board, type Choice, type Job, nextEvent, pacific } from "../desk/portfolio.ts";
import type { Item, Settings, State } from "./protocol.ts";

export const initial: Settings = {
  ...demoProfile,
  owner: "",
  backup: "",
  credentials: "",
  lead: 2,
  budget: 90,
};
export function read(db: Ledger, id?: string): Brief | undefined {
  const text = id && db.brief(id);
  return text ? JSON.parse(text) : undefined;
}
export function situations(db: Ledger, id: string) {
  const demo = db.get<Situation>("sampleSituation", id);
  if (demo) return [demo];
  return db.changes(id).flatMap((change) => db.get<Situation>("situation", change.id) ?? []);
}
export function answerKey(id: string, question: string) {
  return JSON.stringify([id, question]);
}
export function item(db: Ledger, j: Job, now: string): Item {
  const brief = read(db, j.run),
    previous = read(db, j.prior);

  const files = db.files(j.id);
  const sources: Item["sources"] = {};
  for (const b of [brief, previous]) {
    if (!b) continue;
    for (const row of [
      b.solicitation,
      b.recommendation,
      ...b.sites,
      ...b.scope,
      ...b.events,
      ...b.requirements,
      ...b.changes,
      ...b.open,
      ...b.missing,
    ]) {
      for (const id of row.claimIds) {
        if (sources[id]) continue;
        const c = db.claim(id);
        if (!c) continue;
        sources[id] = {
          file: c.fileId,
          title: files.find((f) => f.id === c.fileId)?.title ?? "Document",
          page: db.page(c.pageId)?.number ?? 1,
          quote: c.quote,
        };
      }
    }
  }
  const answers: Record<string, string> = {};
  for (const q of brief?.open ?? []) {
    const saved = db.get<{ answer: string; claims: string[] }>(
      "answer",
      answerKey(j.id, q.question),
    );
    if (saved && JSON.stringify(saved.claims) === JSON.stringify(q.claimIds))
      answers[q.question] = saved.answer;
  }
  return {
    ...j,
    brief,
    previous,
    choice: db.get<Choice>("choice", j.id),
    files,
    sources,
    answers,
    situations: situations(db, j.id),
    ...db.progress(j.pending ?? j.run ?? ""),
    event: nextEvent(brief, now),
    references: db.get<string[]>("reference", j.id),
  };
}
export function snapshot(
  db: Ledger,
  demo: boolean,
  manager: boolean,
  connected: boolean,
  busy: boolean,
  at: number,
): State {
  const settings = db.get<Settings>("settings", "profile") ?? {
    ...initial,
    owner: demo ? "Morgan" : "",
  };
  const now = pacific(at);
  const jobs = db
    .all<Job>("job")
    .map((j) => item(db, j, now))
    .sort(
      (a, b) =>
        Number(!!a.stopped) - Number(!!b.stopped) ||
        (a.event?.when ?? "z").localeCompare(b.event?.when ?? "z"),
    );
  const policy = new Policy(db);
  const cases = jobs.flatMap((j) => j.situations.map((situation) => ({ jobId: j.id, situation })));
  return {
    demo,
    manager,
    connected,
    busy,
    now,
    settings,
    jobs,
    configured: demo || !!db.get("manager", "local"),
    boards: db.all<Board>("board").filter((b) => !b.stopped),
    proposals: policy
      .proposals()
      .filter((p) => p.status === "pending")
      .map((p) => ({ ...p, preview: policy.preview(p.id, cases) })),
    rules: policy.rules(),
    tasks: policy.tasks(),
    decisions: policy.decisions(),
    history: db
      .history()
      .slice(-100)
      .reverse()
      .map(({ who, what, about, atMs }) => ({ who, what, about, atMs })),
  };
}

export function summary(j: Item) {
  const b = j.brief;
  if (!b) throw Error("No finished brief yet.");
  const cite = (ids: string[]) =>
    ids
      .map((id) => {
        const s = j.sources[id];
        if (!s) return "";
        const f = j.files.find((file) => file.id === s.file);
        return `    “${s.quote}” — ${s.title}, p. ${s.page} ${f?.url.startsWith("https:") ? `${f.url.split("#")[0]}#page=${s.page}` : ""}`;
      })
      .join("\n");
  const advice = recommendationFor(b, j.answers);
  return [
    `# ${j.title}`,
    b.solicitation.district,
    b.solicitation.number,
    b.coverage,
    `Owner: ${j.owner}`,
    `Recommendation: ${advice.action} — ${advice.reason}`,
    ...(advice.answer ? [`Team answer: ${advice.answer}`] : []),
    cite(b.recommendation.claimIds),
    `Decision: ${j.choice ? `${j.choice.action} — ${j.choice.why}${j.choice.review ? " (review needed)" : ""}` : "Pending"}`,
    ...(
      ["sites", "scope", "events", "requirements", "changes", "missing", "open"] as const
    ).flatMap((key) => [
      `\n## ${key}`,
      ...b[key].map(
        ({ claimIds, ...row }) =>
          "- [ ] " +
          Object.values(row)
            .filter(Boolean)
            .map((v) => (v === true ? "Mandatory" : v))
            .join(" · ") +
          "\n" +
          cite(claimIds),
      ),
    ]),
    ...b.gaps.map((g) => `${g.file} — ${g.problem}`),
    ...Object.entries(j.answers).map(([q, a]) => `${q} — ${a}`),
    ...j.files.map((f) =>
      [
        f.title,
        f.supplied ? "Attached" : f.url,
        f.status,
        new Date(f.fetchedMs).toISOString(),
      ].join(" · "),
    ),
  ].join("\n");
}
