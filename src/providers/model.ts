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
  | "next"
  | "report";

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
