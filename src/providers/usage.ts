import { readFileSync } from "node:fs";

/** How much of the account's allowance is used, as ChatGPT itself reports it. */
export interface Allowance {
  /** Of the current window, 0 to 100. */
  usedPercent: number;
  /** When the window starts afresh. */
  resetAtMs: number;
}

/** Where ChatGPT answers for a signed-in account's usage: the address Codex's own status uses. */
export const USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";

/**
 * Asks ChatGPT how much of the account's allowance is used. The address is not a
 * published interface, so any surprise (no answer, a changed shape, no sign-in) gives
 * undefined and the caller carries on without knowing.
 */
export async function allowance(url: string, signInFile: string): Promise<Allowance | undefined> {
  try {
    const saved = JSON.parse(readFileSync(signInFile, "utf8")) as {
      openai?: { access?: string; accountId?: string };
    };
    if (!saved.openai?.access) return undefined;
    const response = await fetch(url, {
      headers: {
        authorization: `Bearer ${saved.openai.access}`,
        "chatgpt-account-id": saved.openai.accountId ?? "",
        accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as {
      rate_limit?: { primary_window?: { used_percent?: unknown; reset_at?: unknown } };
    };
    const window = body.rate_limit?.primary_window;
    if (typeof window?.used_percent !== "number" || typeof window.reset_at !== "number") {
      return undefined;
    }
    return { usedPercent: window.used_percent, resetAtMs: window.reset_at * 1000 };
  } catch {
    return undefined;
  }
}
