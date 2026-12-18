import { type Row, RunLog } from "../../../kit/runs/runs.ts";
import { READING } from "./types.ts";

export type StepKind =
  | "collect"
  | "screen"
  | "read"
  | "check"
  | "compare"
  | "brief"
  | "situate"
  | "rest"
  | "find"
  | "match"
  | "scope"
  | "terms"
  | "qualifications"
  | "estimating"
  | "write"
  | "verify"
  | "assess"
  | "audit"
  | "discuss";
export type Activity = Partial<
  Record<StepKind, { done: number; running: number; failed: number; label: string }>
>;

/**
 * How much of a file could be read. `unavailable` is a file that could not be fetched:
 * an open gap, never proof that it holds nothing.
 */
export type FileStatus = "read" | "partial" | "unreadable" | "unavailable";

/** One version of one document of a solicitation. A changed file is a new version. */
export interface FileVersion {
  id: string;
  solicitationId: string;
  key: string;
  title: string;
  url: string;
  /** True for a file the owner attached, which is labelled apart from what the desk fetched. */
  supplied: boolean;
  /** What the file contains; empty for a file that could not be fetched. */
  sha256: string;
  status: FileStatus;
  /** Why it could not be fetched, when it could not. */
  problem: string;
  pages: number;
  fetchedMs: number;
  /** The order the versions of a solicitation were first seen in. */
  n: number;
}

export interface PageRow {
  id: string;
  fileId: string;
  number: number;
  text: string;
  /** False for a scan or a drawing: next to no text on it. */
  readable: boolean;
  /** The checklist topics the page bears on; null until it has been sorted. */
  topics: string[] | null;
}

export type ClaimStatus = "found" | "supported" | "unsupported";

export interface ClaimRow {
  id: string;
  solicitationId: string;
  fileId: string;
  pageId: string;
  topic: string;
  text: string;
  quote: string;
  site: string;
  event: string;
  when: string;
  status: ClaimStatus;
}

/** A later document changing or contradicting an earlier one. */
export interface Change {
  id: string;
  solicitationId: string;
  topic: string;
  older: string;
  newer: string;
  kind: "changed" | "conflict";
  note: string;
}

/** One thing someone or the desk did, as it was at the time. */
export interface HistoryEvent {
  n: number;
  atMs: number;
  /** The person, or "desk" for something done under a rule. */
  who: string;
  what: string;
  /** The job, proposal or rule it is about. */
  about: string;
  detail: unknown;
}

/** The company the desk works for. A demo profile is kept apart from a real one. */
export interface Profile {
  business?: import("./profile.ts").Business;
  revision?: number;
  priority?: typeof import("./decision.ts").priorities[number];
  id: "demo" | "company";
  trades: string[];
  /** How the company would bid: as a prime or as a subcontractor. */
  role: string;
  territory: string;
}

export const demoProfile: Profile = {
  id: "demo",
  trades: [
    "stage rigging",
    "stage drapes and curtains",
    "theatrical lighting",
    "audiovisual systems",
  ],
  role: "a specialty subcontractor to a prime bidder",
  territory: "California",
};

const schema = `
CREATE TABLE IF NOT EXISTS solicitations (
  id TEXT PRIMARY KEY, created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, solicitation_id TEXT NOT NULL REFERENCES solicitations(id),
  key TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, sha256 TEXT NOT NULL,
  status TEXT NOT NULL, problem TEXT NOT NULL DEFAULT '', pages INTEGER NOT NULL DEFAULT 0,
  fetched_ms INTEGER NOT NULL, n INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS files_by_solicitation ON files(solicitation_id, n);
CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id), number INTEGER NOT NULL,
  text TEXT NOT NULL, readable INTEGER NOT NULL, topics TEXT
);
CREATE INDEX IF NOT EXISTS pages_by_file ON pages(file_id, number);
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY, solicitation_id TEXT NOT NULL, file_id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages(id), topic TEXT NOT NULL, text TEXT NOT NULL,
  quote TEXT NOT NULL, site TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL,
  status TEXT NOT NULL, reading INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS claims_by_solicitation ON claims(solicitation_id, topic);
CREATE TABLE IF NOT EXISTS changes (
  id TEXT PRIMARY KEY, solicitation_id TEXT NOT NULL, topic TEXT NOT NULL,
  older TEXT NOT NULL, newer TEXT NOT NULL, kind TEXT NOT NULL, note TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS current_files (
  solicitation_id TEXT NOT NULL, file_id TEXT NOT NULL, PRIMARY KEY (solicitation_id, file_id)
);
CREATE TABLE IF NOT EXISTS briefs (
  run_id TEXT PRIMARY KEY, solicitation_id TEXT NOT NULL, json TEXT NOT NULL,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS records (
  kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS history (
  n INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, who TEXT NOT NULL,
  what TEXT NOT NULL, about TEXT NOT NULL, json TEXT NOT NULL
);
`;

const toFile = (row: Row): FileVersion => ({
  id: row.id as string,
  solicitationId: row.solicitation_id as string,
  key: row.key as string,
  title: row.title as string,
  url: row.url as string,
  supplied: row.supplied === 1,
  sha256: row.sha256 as string,
  status: row.status as FileStatus,
  problem: row.problem as string,
  pages: row.pages as number,
  fetchedMs: row.fetched_ms as number,
  n: row.n as number,
});

const toPage = (row: Row): PageRow => ({
  id: row.id as string,
  fileId: row.file_id as string,
  number: row.number as number,
  text: row.text as string,
  readable: row.readable === 1,
  topics: row.topics === null ? null : (JSON.parse(row.topics as string) as string[]),
});

const toClaim = (row: Row): ClaimRow => ({
  id: row.id as string,
  solicitationId: row.solicitation_id as string,
  fileId: row.file_id as string,
  pageId: row.page_id as string,
  topic: row.topic as string,
  text: row.text as string,
  quote: row.quote as string,
  site: row.site as string,
  event: row.event as string,
  when: row.at as string,
  status: row.status as ClaimStatus,
});

/**
 * Bid Desk's record: the kit's runs and steps, and the ledger of what each solicitation's
 * documents say. Everything in it is keyed by what a file contains, so a file seen again
 * unchanged brings its pages and claims with it and nothing is read twice.
 */
export class Ledger extends RunLog<StepKind> {
  constructor(path: string) {
    super(path);
    this.exec(schema);
    this.addColumn("files", "supplied", "INTEGER NOT NULL DEFAULT 0");
  }

  /** Poll a check without loading every page and model response. */
  progress(runId: string) {
    const activity: Activity = {};
    let steps = 0,
      doing = "";
    for (const row of this.rows(
      `SELECT kind,status,count(*) AS n, max(rowid) AS last,
      CASE WHEN status='running' OR kind='rest' THEN substr(label,1,240) ELSE '' END AS label
      FROM steps WHERE run_id=? GROUP BY kind,status ORDER BY last`,
      runId,
    )) {
      const key = row.kind as StepKind;
      const part = activity[key] ?? { done: 0, running: 0, failed: 0, label: "" };
      part[row.status as "running" | "done" | "failed"] = Number(row.n);
      if (row.label) part.label = String(row.label);
      if (row.status === "running") doing = part.label;
      activity[key] = part;
      steps += Number(row.n);
    }
    return { steps, doing, activity };
  }

  reading() {
    return READING + 10000 * (this.profile().revision ?? 0);
  }

  totals(id: string, made?: string) {
    // Only display historical counts. A new check must still read the current revision.
    // 1.1 used the base reading alone. New briefs also record the profile revision.
    const version = made?.match(/^r(\d+)\.s\d+\.b\d+(?:\.(\d+))?$/);
    const reading = version ? Number(version[2] ?? version[1]) : this.reading();
    const [pages] = this.rows(
      `SELECT count(*) AS n,count(topics) AS sorted,sum(readable) AS readable FROM pages p
       JOIN current_files f ON p.file_id=f.file_id WHERE f.solicitation_id=?`,
      id,
    );
    const [claims] = this.rows(
      `SELECT count(*) AS n,sum(status='supported') AS supported,sum(status='unsupported') AS rejected FROM claims c
       JOIN current_files f ON f.file_id=c.file_id WHERE c.solicitation_id=? AND c.reading=?`,
      id,
      reading,
    );
    return {
      pages: Number(pages.n),
      readable: Number(pages.readable),
      sorted: Number(pages.sorted),
      claims: Number(claims.n),
      supported: Number(claims.supported),
      rejected: Number(claims.rejected),
    };
  }

  profile(id: Profile["id"] = this.get<Profile>("settings", "profile")?.id ?? "demo"): Profile {
    const [row] = this.rows("SELECT json FROM profiles WHERE id = ?", id);
    return row ? (JSON.parse(row.json as string) as Profile) : { ...demoProfile, id };
  }

  setProfile(profile: Profile): void {
    this.change(
      "INSERT INTO profiles (id, json) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json",
      profile.id,
      JSON.stringify(profile),
    );
  }

  addSolicitation(id: string, nowMs: number): void {
    this.change("INSERT OR IGNORE INTO solicitations (id, created_ms) VALUES (?, ?)", id, nowMs);
  }

  /**
   * Records a version of a document. The same contents at the same address is the version
   * already known, and is returned as it stands, with `fresh` false.
   */
  addFile(
    file: Omit<FileVersion, "id" | "n" | "pages"> & {
      pages: { number: number; text: string; readable: boolean }[];
    },
  ): { file: FileVersion; fresh: boolean } {
    const digest = file.sha256 ? file.sha256.slice(0, 16) : `none-${file.fetchedMs}`;
    const id = `${file.solicitationId}:${file.key}:${digest}`;
    const [known] = this.rows("SELECT * FROM files WHERE id = ?", id);
    if (known) return { file: toFile(known), fresh: false };
    const [{ n }] = this.rows(
      "SELECT COUNT(*) AS n FROM files WHERE solicitation_id = ?",
      file.solicitationId,
    );
    this.change(
      "INSERT INTO files (id, solicitation_id, key, title, url, sha256, status, problem, pages, fetched_ms, n, supplied) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      file.solicitationId,
      file.key,
      file.title,
      file.url,
      file.sha256,
      file.status,
      file.problem,
      file.pages.length,
      file.fetchedMs,
      (n as number) + 1,
      file.supplied ? 1 : 0,
    );
    for (const page of file.pages) {
      this.change(
        "INSERT INTO pages (id, file_id, number, text, readable) VALUES (?, ?, ?, ?, ?)",
        `${id}:p${page.number}`,
        id,
        page.number,
        page.text,
        page.readable ? 1 : 0,
      );
    }
    return { file: toFile(this.rows("SELECT * FROM files WHERE id = ?", id)[0]), fresh: true };
  }

  file(id: string): FileVersion | undefined {
    const [row] = this.rows("SELECT * FROM files WHERE id = ?", id);
    return row && toFile(row);
  }

  /** Every version of every document of a solicitation, in the order first seen. */
  files(solicitationId: string): FileVersion[] {
    return this.rows(
      "SELECT * FROM files WHERE solicitation_id = ? ORDER BY n",
      solicitationId,
    ).map(toFile);
  }

  /** Which versions make up the solicitation as it now stands: the whole list, replacing the last. */
  setCurrent(solicitationId: string, fileIds: string[]): void {
    this.change("DELETE FROM current_files WHERE solicitation_id = ?", solicitationId);
    for (const fileId of fileIds) {
      this.change(
        "INSERT OR IGNORE INTO current_files (solicitation_id, file_id) VALUES (?, ?)",
        solicitationId,
        fileId,
      );
    }
  }

  current(solicitationId: string): FileVersion[] {
    return this.rows(
      "SELECT f.* FROM files f JOIN current_files c ON c.file_id = f.id WHERE c.solicitation_id = ? ORDER BY c.rowid",
      solicitationId,
    ).map(toFile);
  }

  page(id: string): PageRow | undefined {
    const [row] = this.rows("SELECT * FROM pages WHERE id = ?", id);
    return row && toPage(row);
  }

  pages(fileId: string): PageRow[] {
    return this.rows("SELECT * FROM pages WHERE file_id = ? ORDER BY number", fileId).map(toPage);
  }

  /** Briefing needs only page numbers, never the full text of every PDF. */
  unreadable(fileId: string): number[] {
    return this.rows(
      "SELECT number FROM pages WHERE file_id = ? AND readable = 0 ORDER BY number",
      fileId,
    ).map((row) => row.number as number);
  }

  setTopics(pageId: string, topics: string[]): void {
    this.change("UPDATE pages SET topics = ? WHERE id = ?", JSON.stringify(topics), pageId);
  }

  /** Records what a page says on a topic. Reading the same page again replaces nothing. */
  addClaims(
    page: PageRow,
    solicitationId: string,
    topic: string,
    found: Pick<ClaimRow, "text" | "quote" | "site" | "event" | "when">[],
  ): ClaimRow[] {
    const reading = this.reading();
    return found.map((claim, index) => {
      const id = `${page.id}:${topic}:r${reading}:c${index + 1}`;
      this.change(
        "INSERT OR IGNORE INTO claims (id, solicitation_id, file_id, page_id, topic, text, quote, site, event, at, status, reading) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'found', ?)",
        id,
        solicitationId,
        page.fileId,
        page.id,
        topic,
        claim.text,
        claim.quote,
        claim.site,
        claim.event,
        claim.when,
        reading,
      );
      return toClaim(this.rows("SELECT * FROM claims WHERE id = ?", id)[0]);
    });
  }

  claim(id: string): ClaimRow | undefined {
    const [row] = this.rows("SELECT * FROM claims WHERE id = ?", id);
    return row && toClaim(row);
  }

  setClaimStatus(id: string, status: ClaimStatus): void {
    this.change("UPDATE claims SET status = ? WHERE id = ?", status, id);
  }

  /** The checked claims of the solicitation as it now stands, in document then page order. */
  standing(solicitationId: string, topic?: string): ClaimRow[] {
    return this.rows(
      `SELECT c.* FROM claims c
         JOIN current_files cur ON cur.file_id = c.file_id AND cur.solicitation_id = c.solicitation_id
         JOIN files f ON f.id = c.file_id JOIN pages p ON p.id = c.page_id
        WHERE c.solicitation_id = ? AND c.status = 'supported' AND c.reading = ?
          AND (? IS NULL OR c.topic = ?)
        ORDER BY cur.rowid, p.number, c.rowid`,
      solicitationId,
      this.reading(),
      topic ?? null,
      topic ?? null,
    ).map(toClaim);
  }

  addChange(change: Omit<Change, "id">): void {
    this.change(
      "INSERT OR IGNORE INTO changes (id, solicitation_id, topic, older, newer, kind, note) VALUES (?, ?, ?, ?, ?, ?, ?)",
      `${change.older}>${change.newer}`,
      change.solicitationId,
      change.topic,
      change.older,
      change.newer,
      change.kind,
      change.note,
    );
  }

  /** The changes between documents that are both part of the solicitation as it now stands. */
  changes(solicitationId: string): Change[] {
    const standing = new Set(this.standing(solicitationId).map((claim) => claim.id));
    return this.rows(
      "SELECT * FROM changes WHERE solicitation_id = ? ORDER BY rowid",
      solicitationId,
    )
      .map((row) => ({
        id: row.id as string,
        solicitationId: row.solicitation_id as string,
        topic: row.topic as string,
        older: row.older as string,
        newer: row.newer as string,
        kind: row.kind as Change["kind"],
        note: row.note as string,
      }))
      .filter((change) => standing.has(change.older) && standing.has(change.newer));
  }

  saveBrief(runId: string, solicitationId: string, json: string, nowMs: number): void {
    this.change(
      "INSERT INTO briefs (run_id, solicitation_id, json, created_ms) VALUES (?, ?, ?, ?) ON CONFLICT (run_id) DO UPDATE SET json = excluded.json",
      runId,
      solicitationId,
      json,
      nowMs,
    );
  }

  /** The brief of the latest check of a solicitation, if there has been one. */
  lastBrief(solicitationId: string): string | undefined {
    const [row] = this.rows(
      "SELECT json FROM briefs WHERE solicitation_id = ? ORDER BY created_ms DESC, rowid DESC LIMIT 1",
      solicitationId,
    );
    return row?.json as string | undefined;
  }

  brief(runId: string): string | undefined {
    const [row] = this.rows("SELECT json FROM briefs WHERE run_id = ?", runId);
    return row?.json as string | undefined;
  }

  /** Keeps a decision, proposal, rule or task under its ID, replacing how it stood. */
  put<T>(kind: string, id: string, value: T): T {
    this.change(
      "INSERT INTO records (kind, id, json) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET json = excluded.json",
      kind,
      id,
      JSON.stringify(value),
    );
    return value;
  }

  get<T>(kind: string, id: string): T | undefined {
    const [row] = this.rows("SELECT json FROM records WHERE kind = ? AND id = ?", kind, id);
    return row && (JSON.parse(row.json as string) as T);
  }

  /** Every record of a kind, in the order first kept. */
  all<T>(kind: string): T[] {
    return this.rows("SELECT json FROM records WHERE kind = ? ORDER BY rowid", kind).map(
      (row) => JSON.parse(row.json as string) as T,
    );
  }

  /** Adds to the history of who did what. Nothing in it is ever changed or removed. */
  note(event: Omit<HistoryEvent, "n">): void {
    this.change(
      "INSERT INTO history (at_ms, who, what, about, json) VALUES (?, ?, ?, ?, ?)",
      event.atMs,
      event.who,
      event.what,
      event.about,
      JSON.stringify(event.detail),
    );
  }

  history(about?: string): HistoryEvent[] {
    return this.rows(
      "SELECT * FROM history WHERE (? IS NULL OR about = ?) ORDER BY n",
      about ?? null,
      about ?? null,
    ).map((row) => ({
      n: row.n as number,
      atMs: row.at_ms as number,
      who: row.who as string,
      what: row.what as string,
      about: row.about as string,
      detail: JSON.parse(row.json as string) as unknown,
    }));
  }
}
