/** What the research steps need from a model, whoever provides it. */
export type Purpose = "plan" | "investigate" | "reflect" | "check" | "report";

export interface ModelRequest {
  purpose: Purpose;
  system: string;
  prompt: string;
  /** Let the model search the web for this request. */
  search: boolean;
}

export interface Source {
  url: string;
  title: string;
}

export interface ModelReply {
  text: string;
  costUsd: number;
  searches: number;
  sources: Source[];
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
