import type { Page } from "../model/model.ts";

/**
 * Reads a web page as the owner's own browser would see it. "gone" when the site says
 * there is no such page; null when the browser could not read it.
 */
export type PageReader = (url: string) => Promise<Page | "gone" | null>;

/** A page with less text than this is an empty shell. */
const LEAST_TEXT = 200;
/** A short page saying one of these is a site refusing the visit, not the page asked for. */
const REFUSAL =
  /access denied|security verification|just a moment|checking your browser|verify you are (a )?human|are you a robot|unusual traffic|captcha|enable javascript/i;
const LONGEST_REFUSAL = 1500;

/** True when what came back is a real page and not a refusal or an empty shell. */
export function usable(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < LEAST_TEXT) return false;
  return !(trimmed.length < LONGEST_REFUSAL && REFUSAL.test(trimmed));
}

/**
 * Pages read through the app's own browser window, which the app offers on a local
 * address. Many sites refuse anything that is not a real browser; this one is. Any
 * failure gives null, and the caller falls back to the model's own fetching; a page that
 * is not there is "gone", and nothing more is tried.
 */
export function browserPages(service: { url: string; token: string }): PageReader {
  return async (url) => {
    try {
      const response = await fetch(`${service.url}/read`, {
        method: "POST",
        headers: { authorization: `Bearer ${service.token}`, "content-type": "application/json" },
        body: JSON.stringify({ url }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) return null;
      const page = (await response.json()) as { text?: unknown; status?: unknown };
      const status = typeof page.status === "number" ? page.status : 200;
      // Not found, or removed: what came back is the site's notice, not a page to read.
      if (status === 404 || status === 410) return "gone";
      if (status >= 400) return null;
      if (typeof page.text !== "string" || !usable(page.text)) return null;
      return { url, text: page.text };
    } catch {
      return null;
    }
  };
}
