import type { ModelClient, ModelReply, ModelRequest, Purpose } from "../../src/providers/model.ts";

export interface FakeParked {
  question: string;
  options: string[];
  assumption: string;
  why?: string;
}

/** What each clerk answers. Left out, every search finds two new pages with one true claim each. */
export interface FakeScript {
  topics?: string[];
  /** The addresses a search finds. `search` counts the searches made so far, from 1. */
  pages?: (subquestion: string, search: number) => string[];
  /** What a page holds, or null for a page that cannot be fetched. */
  pageText?: (url: string) => string | null;
  claims?: (url: string) => { text: string; quote: string }[];
  supported?: (claim: string) => boolean;
  /** New searches the gap-finder asks for. `call` counts its calls, from 1. */
  gaps?: (subquestion: string, call: number) => string[];
  parked?: FakeParked[];
  cost?: Partial<Record<Purpose, number>>;
  delayMs?: number;
  /** Return an error to make a request fail. */
  fail?: (request: ModelRequest, callNumber: number) => Error | undefined;
}

export const pageSays = (url: string) => `this page at ${url} states one plain fact for certain`;

export function fakeModel(script: FakeScript = {}) {
  const calls: ModelRequest[] = [];
  const count = (purpose: Purpose) => calls.filter((call) => call.purpose === purpose).length;
  const client: ModelClient = {
    async complete(request): Promise<ModelReply> {
      calls.push(request);
      const failure = script.fail?.(request, calls.length);
      if (failure) throw failure;
      if (script.delayMs) await new Promise((resolve) => setTimeout(resolve, script.delayMs));
      const reply = (value: unknown, more: Partial<ModelReply> = {}): ModelReply => ({
        text: typeof value === "string" ? value : `Here you go: ${JSON.stringify(value)}`,
        costUsd: script.cost?.[request.purpose] ?? 0.01,
        searches: 0,

        pages: [],
        ...more,
      });
      // The prompts quote their inputs between triple quotes.
      const quoted = [...request.prompt.matchAll(/"""([\s\S]*?)"""/g)].map((match) => match[1]);
      switch (request.purpose) {
        case "plan":
          return reply({ topics: script.topics ?? ["first", "second", "third"] });
        case "find": {
          const search = count("find");
          const urls = script.pages?.(quoted[1], search) ?? [
            `https://example.com/${search}/a`,
            `https://example.com/${search}/b`,
          ];
          return reply(
            { pages: urls.map((url) => ({ url, title: `Page ${url}` })) },
            { searches: 1 },
          );
        }
        case "read": {
          const url = /nothing else:\n(\S+)/.exec(request.prompt)?.[1] ?? "";
          const text = script.pageText ? script.pageText(url) : `Intro. ${pageSays(url)}. End.`;
          const claims = script.claims?.(url) ?? [
            { text: `Fact from ${url}`, quote: pageSays(url) },
          ];
          return reply({ claims }, { pages: text === null ? [] : [{ url, text }] });
        }
        case "support":
          return reply({ supported: script.supported?.(quoted[0]) ?? true });
        case "gap":
          return reply({ searches: script.gaps?.(quoted[1], count("gap")) ?? [] });
        case "write":
          return reply(`### About ${quoted[1]}\nSection number ${count("write")}.`);
        case "decide":
          return reply({ parked: script.parked ?? [] });
        case "report":
          return reply(
            `## The short answer\nReport number ${count("report")}.\n=====\n## What I could not confirm\nNothing.`,
          );
      }
    },
  };
  return { client, calls, count };
}
