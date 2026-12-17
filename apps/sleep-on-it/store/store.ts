import {
  type Run as KitRun,
  type Step as KitStep,
  type Row,
  RunLog,
  toRun as toKitRun,
} from "../../../kit/runs/runs.ts";

export type { Parked, RunStatus, StepStatus } from "../../../kit/runs/runs.ts";

export interface Run extends KitRun {
  /** What the owner asked to be handed, named before any research. */
  askedFor: string[];
}
export type Step = KitStep<StepKind>;

const toRun = (row: Row): Run => ({
  ...toKitRun(row),
  askedFor: JSON.parse((row.asked_for as string | null) ?? "[]") as string[],
});

export type StepKind =
  | "plan"
  | "find"
  | "read"
  | "check"
  | "gap"
  | "sift"
  | "compare"
  | "write"
  | "decide"
  | "brief"
  | "cover"
  | "next"
  | "report"
  | "proof"
  | "rest";
export type ReportKind = "draft" | "final";

/** How well the findings cover a matter. */
export type Coverage = "settled" | "thin" | "missing";

/** Something a full answer to the question should cover, named before any research. */
export interface Matter {
  id: string;
  runId: string;
  text: string;
  /** Null until a report has been held against it. */
  coverage: Coverage | null;
  /** How many times a look further has been sent after it. */
  looks: number;
}

/** One part of the owner's question, researched on its own. */
export interface Subquestion {
  id: string;
  runId: string;
  text: string;
  /** Which writing of the report this part was researched for: 1 for the plan's own parts. */
  pass: number;
}

/** One part of the question with what its research has come to so far. */
export interface PartProgress {
  id: string;
  text: string;
  pass: number;
  pagesRead: number;
  supported: number;
  conflicts: number;
  /** Its section is written. */
  written: boolean;
  /** Some job of its is under way right now. */
  busy: boolean;
}

export type PageStatus = "queued" | "read" | "empty" | "failed";

/** A web page found for one part of the question. */
export interface Page {
  id: string;
  runId: string;
  subId: string;
  url: string;
  title: string;
  status: PageStatus;
}

export type PassageVerdict = "backed" | "unbacked" | "no-fact";

/** A piece of something written, and whether the claims it cites were found to back it. */
export interface WrittenPassage {
  id: string;
  runId: string;
  scope: string;
  text: string;
  /** The bold label its line starts with, which says what the words are about. */
  label: string;
  urls: string[];
  verdict: PassageVerdict | null;
  problem: string;
}

export type ClaimStatus = "found" | "supported" | "unsupported";

/** Something a page says, with the passage that says it. */
export interface Claim {
  id: string;
  runId: string;
  subId: string;
  pageId: string;
  text: string;
  quote: string;
  status: ClaimStatus;
}

/** Two checked claims, from different pages, that cannot both be right. */
export interface Conflict {
  id: string;
  runId: string;
  subId: string;
  claimA: string;
  claimB: string;
  /** What differs, in a sentence. */
  note: string;
}

/** Where the research stood each time the report was written: the totals so far. */
export interface Cycle {
  n: number;
  atMs: number;
  /** Parts of the question researched so far. */
  parts: number;
  pagesRead: number;
  supported: number;
  findings: number;
  /** Findings backed by pages on two or more sites. */
  wellBacked: number;
}

export interface Receipt {
  steps: number;
  retries: number;
  sleeps: number;
  searches: number;
  searchJobs: number;
  withoutNewPages: number;
  /** Pages read. */
  sources: number;
  claims: number;
  supported: number;
  /** Pairs of checked claims found to contradict each other. */
  conflicts: number;
  costUsd: number;
  startedMs: number;
  finishedMs: number | null;
  /** What a full answer should cover, and how much of it the findings settle. */
  matters: number;
  settled: number;
  /** One entry for each time the report was written. */
  cycles: Cycle[];
  /** The share of the account's allowance the run used, in percent, when ChatGPT says. */
  allowanceUsed: number | null;
  /** Written passages found to say more than their sources, then rewritten or taken out. */
  caught: number;
}

const schema = `
CREATE TABLE IF NOT EXISTS subquestions (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), text TEXT NOT NULL,
  pass INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, sub_id TEXT NOT NULL REFERENCES subquestions(id),
  url TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, UNIQUE (sub_id, url)
);
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, sub_id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages(id), text TEXT NOT NULL, quote TEXT NOT NULL,
  status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS claims_by_sub ON claims(sub_id);
CREATE TABLE IF NOT EXISTS conflicts (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, sub_id TEXT NOT NULL,
  claim_a TEXT NOT NULL REFERENCES claims(id), claim_b TEXT NOT NULL REFERENCES claims(id),
  note TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sections (
  sub_id TEXT PRIMARY KEY REFERENCES subquestions(id), run_id TEXT NOT NULL,
  markdown TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS passages (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), scope TEXT NOT NULL,
  n INTEGER NOT NULL, text TEXT NOT NULL, label TEXT NOT NULL, urls TEXT NOT NULL,
  verdict TEXT, problem TEXT
);
CREATE INDEX IF NOT EXISTS passages_scope ON passages(run_id, scope);
CREATE TABLE IF NOT EXISTS outlines (
  run_id TEXT NOT NULL REFERENCES runs(id), cycle INTEGER NOT NULL, json TEXT NOT NULL,
  PRIMARY KEY (run_id, cycle)
);
CREATE TABLE IF NOT EXISTS cycles (
  run_id TEXT NOT NULL REFERENCES runs(id), n INTEGER NOT NULL, at_ms INTEGER NOT NULL,
  parts INTEGER NOT NULL, pages_read INTEGER NOT NULL, supported INTEGER NOT NULL,
  findings INTEGER NOT NULL, well_backed INTEGER NOT NULL, PRIMARY KEY (run_id, n)
);
CREATE TABLE IF NOT EXISTS matters (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), text TEXT NOT NULL,
  n INTEGER NOT NULL, coverage TEXT, looks INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reports (
  run_id TEXT NOT NULL REFERENCES runs(id), kind TEXT NOT NULL, markdown TEXT NOT NULL,
  created_ms INTEGER NOT NULL, PRIMARY KEY (run_id, kind)
);
`;

const toPassage = (row: Row): WrittenPassage => ({
  id: row.id as string,
  runId: row.run_id as string,
  scope: row.scope as string,
  text: row.text as string,
  label: row.label as string,
  urls: JSON.parse(row.urls as string) as string[],
  verdict: (row.verdict as PassageVerdict | null) ?? null,
  problem: (row.problem as string | null) ?? "",
});

const toPage = (row: Row): Page => ({
  id: row.id as string,
  runId: row.run_id as string,
  subId: row.sub_id as string,
  url: row.url as string,
  title: row.title as string,
  status: row.status as PageStatus,
});

const toSubquestion = (row: Record<string, unknown>): Subquestion => ({
  id: row.id as string,
  runId: row.run_id as string,
  text: row.text as string,
  pass: row.pass as number,
});

const toClaim = (row: Row): Claim => ({
  id: row.id as string,
  runId: row.run_id as string,
  subId: row.sub_id as string,
  pageId: row.page_id as string,
  text: row.text as string,
  quote: row.quote as string,
  status: row.status as ClaimStatus,
});

/**
 * The app's record of every run: the kit's runs, steps and questions, and the ledger of
 * what the research found.
 */
export class Store extends RunLog<StepKind> {
  constructor(path: string) {
    super(path);
    this.exec(schema);
    this.addColumn("subquestions", "pass", "INTEGER NOT NULL DEFAULT 1");
    this.addColumn("runs", "asked_for", "TEXT");
  }

  override run(id: string): Run | undefined {
    const [row] = this.rows("SELECT * FROM runs WHERE id = ?", id);
    return row && toRun(row);
  }

  override runs(): Run[] {
    return this.rows("SELECT * FROM runs ORDER BY created_ms DESC").map(toRun);
  }

  /** What the owner asked to be handed: trimmed, without blanks or repeats. */
  setAskedFor(runId: string, items: string[]): void {
    const kept = [...new Set(items.map((item) => item.trim()).filter(Boolean))];
    this.change("UPDATE runs SET asked_for = ? WHERE id = ?", JSON.stringify(kept), runId);
  }

  /** What a full answer should cover: the whole list, replacing any there was. */
  setMatters(runId: string, texts: string[]): void {
    this.change("DELETE FROM matters WHERE run_id = ?", runId);
    const seen = new Set<string>();
    for (const given of texts) {
      const text = given.trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      this.change(
        "INSERT INTO matters (id, run_id, text, n) VALUES (?, ?, ?, ?)",
        `${runId}:m${seen.size}`,
        runId,
        text,
        seen.size,
      );
    }
  }

  matters(runId: string): Matter[] {
    return this.rows("SELECT * FROM matters WHERE run_id = ? ORDER BY n", runId).map((row) => ({
      id: row.id as string,
      runId: row.run_id as string,
      text: row.text as string,
      coverage: (row.coverage as Coverage | null) ?? null,
      looks: row.looks as number,
    }));
  }

  coverMatter(id: string, coverage: Coverage): void {
    this.change("UPDATE matters SET coverage = ? WHERE id = ?", coverage, id);
  }

  /** Notes that a look further was sent after each of these matters. */
  lookedAt(ids: string[]): void {
    for (const id of ids) this.change("UPDATE matters SET looks = looks + 1 WHERE id = ?", id);
  }

  addSubquestion(sub: Omit<Subquestion, "pass"> & { pass?: number }): void {
    this.change(
      "INSERT OR IGNORE INTO subquestions (id, run_id, text, pass) VALUES (?, ?, ?, ?)",
      sub.id,
      sub.runId,
      sub.text,
      sub.pass ?? 1,
    );
  }

  subquestion(id: string): Subquestion | undefined {
    const [row] = this.rows("SELECT * FROM subquestions WHERE id = ?", id);
    return row && toSubquestion(row);
  }

  subquestions(runId: string): Subquestion[] {
    return this.rows("SELECT * FROM subquestions WHERE run_id = ? ORDER BY rowid", runId).map(
      toSubquestion,
    );
  }

  /** Every part of the question with its counts, for the drawing of the run. */
  parts(runId: string): PartProgress[] {
    const running = this.rows(
      "SELECT id FROM steps WHERE run_id = ? AND status = 'running'",
      runId,
    ).map((row) => row.id as string);
    return this.rows(
      `SELECT s.id, s.text, s.pass,
         (SELECT COUNT(*) FROM pages WHERE sub_id = s.id AND status = 'read') AS pages_read,
         (SELECT COUNT(*) FROM claims WHERE sub_id = s.id AND status = 'supported') AS supported,
         (SELECT COUNT(*) FROM conflicts WHERE sub_id = s.id) AS conflicts,
         EXISTS (SELECT 1 FROM sections WHERE sub_id = s.id) AS written
       FROM subquestions s WHERE s.run_id = ? ORDER BY s.rowid`,
      runId,
    ).map((row) => ({
      id: row.id as string,
      text: row.text as string,
      pass: row.pass as number,
      pagesRead: row.pages_read as number,
      supported: row.supported as number,
      conflicts: row.conflicts as number,
      written: Boolean(row.written),
      // Every job's ID carries the ID of the part it is for.
      busy: running.some((id) => id.includes(`${row.id}:`)),
    }));
  }

  /**
   * Queues pages for one part of the question and returns the ones that are new to it.
   * A page already known for that part is never queued again, however it is found.
   */
  addPages(
    sub: Pick<Subquestion, "id" | "runId">,
    found: { url: string; title: string }[],
  ): Page[] {
    const [{ n }] = this.rows("SELECT COUNT(*) AS n FROM pages WHERE sub_id = ?", sub.id);
    let next = n as number;
    const added: Page[] = [];
    for (const { url, title } of found) {
      const [known] = this.rows("SELECT id FROM pages WHERE sub_id = ? AND url = ?", sub.id, url);
      if (known) continue;
      const id = `${sub.id}:p${++next}`;
      this.change(
        "INSERT INTO pages (id, run_id, sub_id, url, title, status) VALUES (?, ?, ?, ?, ?, 'queued')",
        id,
        sub.runId,
        sub.id,
        url,
        title,
      );
      added.push({ id, runId: sub.runId, subId: sub.id, url, title, status: "queued" });
    }
    return added;
  }

  page(id: string): Page | undefined {
    const [row] = this.rows("SELECT * FROM pages WHERE id = ?", id);
    return row && toPage(row);
  }

  pages(runId: string): Page[] {
    return this.rows("SELECT * FROM pages WHERE run_id = ? ORDER BY rowid", runId).map(toPage);
  }

  /**
   * True when this address has been tried for two or more parts of the run's question and
   * was never read: it is not there, refuses the visit, or says nothing of use.
   */
  gaveNothing(runId: string, url: string): boolean {
    const [row] = this.rows(
      "SELECT SUM(status = 'read') AS got, SUM(status IN ('empty', 'failed')) AS missed FROM pages WHERE run_id = ? AND url = ?",
      runId,
      url,
    );
    return Number(row?.got ?? 0) === 0 && Number(row?.missed ?? 0) >= 2;
  }

  setPageStatus(id: string, status: PageStatus): void {
    this.change("UPDATE pages SET status = ? WHERE id = ?", status, id);
  }

  /** Records what a page says. Reading the same page again replaces nothing. */
  addClaims(page: Page, found: { text: string; quote: string }[]): Claim[] {
    return found.map(({ text, quote }, index) => {
      const id = `${page.id}:c${index + 1}`;
      this.change(
        "INSERT OR IGNORE INTO claims (id, run_id, sub_id, page_id, text, quote, status) VALUES (?, ?, ?, ?, ?, ?, 'found')",
        id,
        page.runId,
        page.subId,
        page.id,
        text,
        quote,
      );
      return {
        id,
        runId: page.runId,
        subId: page.subId,
        pageId: page.id,
        text,
        quote,
        status: "found",
      };
    });
  }

  claim(id: string): Claim | undefined {
    const [row] = this.rows("SELECT * FROM claims WHERE id = ?", id);
    return row && toClaim(row);
  }

  claims(runId: string): Claim[] {
    return this.rows("SELECT * FROM claims WHERE run_id = ? ORDER BY rowid", runId).map(toClaim);
  }

  setClaimStatus(id: string, status: ClaimStatus): void {
    this.change("UPDATE claims SET status = ? WHERE id = ?", status, id);
  }

  addConflict(conflict: Conflict): void {
    this.change(
      "INSERT OR IGNORE INTO conflicts (id, run_id, sub_id, claim_a, claim_b, note) VALUES (?, ?, ?, ?, ?, ?)",
      conflict.id,
      conflict.runId,
      conflict.subId,
      conflict.claimA,
      conflict.claimB,
      conflict.note,
    );
  }

  conflicts(runId: string): Conflict[] {
    return this.rows("SELECT * FROM conflicts WHERE run_id = ? ORDER BY rowid", runId).map(
      (row) => ({
        id: row.id as string,
        runId: row.run_id as string,
        subId: row.sub_id as string,
        claimA: row.claim_a as string,
        claimB: row.claim_b as string,
        note: row.note as string,
      }),
    );
  }

  /**
   * The passages of something written, to be checked one by one against what they cite.
   * `scope` names what was written: a part's section on one pass, or one writing of the
   * report. Setting a scope again replaces its passages.
   */
  setPassages(
    runId: string,
    scope: string,
    passages: Pick<WrittenPassage, "text" | "label" | "urls">[],
  ): string[] {
    this.change("DELETE FROM passages WHERE run_id = ? AND scope = ?", runId, scope);
    return passages.map((passage, index) => {
      const id = `${scope}:${index + 1}`;
      this.change(
        "INSERT INTO passages (id, run_id, scope, n, text, label, urls) VALUES (?, ?, ?, ?, ?, ?, ?)",
        id,
        runId,
        scope,
        index + 1,
        passage.text,
        passage.label,
        JSON.stringify(passage.urls),
      );
      return id;
    });
  }

  passage(id: string): WrittenPassage | undefined {
    const [row] = this.rows("SELECT * FROM passages WHERE id = ?", id);
    return row && toPassage(row);
  }

  /** The passages of one written thing, in the order they stand in it. */
  passages(runId: string, scope: string): WrittenPassage[] {
    return this.rows(
      "SELECT * FROM passages WHERE run_id = ? AND scope = ? ORDER BY n",
      runId,
      scope,
    ).map(toPassage);
  }

  /** Every passage kept under a scope or under one that starts with it. */
  passagesUnder(runId: string, scope: string): WrittenPassage[] {
    return this.rows(
      "SELECT * FROM passages WHERE run_id = ? AND (scope = ? OR scope LIKE ?) ORDER BY scope, n",
      runId,
      scope,
      `${scope}:%`,
    ).map(toPassage);
  }

  judgePassage(id: string, verdict: PassageVerdict, problem: string): void {
    this.change("UPDATE passages SET verdict = ?, problem = ? WHERE id = ?", verdict, problem, id);
  }

  /** What the model gave for one writing of the report, kept until its findings are checked. */
  saveOutline(runId: string, cycle: number, json: string): void {
    this.change(
      "INSERT OR REPLACE INTO outlines (run_id, cycle, json) VALUES (?, ?, ?)",
      runId,
      cycle,
      json,
    );
  }

  outline(runId: string, cycle: number): string | undefined {
    const [row] = this.rows(
      "SELECT json FROM outlines WHERE run_id = ? AND cycle = ?",
      runId,
      cycle,
    );
    return row?.json as string | undefined;
  }

  /** The last writing of the report before this one, if there was one. */
  outlineBefore(runId: string, cycle: number): { cycle: number; json: string } | undefined {
    const [row] = this.rows(
      "SELECT cycle, json FROM outlines WHERE run_id = ? AND cycle < ? ORDER BY cycle DESC LIMIT 1",
      runId,
      cycle,
    );
    return row && { cycle: row.cycle as number, json: row.json as string };
  }

  saveSection(sub: Pick<Subquestion, "id" | "runId">, markdown: string): void {
    this.change(
      "INSERT OR REPLACE INTO sections (sub_id, run_id, markdown) VALUES (?, ?, ?)",
      sub.id,
      sub.runId,
      markdown,
    );
  }

  /** The written sections, in the order their parts of the question were added. */
  sections(runId: string): { subId: string; markdown: string }[] {
    return this.rows(
      `SELECT sections.sub_id, sections.markdown FROM sections
       JOIN subquestions ON subquestions.id = sections.sub_id
       WHERE sections.run_id = ? ORDER BY subquestions.rowid`,
      runId,
    ).map((row) => ({ subId: row.sub_id as string, markdown: row.markdown as string }));
  }

  /** Records where the research stands as the report is written for the nth time. */
  saveCycle(
    runId: string,
    cycle: Pick<Cycle, "n" | "findings" | "wellBacked">,
    nowMs: number,
  ): void {
    this.change(
      `INSERT OR REPLACE INTO cycles
         (run_id, n, at_ms, parts, pages_read, supported, findings, well_backed)
       VALUES (?, ?, ?,
         (SELECT COUNT(*) FROM sections WHERE run_id = ?),
         (SELECT COUNT(*) FROM pages WHERE run_id = ? AND status = 'read'),
         (SELECT COUNT(*) FROM claims WHERE run_id = ? AND status = 'supported'), ?, ?)`,
      runId,
      cycle.n,
      nowMs,
      runId,
      runId,
      runId,
      cycle.findings,
      cycle.wellBacked,
    );
  }

  cycles(runId: string): Cycle[] {
    return this.rows("SELECT * FROM cycles WHERE run_id = ? ORDER BY n", runId).map((row) => ({
      n: row.n as number,
      atMs: row.at_ms as number,
      parts: row.parts as number,
      pagesRead: row.pages_read as number,
      supported: row.supported as number,
      findings: row.findings as number,
      wellBacked: row.well_backed as number,
    }));
  }

  saveReport(runId: string, kind: ReportKind, markdown: string, nowMs: number): void {
    this.change(
      "INSERT OR REPLACE INTO reports (run_id, kind, markdown, created_ms) VALUES (?, ?, ?, ?)",
      runId,
      kind,
      markdown,
      nowMs,
    );
  }

  report(runId: string, kind: ReportKind): string | undefined {
    const [row] = this.rows(
      "SELECT markdown FROM reports WHERE run_id = ? AND kind = ?",
      runId,
      kind,
    );
    return row?.markdown as string | undefined;
  }

  receipt(runId: string, nowMs: number): Receipt | undefined {
    const run = this.run(runId);
    if (!run) return undefined;
    const [totals] = this.rows(
      `SELECT COUNT(*) AS steps, COALESCE(SUM(attempts - 1), 0) AS retries,
              COUNT(*) FILTER (WHERE kind = 'find' AND status IN ('done','failed')) AS jobs,
              COUNT(*) FILTER (WHERE kind = 'find' AND (status = 'failed' OR
                (status = 'done' AND json_array_length(result, '$.pageIds') = 0))) AS dry,
              COALESCE(SUM(searches), 0) AS searches, COALESCE(SUM(cost_usd), 0) AS cost
       FROM steps WHERE run_id = ?`,
      runId,
    );
    const [wakes] = this.rows(
      "SELECT COUNT(*) AS n FROM wakes WHERE at_ms >= ? AND at_ms <= ?",
      run.createdMs,
      run.finishedMs ?? nowMs,
    );
    const [read] = this.rows(
      "SELECT COUNT(DISTINCT url) AS n FROM pages WHERE run_id = ? AND status = 'read'",
      runId,
    );
    const [claims] = this.rows(
      `SELECT COUNT(*) AS n, COALESCE(SUM(status = 'supported'), 0) AS supported
       FROM claims WHERE run_id = ?`,
      runId,
    );
    const matters = this.matters(runId);
    return {
      matters: matters.length,
      settled: matters.filter((matter) => matter.coverage === "settled").length,
      steps: totals.steps as number,
      retries: totals.retries as number,
      sleeps: wakes.n as number,
      searches: totals.searches as number,
      searchJobs: totals.jobs as number,
      withoutNewPages: totals.dry as number,
      sources: read.n as number,
      claims: claims.n as number,
      supported: claims.supported as number,
      conflicts: this.conflicts(runId).length,
      costUsd: totals.cost as number,
      startedMs: run.createdMs,
      finishedMs: run.finishedMs,
      cycles: this.cycles(runId),
      allowanceUsed: this.allowanceUsed(runId),
      caught: this.rows(
        "SELECT COUNT(*) AS n FROM passages WHERE run_id = ? AND verdict = 'unbacked'",
        runId,
      )[0].n as number,
    };
  }
}
