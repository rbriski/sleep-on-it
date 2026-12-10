import {
  type ModelClient,
  ModelError,
  type ModelReply,
  type Purpose,
  type Source,
} from "./model.ts";

export const OPENROUTER_API = "https://openrouter.ai/api/v1";
/** A low-cost model with a large context and reliable tool use. */
export const DEFAULT_MODEL = "deepseek/deepseek-v4-flash-0731";

export interface OpenRouterOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

// Generous, because some models spend output tokens on reasoning before they answer.
const outputTokens: Record<Purpose, number> = {
  plan: 3000,
  investigate: 5000,
  reflect: 4000,
  report: 16000,
};

interface ResponsesReply {
  output?: {
    type: string;
    content?: { type: string; text?: string; annotations?: Record<string, unknown>[] }[];
  }[];
  usage?: { cost?: number; server_tool_use_details?: { web_search_requests?: number } };
  error?: { message?: string };
}

function failure(status: number): "not-signed-in" | "out-of-credit" | "temporary" {
  if (status === 401 || status === 403) return "not-signed-in";
  if (status === 402) return "out-of-credit";
  return "temporary";
}

async function call(
  url: string,
  apiKey: string,
  body?: unknown,
  timeoutMs = 300_000,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Sleep On It",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ModelError("temporary", `Could not reach OpenRouter: ${(error as Error).message}`);
  }
  const text = await response.text();
  if (!response.ok) {
    let message = text.slice(0, 300);
    try {
      message = (JSON.parse(text) as ResponsesReply).error?.message ?? message;
    } catch {}
    throw new ModelError(
      failure(response.status),
      `OpenRouter said ${response.status}: ${message}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ModelError("temporary", "OpenRouter sent a reply that was not JSON.");
  }
}

export function openRouter({
  apiKey,
  model,
  baseUrl = OPENROUTER_API,
}: OpenRouterOptions): ModelClient {
  return {
    async complete(request): Promise<ModelReply> {
      const reply = (await call(`${baseUrl}/responses`, apiKey, {
        model,
        instructions: request.system,
        input: request.prompt,
        max_output_tokens: outputTokens[request.purpose],
        tools: request.search
          ? [{ type: "openrouter:web_search", parameters: { max_results: 5, max_uses: 4 } }]
          : undefined,
      })) as ResponsesReply;
      if (reply.error) {
        throw new ModelError(
          "temporary",
          `OpenRouter reported: ${reply.error.message ?? "an error"}`,
        );
      }
      const parts = (reply.output ?? [])
        .filter((item) => item.type === "message")
        .flatMap((item) => item.content ?? [])
        .filter((part) => part.type === "output_text");
      const text = parts.map((part) => part.text ?? "").join("");
      if (!text.trim()) throw new ModelError("temporary", "The model sent an empty reply.");
      const sources = new Map<string, Source>();
      for (const note of parts.flatMap((part) => part.annotations ?? [])) {
        if (note.type !== "url_citation" || typeof note.url !== "string") continue;
        if (!sources.has(note.url)) {
          sources.set(note.url, { url: note.url, title: String(note.title ?? note.url) });
        }
      }
      return {
        text,
        costUsd: reply.usage?.cost ?? 0,
        searches: reply.usage?.server_tool_use_details?.web_search_requests ?? 0,
        sources: [...sources.values()],
      };
    },
  };
}

export interface KeyInfo {
  label: string;
  /** The spend limit set on the key, or null when it has none. */
  limitUsd: number | null;
  remainingUsd: number | null;
  usedUsd: number;
}

export async function keyInfo(options: { apiKey: string; baseUrl?: string }): Promise<KeyInfo> {
  const url = `${options.baseUrl ?? OPENROUTER_API}/key`;
  const { data } = (await call(url, options.apiKey, undefined, 20_000)) as {
    data: {
      label?: string;
      limit?: number | null;
      limit_remaining?: number | null;
      usage?: number;
    };
  };
  return {
    label: data.label ?? "",
    limitUsd: data.limit ?? null,
    remainingUsd: data.limit_remaining ?? null,
    usedUsd: data.usage ?? 0,
  };
}
