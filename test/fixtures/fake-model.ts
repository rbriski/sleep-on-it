import type { ModelClient, ModelReply, ModelRequest, Purpose } from "../../src/providers/model.ts";

export interface FakeReview {
  follow_ups?: string[];
  parked?: { question: string; options: string[]; assumption: string; why?: string }[];
}

export interface FakeScript {
  topics?: string[];
  /** Called once per review, with the review's number starting at 1. */
  review?: (round: number) => FakeReview;
  /** Called once per checking pass, with the pass's number starting at 1. */
  checks?: (pass: number) => string[];
  /** How each double-check turns out. Confirmed when left out. */
  verdict?: (prompt: string) => string;
  cost?: Partial<Record<Purpose, number>>;
  delayMs?: number;
  /** Return an error to make a request fail. */
  fail?: (request: ModelRequest, callNumber: number) => Error | undefined;
}

export function fakeModel(script: FakeScript = {}) {
  const calls: ModelRequest[] = [];
  let reviews = 0;
  let passes = 0;
  const client: ModelClient = {
    async complete(request): Promise<ModelReply> {
      calls.push(request);
      const failure = script.fail?.(request, calls.length);
      if (failure) throw failure;
      if (script.delayMs) await new Promise((resolve) => setTimeout(resolve, script.delayMs));
      const reply = (text: string, searches = 0): ModelReply => ({
        text,
        costUsd: script.cost?.[request.purpose] ?? 0.01,
        searches,
        sources: searches ? [{ url: `https://example.com/${calls.length}`, title: "A page" }] : [],
        pages: [],
      });
      switch (request.purpose) {
        case "plan":
          return reply(JSON.stringify({ topics: script.topics ?? ["first", "second", "third"] }));
        case "investigate":
          return reply(
            request.prompt.includes("VERDICT:")
              ? `What I found.\nVERDICT: ${script.verdict?.(request.prompt) ?? "confirmed"}\nSUMMARY: The short version.`
              : "What I found.\nSUMMARY: The short version.",
            1,
          );
        case "reflect":
          return reply(`Here you go: ${JSON.stringify(script.review?.(++reviews) ?? {})}`);
        case "check":
          return reply(JSON.stringify({ questions: script.checks?.(++passes) ?? [] }));
        case "find":
          return reply('{"pages": []}');
        case "read":
          return reply('{"claims": []}');
        case "support":
          return reply('{"supported": true}');
        case "report":
          return reply(`## The short answer\nReport number ${count("report")}.`);
      }
    },
  };
  const count = (purpose: Purpose) => calls.filter((call) => call.purpose === purpose).length;
  return { client, calls, count };
}
