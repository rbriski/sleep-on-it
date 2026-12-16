import type { Purpose } from "../../apps/sleep-on-it/research/types.ts";
import type { ModelClient, ModelReply, ModelRequest } from "../../kit/model/model.ts";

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
  /** Pairs of claims that look contradictory, by their numbers in the list shown. */
  pairs?: (claims: string[]) => number[][];
  /** What comparing two claims finds. Left out, they conflict. */
  verdict?: (first: string, second: string) => string;
  parked?: FakeParked[];
  /** Which matters, by number, the Planner says each part takes up. Not said, when left out. */
  covers?: number[][];
  /** What a full answer should cover, named before any research. None, when left out. */
  matters?: string[];
  /** What the owner asked to be handed. Nothing beyond an answer, when left out. */
  askedFor?: string[];
  /** What the owner is asked before the research starts. Nothing, when left out. */
  asks?: FakeParked[];
  /** How well the findings cover a matter. Settled, when left out. */
  coverage?: (matter: string, call: number) => "settled" | "thin" | "missing";
  /** New parts the director asks for. `call` counts its calls, from 1. */
  /** What the Director names, by call and by whether it was asked to look wider or deeper. */
  next?: (call: number, aim: "wider" | "deeper") => string[];
  cost?: Partial<Record<Purpose, number>>;
  delayMs?: number;
  /** Whether the Proofreader finds this written passage unbacked. Never, when left out. */
  unbacked?: (passage: string, callNumber: number) => boolean;
  /** What a finding found unbacked is rewritten to. The finding with "(amended)" when left out. */
  amended?: string;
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
      const purpose = request.purpose as Purpose;
      const failure = script.fail?.(request, calls.length);
      if (failure) throw failure;
      if (script.delayMs) await new Promise((resolve) => setTimeout(resolve, script.delayMs));
      const reply = (value: unknown, more: Partial<ModelReply> = {}): ModelReply => ({
        text: typeof value === "string" ? value : `Here you go: ${JSON.stringify(value)}`,
        costUsd: script.cost?.[purpose] ?? 0.01,
        searches: 0,

        pages: [],
        ...more,
      });
      // The prompts quote their inputs between triple quotes.
      const quoted = [...request.prompt.matchAll(/"""([\s\S]*?)"""/g)].map((match) => match[1]);
      switch (purpose) {
        case "plan":
          return reply({
            topics: script.topics ?? ["first", "second", "third"],
            ...(script.covers ? { covers: script.covers } : {}),
          });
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
          const url =
            /nothing else:\n(\S+)/.exec(request.prompt)?.[1] ??
            /web page at (\S+),/.exec(request.prompt)?.[1] ??
            "";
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
        case "sift": {
          const claims = [...request.prompt.matchAll(/^\d+\. (.*)$/gm)].map((match) => match[1]);
          return reply({ pairs: script.pairs?.(claims) ?? [] });
        }
        case "compare":
          return reply({
            verdict: script.verdict?.(quoted[0], quoted[2]) ?? "conflict",
            note: `One says "${quoted[0]}", the other "${quoted[2]}".`,
          });
        case "write":
          return reply(
            `### About ${quoted[1]}\nSection number ${count("write")}. ${(request.prompt.match(/\[[^\]]*\]\(https:[^)]+\)/g) ?? []).join(" ")}`.trim(),
          );
        case "proof":
          return reply({
            verdict: script.unbacked?.(quoted[1], count("proof")) ? "unbacked" : "backed",
            problem: "It says more than the page.",
          });
        case "mend":
          // The same clerk mends a section, a finding or the short answer.
          if (request.prompt.includes('{"finding"')) {
            return reply({ finding: script.amended ?? `${quoted[1]} (amended)` });
          }
          if (request.prompt.includes("Write the short answer again")) {
            return reply(`Answer rewritten ${count("mend")}.`);
          }
          return reply(
            `### About ${quoted[1]}\nMended section. ${(quoted[2].match(/\[[^\]]*\]\(https:[^)]+\)/g) ?? []).join(" ")}`.trim(),
          );
        case "decide":
          return reply({ parked: script.parked ?? [] });
        case "brief":
          return reply({
            perspectives: ["a careful adviser"],
            matters: script.matters ?? [],
            asked: script.askedFor ?? [],
          });
        case "deliver":
          return reply(`### What you wanted\nDelivery number ${count("deliver")}.`);
        case "clarify":
          return reply({ questions: script.asks ?? [] });
        case "cover":
          return reply({ coverage: script.coverage?.(quoted[1], count("cover")) ?? "settled" });
        case "next":
          return reply({
            parts: (
              script.next?.(
                count("next"),
                /has not covered|do not settle/.test(request.prompt) ? "wider" : "deeper",
              ) ?? []
            ).map((text) => ({ text })),
          });
        case "report": {
          // Each finding names every page the sections cite, as a careful writer would.
          const urls = [
            ...new Set(request.prompt.match(/https:\/\/example\.com\/[\w/.-]+/g) ?? []),
          ];
          return reply({
            answer: `Report number ${count("report")}.`,
            findings: [{ text: "It holds.", urls: [...urls, "https://not-read.example/x"] }],
            assumed: [],
            unconfirmed: ["The price on your dates."],
          });
        }
      }
    },
  };
  return { client, calls, count };
}
