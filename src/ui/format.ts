const escapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes text for use inside HTML. */
export const h = (text: string | number): string =>
  String(text).replace(/[&<>"']/g, (character) => escapes[character]);

export const money = (usd: number): string => `$${usd.toFixed(2)}`;

export const clock = (ms: number): string =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export const day = (ms: number): string =>
  new Date(ms).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

export function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

export const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? "" : "s"}`;
