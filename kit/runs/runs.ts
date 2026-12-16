import { chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** `asking`: the run has put its questions to the owner and has not begun researching. */
export type RunStatus = "running" | "asking" | "waiting" | "done" | "failed";
export type StepStatus = "running" | "done" | "failed";

export interface Run {
  id: string;
  question: string;
  deadlineMs: number;
  status: RunStatus;
  failure: string | null;
  createdMs: number;
  finishedMs: number | null;
  /** Which version of the app's workflow started the run. */
  version: number;
  /**
   * Why the research ended before its time, if it did: the run had used its share of the
   * account's allowance, or the account's usage limit would not lift in time.
   */
  stoppedEarly: "allowance" | "limit" | null;
  /** While the run is asking the owner before it starts: when it starts on its own. */
  askingUntilMs: number | null;
}

export interface Step<Kind extends string = string> {
  id: string;
  runId: string;
  kind: Kind;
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

/** A question set aside for the owner, with what is assumed until they answer. */
export interface Parked {
  id: string;
  runId: string;
  question: string;
  options: string[];
  assumption: string;
  why: string;
  answer: string | null;
}

export type Row = Record<string, string | number | null>;

const schema = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, question TEXT NOT NULL,
  deadline_ms INTEGER NOT NULL, status TEXT NOT NULL, failure TEXT,
  created_ms INTEGER NOT NULL, finished_ms INTEGER, version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS steps (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), kind TEXT NOT NULL,
  label TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL,
  cost_usd REAL NOT NULL DEFAULT 0, searches INTEGER NOT NULL DEFAULT 0,
  started_ms INTEGER NOT NULL, finished_ms INTEGER, result TEXT, error TEXT,
  error_repeats INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS steps_by_run ON steps(run_id, started_ms);
CREATE TABLE IF NOT EXISTS parked (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), question TEXT NOT NULL,
  options TEXT NOT NULL, assumption TEXT NOT NULL, why TEXT NOT NULL, answer TEXT,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wakes (at_ms INTEGER NOT NULL);
`;

export const toRun = (row: Row): Run => ({
  id: row.id as string,
  question: row.question as string,
  deadlineMs: row.deadline_ms as number,
  status: row.status as RunStatus,
  failure: row.failure as string | null,
  createdMs: row.created_ms as number,
  finishedMs: row.finished_ms as number | null,
  version: row.version as number,
  stoppedEarly: (row.stopped_early as Run["stoppedEarly"]) ?? null,
  askingUntilMs: row.status === "asking" ? ((row.asking_until_ms as number | null) ?? null) : null,
});

const toStep = <Kind extends string>(row: Row): Step<Kind> => ({
  id: row.id as string,
  runId: row.run_id as string,
  kind: row.kind as Kind,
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
 * The record every app on the kit keeps: its runs, each run's steps, the questions set
 * aside for the owner, and when the computer woke. An app extends it with tables of its
 * own in the same file. The worker writes it and the app reads it, from two processes, so
 * it uses write-ahead logging and waits briefly for the other side.
 */
export class RunLog<Kind extends string = string> {
  #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path, 0o600);
    this.#db.exec(
      "PRAGMA busy_timeout = 3000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;",
    );
    this.#db.exec(schema);
    this.addColumn("steps", "error", "TEXT");
    this.addColumn("steps", "error_repeats", "INTEGER NOT NULL DEFAULT 0");
    this.addColumn("runs", "version", "INTEGER NOT NULL DEFAULT 1");
    this.addColumn("runs", "limit_until_ms", "INTEGER");
    this.addColumn("runs", "allowance_start", "REAL");
    this.addColumn("runs", "allowance_now", "REAL");
    this.addColumn("runs", "stopped_early", "TEXT");
    this.addColumn("runs", "asking_until_ms", "INTEGER");
  }

  close(): void {
    this.#db.close();
  }

  /** For an app's own tables: makes them if they are not there. */
  protected exec(sql: string): void {
    this.#db.exec(sql);
  }

  /** A database made before a column existed gets it added. */
  protected addColumn(table: string, name: string, definition: string): void {
    const columns = this.#db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (columns.some((column) => column.name === name)) return;
    try {
      this.#db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    } catch (error) {
      // The app and its worker open a new database at the same moment, and the other may
      // have added the column between the look and the change.
      if (!/duplicate column name/.test((error as Error).message)) throw error;
    }
  }

  protected rows(sql: string, ...values: (string | number | null)[]): Row[] {
    return this.#db.prepare(sql).all(...values) as Row[];
  }

  protected change(sql: string, ...values: (string | number | null)[]): void {
    this.#db.prepare(sql).run(...values);
  }

  createRun(run: Pick<Run, "id" | "question" | "deadlineMs" | "createdMs" | "version">): void {
    this.change(
      "INSERT INTO runs (id, question, deadline_ms, status, created_ms, version) VALUES (?, ?, ?, 'running', ?, ?)",
      run.id,
      run.question,
      run.deadlineMs,
      run.createdMs,
      run.version,
    );
  }

  run(id: string): Run | undefined {
    const [row] = this.rows("SELECT * FROM runs WHERE id = ?", id);
    return row && toRun(row);
  }

  runs(): Run[] {
    return this.rows("SELECT * FROM runs ORDER BY created_ms DESC").map(toRun);
  }

  /**
   * Notes how much of the account's allowance is used, in percent. The first reading of a
   * run is kept as where it started; a fresh window (usage lower than at the start)
   * starts the count again.
   */
  noteAllowance(runId: string, usedPercent: number): void {
    this.change(
      `UPDATE runs SET allowance_now = ?,
         allowance_start = CASE WHEN allowance_start IS NULL OR allowance_start > ? THEN ? ELSE allowance_start END
       WHERE id = ?`,
      usedPercent,
      usedPercent,
      usedPercent,
      runId,
    );
  }

  /** The share of the account's allowance this run has used so far, in percent, if known. */
  allowanceUsed(runId: string): number | null {
    const [row] = this.rows("SELECT allowance_start, allowance_now FROM runs WHERE id = ?", runId);
    if (!row || row.allowance_start === null || row.allowance_now === null) return null;
    return (row.allowance_now as number) - (row.allowance_start as number);
  }

  /** Notes that the research ended before its time, and why. The first reason stands. */
  stopEarly(runId: string, why: NonNullable<Run["stoppedEarly"]>): void {
    this.change(
      "UPDATE runs SET stopped_early = COALESCE(stopped_early, ?) WHERE id = ?",
      why,
      runId,
    );
  }

  /** Notes when the account's usage limit lifts, as one of the run's jobs was told. */
  noteLimit(runId: string, untilMs: number): void {
    this.change("UPDATE runs SET limit_until_ms = ? WHERE id = ?", untilMs, runId);
  }

  /** When the account's usage limit lifts, if a job of this run has been told. */
  limitUntil(runId: string): number | undefined {
    const [row] = this.rows("SELECT limit_until_ms FROM runs WHERE id = ?", runId);
    return (row?.limit_until_ms as number | null) ?? undefined;
  }

  /** The run has put its questions to the owner, and starts on its own at `untilMs`. */
  setAsking(runId: string, untilMs: number): void {
    this.change(
      "UPDATE runs SET status = 'asking', asking_until_ms = ? WHERE id = ?",
      untilMs,
      runId,
    );
  }

  setRunStatus(id: string, status: RunStatus, nowMs: number, failure: string | null = null): void {
    const finished = status === "done" || status === "failed" ? nowMs : null;
    this.change(
      "UPDATE runs SET status = ?, failure = ?, finished_ms = ? WHERE id = ?",
      status,
      failure,
      finished,
      id,
    );
  }

  step(id: string): Step<Kind> | undefined {
    const [row] = this.rows("SELECT * FROM steps WHERE id = ?", id);
    return row && toStep<Kind>(row);
  }

  steps(runId: string): Step<Kind>[] {
    return this.rows("SELECT * FROM steps WHERE run_id = ? ORDER BY started_ms, rowid", runId).map(
      (row) => toStep<Kind>(row),
    );
  }

  /** Records an attempt at a step: the first one creates it, later ones count as retries. */
  beginStep(step: Pick<Step<Kind>, "id" | "runId" | "kind" | "label">, nowMs: number): void {
    this.change(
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
    this.change(
      "UPDATE steps SET cost_usd = cost_usd + ?, searches = searches + ? WHERE id = ?",
      costUsd,
      searches,
      id,
    );
  }

  finishStep(id: string, result: unknown, nowMs: number): void {
    this.change(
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
    this.change(
      `UPDATE steps SET error_repeats = CASE WHEN error = ? THEN error_repeats + 1 ELSE 1 END,
         error = ? WHERE id = ?`,
      error,
      error,
      id,
    );
    const row = this.rows("SELECT error_repeats FROM steps WHERE id = ?", id)[0];
    return (row?.error_repeats as number | undefined) ?? 0;
  }

  failStep(id: string, nowMs: number): void {
    this.change(
      "UPDATE steps SET status = 'failed', finished_ms = ? WHERE id = ? AND status != 'done'",
      nowMs,
      id,
    );
  }

  addParked(parked: Omit<Parked, "answer">, nowMs: number): void {
    this.change(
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
    this.change("UPDATE parked SET answer = ? WHERE id = ?", answer, id);
  }

  parked(runId: string): Parked[] {
    return this.rows("SELECT * FROM parked WHERE run_id = ? ORDER BY rowid", runId).map((row) => ({
      id: row.id as string,
      runId: row.run_id as string,
      question: row.question as string,
      options: JSON.parse(row.options as string) as string[],
      assumption: row.assumption as string,
      why: row.why as string,
      answer: row.answer as string | null,
    }));
  }

  /** The computer woke from sleep. Counted on the receipt of any run it interrupted. */
  recordWake(nowMs: number): void {
    this.change("INSERT INTO wakes (at_ms) VALUES (?)", nowMs);
  }
}
