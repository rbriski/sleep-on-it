/** What the research steps need from a model, whoever provides it. */
export type Purpose =
  | "plan"
  | "find"
  | "read"
  | "support"
  | "gap"
  | "sift"
  | "compare"
  | "write"
  | "decide"
  | "brief"
  | "clarify"
  | "cover"
  | "next"
  | "report"
  | "deliver"
  | "proof"
  | "mend";

/** Which model a job goes to. Small jobs go to the smaller model where one is set. */
export type ModelSize = "small" | "large";

export interface ModelRequest {
  purpose: Purpose;
  system: string;
  prompt: string;
  /** Let the model search the web for this request. Searches go through Codex. */
  search: boolean;
  /** Let the model fetch web pages it is given, and nothing else. */
  read?: boolean;
  /** Large when left out. */
  size?: ModelSize;
}

/** A web page as the model was shown it. */
export interface Page {
  url: string;
  text: string;
}

export interface Source {
  url: string;
  title: string;
}

export interface ModelReply {
  text: string;
  costUsd: number;
  searches: number;
  /** The pages fetched for this reply, in order. */
  pages: Page[];
}

export interface ModelClient {
  complete(request: ModelRequest): Promise<ModelReply>;
}

export type ModelFailure = "not-signed-in" | "usage-limit" | "temporary";

export class ModelError extends Error {
  readonly failure: ModelFailure;
  constructor(failure: ModelFailure, message: string) {
    super(message);
    this.name = "ModelError";
    this.failure = failure;
  }
}

const UNITS: Record<string, number> = {
  second: 1000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
};

/**
 * When a usage limit says it lifts, if its message says so: "try again at Jan 10th, 2027
 * 10:08 AM" or "try again in 3 hours 20 minutes". A time with no zone is this computer's.
 */
export function retryAt(message: string, nowMs: number): number | undefined {
  const at = /try again (?:at|on|after) ([^.]*\d)(?: ?([AP]M))?/i.exec(message);
  if (at) {
    const when = Date.parse(
      `${at[1].replace(/(\d)(st|nd|rd|th)\b/gi, "$1")} ${at[2] ?? ""}`.trim(),
    );
    if (!Number.isNaN(when)) return when;
  }
  const within = /try again in ((?:\d+ ?(?:second|minute|hour|day)s?[, ]*(?:and )?)+)/i.exec(
    message,
  );
  if (!within) return undefined;
  let wait = 0;
  for (const [, count, unit] of within[1].matchAll(/(\d+) ?(second|minute|hour|day)/gi)) {
    wait += Number(count) * UNITS[unit.toLowerCase()];
  }
  return nowMs + wait;
}
