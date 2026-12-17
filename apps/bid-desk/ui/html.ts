export const esc = (s: unknown) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const btn = (label: string, action: string, id = "", style = "") =>
  `<button type="button" class="${style}" data-action="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
export const tag = (label: string, style = "") => `<span class="tag ${style}">${esc(label)}</span>`;
export const time = (ms?: number) =>
  ms
    ? new Date(ms).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Never";
export const empty = (text: string) => `<p class="empty">${esc(text)}</p>`;
