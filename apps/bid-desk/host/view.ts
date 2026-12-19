import { createHash } from "node:crypto";
import { projected } from "../desk/analysis.ts";
import type { Brief } from "../desk/brief.ts";
import { questionSet } from "../desk/cases.ts";
import { eventTime, zoneFrom } from "../desk/deadlines.ts";
import { recommendationFor } from "../desk/decision.ts";
import type { Search } from "../desk/discovery.ts";
import type { Ledger } from "../desk/ledger.ts";
import { Policy, type Situation } from "../desk/policy.ts";
import { type Board, type Choice, type Job, nextEvent, pacific } from "../desk/portfolio.ts";
import { type Business, exampleBusiness } from "../desk/profile.ts";
import { responseFor } from "../desk/response.ts";
import type { Item, Settings, State } from "./protocol.ts";

export function businessFields(business: Business) {
  return {
    business,
    trades: business.offers,
    role: business.role,
    territory: business.region,
    credentials: business.qualifications,
  };
}
export const initial: Settings = {
  ...businessFields(exampleBusiness),
  id: "demo",
  revision: 0,
  priority: "Overall fit",
  owner: "You",
  lead: 2,
  budget: 90,
};
export function read(db: Ledger, id?: string): Brief | undefined {
  const text = id && db.brief(id);
  if (!text) return;
  const brief = JSON.parse(text) as Brief;
  // Older runs stored local clock times without the zone.
  for (const event of brief.events) {
    if (event.zone || event.when.length !== 16) continue;
    const zone = zoneFrom(
      event.when,
      event.claimIds.map((id) => db.claim(id)?.quote ?? ""),
    );
    if (zone) event.zone = zone;
  }
  return brief;
}
export function situations(db: Ledger, id: string) {
  const demo = db.get<Situation>("sampleSituation", id);
  if (demo) return [demo];
  return db.changes(id).flatMap((change) => db.get<Situation>("situation", change.id) ?? []);
}
export function answerKey(id: string, question: string) {
  return JSON.stringify([id, question]);
}
export function currentDraft(db: Ledger, id: string) {
  const draft = responseFor(db, id);
  return draft && db.get<Job>("job", id)?.writing ? projected(db, id, draft) : draft;
}
export function decisionContext(d: ReturnType<typeof responseFor>) {
  if (!d) return;
  const { business, evidence, gaps } = d.basis;
  return createHash("sha256")
    .update(JSON.stringify([business, evidence, gaps]))
    .digest("hex");
}
export function answersFor(db: Ledger, id: string, brief?: Brief, draft = currentDraft(db, id)) {
  const answers: Record<string, string> = Object.create(null);
  const context = decisionContext(draft);
  for (const q of brief ? questionSet(brief, draft) : []) {
    const saved = db.get<{ answer: string; claims: string[]; context?: string }>(
      "answer",
      answerKey(id, q.question),
    );
    if (
      saved &&
      (!saved.context || context === saved.context) &&
      JSON.stringify(saved.claims) === JSON.stringify(q.claimIds)
    )
      answers[q.question] = saved.answer;
  }
  return answers;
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
  const draft = currentDraft(db, j.id);
  const answers = answersFor(db, j.id, brief, draft);
  const progress = db.progress(j.pending ?? j.attempt ?? j.run ?? "");
  const writing = draft ? db.progress(draft.run) : undefined;
  return {
    ...j,
    brief,
    previous,
    choice: db.get<Choice>("choice", j.id),
    files,
    sources,
    answers,
    situations: situations(db, j.id),
    ...progress,
    draft,
    activity: { ...progress.activity, ...writing?.activity },
    totals: db.totals(j.id, j.pending || j.error ? undefined : brief?.made),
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
  const stored = db.get<Settings>("settings", "profile");
  const settings: Settings = stored
    ? {
        id: stored.id,
        trades: stored.trades,
        role: stored.role,
        territory: stored.territory,
        priority: stored.priority,
        owner: stored.owner,
        lead: stored.lead,
        budget: stored.budget,
        credentials: stored.credentials,
        business: stored.business,
        revision: stored.revision,
      }
    : { ...initial, owner: demo ? "Morgan" : initial.owner };
  const now = pacific(at);
  const jobs = db
    .all<Job>("job")
    .map((j) => item(db, j, now))
    .sort(
      (a, b) =>
        Number(!!a.stopped) - Number(!!b.stopped) ||
        (a.event ? eventTime(a.event) : "z").localeCompare(b.event ? eventTime(b.event) : "z"),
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
    protected: !!db.get("manager", "local"),
    search: db.get<Search>("search", "latest"),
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

// A brief can still be exported after the user changes the active profile.
export function exampleNotice(db: Ledger, job: Job) {
  const profile = db.get<Settings>("profileHistory", String(job.profileVersion));
  return profile?.id === "demo" && profile.business
    ? `Example profile · ${profile.business.name} is fictional.\n\n`
    : "";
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
