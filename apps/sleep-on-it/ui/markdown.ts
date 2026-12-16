import { marked } from "marked";

const allowed = new Set([
  "A",
  "B",
  "BLOCKQUOTE",
  "BR",
  "CODE",
  "DEL",
  "EM",
  "H1",
  "H2",
  "H3",
  "H4",
  "HR",
  "I",
  "LI",
  "OL",
  "P",
  "PRE",
  "STRONG",
  "TABLE",
  "TBODY",
  "TD",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);

/**
 * Turns a report into HTML that is safe to show. The report is written by a model from
 * pages on the web, so nothing in it is trusted: only plain formatting survives, and
 * links must be ordinary web addresses.
 */
export function renderMarkdown(markdown: string): string {
  const holder = document.createElement("template");
  holder.innerHTML = marked.parse(markdown.replaceAll("<", "&lt;"), { async: false });
  for (const element of [...holder.content.querySelectorAll("*")]) {
    if (!allowed.has(element.tagName)) {
      element.replaceWith(document.createTextNode(element.textContent ?? ""));
      continue;
    }
    const href = element.getAttribute("href");
    for (const name of element.getAttributeNames()) element.removeAttribute(name);
    if (element.tagName === "A" && href && /^https?:\/\//i.test(href)) {
      element.setAttribute("href", href);
      element.setAttribute("target", "_blank");
      element.setAttribute("rel", "noopener noreferrer");
    }
  }
  return holder.innerHTML;
}
