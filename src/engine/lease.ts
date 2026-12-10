import { chmodSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class EngineBusyError extends Error {
  constructor() {
    super("Sleep On It is already running with this data folder.");
    this.name = "EngineBusyError";
  }
}

/**
 * One engine per data folder. SQLite holds an operating-system file lock for as long as
 * this process lives and the system releases it even after a crash. Never delete the
 * file: that would allow two locks on two different files.
 */
export function acquireLease(directory: string): { release(): void } {
  const path = join(directory, "engine-lock.sqlite");
  const database = new DatabaseSync(path);
  try {
    chmodSync(path, 0o600);
    database.exec("PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE;");
  } catch (error) {
    database.close();
    const code = (error as { errcode?: number }).errcode;
    if (code === 5 || code === 6) throw new EngineBusyError();
    throw error;
  }
  let released = false;
  return {
    release() {
      if (released) return;
      database.close();
      released = true;
    },
  };
}
