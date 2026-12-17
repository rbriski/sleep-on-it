import { checklist } from "../../apps/bid-desk/desk/checklist.ts";
import type { ModelClient, ModelReply, ModelRequest } from "../../kit/model/model.ts";

interface FakeClaim {
  text: string;
  quote: string;
  site?: string;
  event?: string;
  when?: string;
}

/** What each of Bid Desk's clerks answers. */
export interface DeskScript {
  /** The topics a page bears on. Left out: scope, for a page that says "rigging". */
  topics?: (page: string) => string[];
  /** What a page says on a topic. Left out: its first line, quoted. */
  claims?: (page: string, topic: string) => FakeClaim[];
  supported?: (claim: string) => boolean;
  /** The changes the comparer finds, from the numbered claims it is shown. */
  changes?: (shown: string) => { older: number; newer: number; kind?: string; note?: string }[];
  /** The brief, from the prompt. Left out: one requirement resting on every claim shown. */
  brief?: (prompt: string) => unknown;
  /** How a change is placed. Left out: power moved from the owner to the contractor. */
  situation?: (prompt: string) => unknown;
}

const between = (prompt: string) => prompt.split("----------")[1]?.trim() ?? "";

export function fakeDesk(script: DeskScript = {}) {
  const calls: ModelRequest[] = [];
  const client: ModelClient = {
    async complete(request): Promise<ModelReply> {
      calls.push(request);
      const reply = (value: unknown): ModelReply => ({
        text: `Here: ${JSON.stringify(value)}`,
        costUsd: 0,
        searches: 0,
        pages: [],
      });
      const page = between(request.prompt);
      const first = page.split("\n")[0];
      switch (request.purpose) {
        case "screen":
          return reply({
            topics: script.topics?.(page) ?? (/rigging/i.test(page) ? ["scope"] : []),
          });
        case "read": {
          const topic =
            checklist.find((one) => request.prompt.includes(one.question.split("{trades}")[0]))
              ?.id ?? "";
          return reply({
            claims: script.claims?.(page, topic) ?? [{ text: `It says: ${first}`, quote: first }],
          });
        }
        case "support": {
          const claim = /Claim:\n"""([\s\S]*?)"""/.exec(request.prompt)?.[1] ?? "";
          return reply({ supported: script.supported?.(claim) ?? true });
        }
        case "compare":
          return reply({ changes: script.changes?.(request.prompt) ?? [] });
        case "situate":
          return reply(
            script.situation?.(request.prompt) ?? {
              moved: true,
              work: "power",
              from: "owner",
              to: "contractor",
              trade: "audiovisual systems",
              tradeNamed: false,
              unsettled: "Which subcontractor carries the power cost?",
            },
          );
        case "section":
        case "brief": {
          const numbers = [...request.prompt.matchAll(/^ {2}(\d+)\. /gm)].map((match) =>
            Number(match[1]),
          );
          const section = /Write only (\w+)\./.exec(request.prompt)?.[1] ?? "";
          return reply({
            [section]: section === "solicitation" || section === "recommendation" ? {} : [],
            ...(script.brief?.(request.prompt) ?? {
              scope: [{ work: "Work found.", claims: numbers }],
              requirements: [{ text: "Everything verified.", binds: "both", claims: numbers }],
              recommendation: {
                action: "review for estimate",
                reason: "Work found.",
                claims: numbers.slice(0, 1),
              },
            }),
          });
        }
      }
      throw new Error(`The fake desk has no answer for ${request.purpose}.`);
    },
  };
  const count = (purpose: string) => calls.filter((call) => call.purpose === purpose).length;
  return { client, calls, count };
}
