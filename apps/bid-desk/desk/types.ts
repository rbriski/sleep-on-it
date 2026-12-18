export { queues } from "../../../kit/workflow/queues.ts";

export const TASK_QUEUE = "bid-desk";

/**
 * Raise when the checklist or the sorter's, reader's or checker's prompt changes. Pages are
 * then sorted and read afresh, and what an earlier reading found stops standing.
 */
export const READING = 6;

/**
 * Raise when the briefer's prompt or what a brief holds changes. A brief written before
 * then no longer stands for an unchanged packet: it is written again from what was read.
 */
export const BRIEFING = 10;

/** Written independently before open questions and the recommendation. */
export const sections = [
  "solicitation",
  "sites",
  "scope",
  "events",
  "requirements",
  "changes",
  "missing",
] as const;
export type Section = (typeof sections)[number] | "open" | "recommendation";
export const sectionId = (runId: string, section: Section) => `${runId}:brief:${section}`;

/** A document of a solicitation, as its listing names it. */
export interface DocumentRef {
  /** A short name for the document, unique within the solicitation. */
  key: string;
  title: string;
  url: string;
  /** The owner attached this file themselves; the desk did not go and get it. */
  supplied?: boolean;
}

/** One check of a solicitation: the documents known for it now. */
export interface PacketInput {
  reading?: number;
  desktop?: boolean;
  runId: string;
  solicitationId: string;
  documents: DocumentRef[];
  /**
   * The day the brief is written for, in words a person would use. A watching desk gives
   * today; a replay of an old packet gives the day it is replaying.
   */
  asOf: string;
  /** How long to wait when the account's usage limit is reached and does not say when it lifts. */
  restMs: number;
}

export interface FileInput {
  reading?: number;
  runId: string;
  fileId: string;
  restMs: number;
}

/** The jobs Bid Desk gives a model, by name. */
export type Purpose = "screen" | "read" | "support" | "compare" | "section" | "brief" | "situate";
