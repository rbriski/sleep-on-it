import { chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Source } from "../providers/model.ts";

export type RunStatus = "running" | "waiting" | "done" | "failed";
export type StepKind = "plan" | "investigate" | "reflect" | "check" | "report" | "rest";
export type StepStatus = "running" | "done" | "failed";
export type ReportKind = "draft" | "final";

export interface Run {
  id: string;
  question: string;
  deadlineMs: number;
  status: RunStatus;
  failure: string | null;
  createdMs: number;
  finishedMs: number | null;
}

export interface Step {
  id: string;
  runId: string;
  kind: StepKind;
  label: string;
  status: StepStatus;
  attempts: number;
  costUsd: number;
  searches: number;
  startedMs: number;
  finishedMs: number | null;
  result: unknown;
  /** Why the latest attempt failed. Cleared when the step succeeds. */
  error: string | null;
}

export interface Note {
  stepId: string;
  runId: string;
  topic: string;
  summary: string;
  body: string;
  sources: Source[];
  /** How a double-check turned out. Null for ordinary research. */
  verdict: Verdict | null;
}

export type Verdict = "confirmed" | "contradicted" | "unconfirmed";

export interface Parked {
  id: string;
  runId: string;
  question: string;
  options: string[];
  assumption: string;
  why: string;
  answer: string | null;
}

export interface Receipt {
  steps: number;
  retries: number;
  sleeps: number;
  searches: number;
  sources: number;
  costUsd: number;
  startedMs: number;
  finishedMs: number | null;
}

type Row = Record<string, string | number | null>;

const schema = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, question TEXT NOT NULL,
  deadline_ms INTEGER NOT NULL, status TEXT NOT NULL, failure TEXT,
  created_ms INTEGER NOT NULL, finished_ms INTEGER
);
CREATE TABLE IF NOT EXISTS steps (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), kind TEXT NOT NULL,
  label TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL,
  cost_usd REAL NOT NULL DEFAULT 0, searches INTEGER NOT NULL DEFAULT 0,
  started_ms INTEGER NOT NULL, finished_ms INTEGER, result TEXT, error TEXT,
  error_repeats INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS steps_by_run ON steps(run_id, started_ms);
CREATE TABLE IF NOT EXISTS notes (
  step_id TEXT PRIMARY KEY REFERENCES steps(id), run_id TEXT NOT NULL, topic TEXT NOT NULL,
  summary TEXT NOT NULL, body TEXT NOT NULL, sources TEXT NOT NULL, verdict TEXT
);
CREATE TABLE IF NOT EXISTS parked (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), question TEXT NOT NULL,
  options TEXT NOT NULL, assumption TEXT NOT NULL, why TEXT NOT NULL, answer TEXT,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  run_id TEXT NOT NULL REFERENCES runs(id), kind TEXT NOT NULL, markdown TEXT NOT NULL,
  created_ms INTEGER NOT NULL, PRIMARY KEY (run_id, kind)
);
CREATE TABLE IF NOT EXISTS wakes (at_ms INTEGER NOT NULL);
`;

const toRun = (row: Row): Run => ({
  id: row.id as string,
  question: row.question as string,
  deadlineMs: row.deadline_ms as number,
  status: row.status as RunStatus,
  failure: row.failure as string | null,
  createdMs: row.created_ms as number,
  finishedMs: row.finished_ms as number | null,
});

const toStep = (row: Row): Step => ({
  id: row.id as string,
  runId: row.run_id as string,
  kind: row.kind as StepKind,
  label: row.label as string,
  status: row.status as StepStatus,
  attempts: row.attempts as number,
  costUsd: row.cost_usd as number,
  searches: row.searches as number,
  startedMs: row.started_ms as number,
  finishedMs: row.finished_ms as number | null,
  result: row.result === null ? undefined : JSON.parse(row.result as string),
  error: (row.error as string | null) ?? null,
});

/**
 * The app's record of every run. The worker writes it and the app reads it, from two
 * processes, so it uses write-ahead logging and waits briefly for the other side.
 */
export class Store {
  #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path, 0o600);
    this.#db.exec(
      "PRAGMA busy_timeout = 3000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;",
    );
    this.#db.exec(schema);
    // Databases made before a column existed get it added here.
    const add = (table: string, name: string, definition: string) => {
      const columns = this.#db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      if (columns.some((column) => column.name === name)) return;
      this.#db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    };
    add("steps", "error", "TEXT");
    add("steps", "error_repeats", "INTEGER NOT NULL DEFAULT 0");
    add("notes", "verdict", "TEXT");
  }

  close(): void {
    this.#db.close();
  }

  #all(sql: string, ...values: (string | number | null)[]): Row[] {
    return this.#db.prepare(sql).all(...values) as Row[];
  }

  #run(sql: string, ...values: (string | number | null)[]): void {
    this.#db.prepare(sql).run(...values);
  }

  createRun(run: Pick<Run, "id" | "question" | "deadlineMs" | "createdMs">): void {
    this.#run(
      "INSERT INTO runs (id, question, deadline_ms, status, created_ms) VALUES (?, ?, ?, 'running', ?)",
      run.id,
      run.question,
      run.deadlineMs,
      run.createdMs,
    );
  }

  run(id: string): Run | undefined {
    const [row] = this.#all("SELECT * FROM runs WHERE id = ?", id);
    return row && toRun(row);
  }

  runs(): Run[] {
    return this.#all("SELECT * FROM runs ORDER BY created_ms DESC").map(toRun);
  }

  setRunStatus(id: string, status: RunStatus, nowMs: number, failure: string | null = null): void {
    const finished = status === "done" || status === "failed" ? nowMs : null;
    this.#run(
      "UPDATE runs SET status = ?, failure = ?, finished_ms = ? WHERE id = ?",
      status,
      failure,
      finished,
      id,
    );
  }

  step(id: string): Step | undefined {
    const [row] = this.#all("SELECT * FROM steps WHERE id = ?", id);
    return row && toStep(row);
  }

  steps(runId: string): Step[] {
    return this.#all("SELECT * FROM steps WHERE run_id = ? ORDER BY started_ms, rowid", runId).map(
      toStep,
    );
  }

  /** Records an attempt at a step: the first one creates it, later ones count as retries. */
  beginStep(step: Pick<Step, "id" | "runId" | "kind" | "label">, nowMs: number): void {
    this.#run(
      `INSERT INTO steps (id, run_id, kind, label, status, attempts, started_ms)
       VALUES (?, ?, ?, ?, 'running', 1, ?)
       ON CONFLICT (id) DO UPDATE SET attempts = attempts + 1, status = 'running'`,
      step.id,
      step.runId,
      step.kind,
      step.label,
      nowMs,
    );
  }

  /** Money is recorded as soon as it is spent, so a failed attempt still counts. */
  addStepCost(id: string, costUsd: number, searches: number): void {
    this.#run(
      "UPDATE steps SET cost_usd = cost_usd + ?, searches = searches + ? WHERE id = ?",
      costUsd,
      searches,
      id,
    );
  }

  finishStep(id: string, result: unknown, nowMs: number): void {
    this.#run(
      "UPDATE steps SET status = 'done', result = ?, error = NULL, error_repeats = 0, finished_ms = ? WHERE id = ?",
      JSON.stringify(result ?? null),
      nowMs,
      id,
    );
  }

  /**
   * Keeps why an attempt failed, so the owner can see it while the step is retried.
   * Returns how many times in a row the step has now failed with this same reason.
   */
  noteStepError(id: string, message: string): number {
    const error = message.slice(0, 1000);
    this.#run(
      `UPDATE steps SET error_repeats = CASE WHEN error = ? THEN error_repeats + 1 ELSE 1 END,
         error = ? WHERE id = ?`,
      error,
      error,
      id,
    );
    const row = this.#all("SELECT error_repeats FROM steps WHERE id = ?", id)[0];
    return (row?.error_repeats as number | undefined) ?? 0;
  }

  failStep(id: string, nowMs: number): void {
    this.#run(
      "UPDATE steps SET status = 'failed', finished_ms = ? WHERE id = ? AND status != 'done'",
      nowMs,
      id,
    );
  }

  saveNote(note: Note): void {
    this.#run(
      "INSERT OR REPLACE INTO notes (step_id, run_id, topic, summary, body, sources, verdict) VALUES (?, ?, ?, ?, ?, ?, ?)",
      note.stepId,
      note.runId,
      note.topic,
      note.summary,
      note.body,
      JSON.stringify(note.sources),
      note.verdict,
    );
  }

  notes(runId: string): Note[] {
    return this.#all("SELECT * FROM notes WHERE run_id = ? ORDER BY rowid", runId).map((row) => ({
      stepId: row.step_id as string,
      runId: row.run_id as string,
      topic: row.topic as string,
      summary: row.summary as string,
      body: row.body as string,
      sources: JSON.parse(row.sources as string) as Source[],
      verdict: (row.verdict as Verdict | null) ?? null,
    }));
  }

  addParked(parked: Omit<Parked, "answer">, nowMs: number): void {
    this.#run(
      "INSERT OR IGNORE INTO parked (id, run_id, question, options, assumption, why, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
      parked.id,
      parked.runId,
      parked.question,
      JSON.stringify(parked.options),
      parked.assumption,
      parked.why,
      nowMs,
    );
  }

  answerParked(id: string, answer: string): void {
    this.#run("UPDATE parked SET answer = ? WHERE id = ?", answer, id);
  }

  parked(runId: string): Parked[] {
    return this.#all("SELECT * FROM parked WHERE run_id = ? ORDER BY rowid", runId).map((row) => ({
      id: row.id as string,
      runId: row.run_id as string,
      question: row.question as string,
      options: JSON.parse(row.options as string) as string[],
      assumption: row.assumption as string,
      why: row.why as string,
      answer: row.answer as string | null,
    }));
  }

  saveReport(runId: string, kind: ReportKind, markdown: string, nowMs: number): void {
    this.#run(
      "INSERT OR REPLACE INTO reports (run_id, kind, markdown, created_ms) VALUES (?, ?, ?, ?)",
      runId,
      kind,
      markdown,
      nowMs,
    );
  }

  report(runId: string, kind: ReportKind): string | undefined {
    const [row] = this.#all(
      "SELECT markdown FROM reports WHERE run_id = ? AND kind = ?",
      runId,
      kind,
    );
    return row?.markdown as string | undefined;
  }

  /** The computer woke from sleep. Counted on the receipt of any run it interrupted. */
  recordWake(nowMs: number): void {
    this.#run("INSERT INTO wakes (at_ms) VALUES (?)", nowMs);
  }

  receipt(runId: string, nowMs: number): Receipt | undefined {
    const run = this.run(runId);
    if (!run) return undefined;
    const [totals] = this.#all(
      `SELECT COUNT(*) AS steps, COALESCE(SUM(attempts - 1), 0) AS retries,
              COALESCE(SUM(searches), 0) AS searches, COALESCE(SUM(cost_usd), 0) AS cost
       FROM steps WHERE run_id = ?`,
      runId,
    );
    const [wakes] = this.#all(
      "SELECT COUNT(*) AS n FROM wakes WHERE at_ms >= ? AND at_ms <= ?",
      run.createdMs,
      run.finishedMs ?? nowMs,
    );
    const urls = new Set(this.notes(runId).flatMap((note) => note.sources.map((s) => s.url)));
    return {
      steps: totals.steps as number,
      retries: totals.retries as number,
      sleeps: wakes.n as number,
      searches: totals.searches as number,
      sources: urls.size,
      costUsd: totals.cost as number,
      startedMs: run.createdMs,
      finishedMs: run.finishedMs,
    };
  }
}
