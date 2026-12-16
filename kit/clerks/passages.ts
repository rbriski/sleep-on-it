// A written section, cut into the passages that can each be checked against the claims
// it cites: the run of words up to and including a group of links. Cutting is by code so
// that a passage found unbacked can be taken out again exactly.

/** One checkable piece of a section: its words as they stand in it, and the pages it cites. */
export interface Passage {
  text: string;
  urls: string[];
  /** The bold label its line starts with ("10 days:"), which says what the words are about. */
  label: string;
}

const LINK = String.raw`\[[^\]]*\]\((https?:[^)\s]+)\)`;
/** One or more links in a row, with the brackets and punctuation that hold them together. */
const CITED = new RegExp(
  String.raw`\(?\s*${LINK}(?:\s*(?:[;,·]|and)?\s*${LINK})*\s*\)?[.;,]?`,
  "g",
);
/** What may start a line without being part of what it says: a list mark, a bold label. */
const LEAD = /^\s*(?:[-*+](?:\s+|$)|\d+\.(?:\s+|$))?(?:\*\*[^*]+\*\*[:.]?\s*)?/;

const urlsIn = (text: string) => [...text.matchAll(new RegExp(LINK, "g"))].map((match) => match[1]);

/** The passages of a section, in order. Headings and bare labels are not passages. */
export function passages(section: string): Passage[] {
  const found: Passage[] = [];
  for (const line of section.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const lead = LEAD.exec(line)?.[0] ?? "";
    const body = line.slice(lead.length);
    const label = /\*\*([^*]+)\*\*/.exec(lead)?.[1].trim() ?? "";
    let from = 0;
    const take = (to: number) => {
      const text = body.slice(from, to).trim();
      // Words, not only punctuation left between two groups of links.
      if (/[\p{L}\p{N}]/u.test(text.replace(new RegExp(LINK, "g"), ""))) {
        found.push({ text, urls: [...new Set(urlsIn(text))], label });
      }
      from = to;
    };
    for (const cited of body.matchAll(CITED)) take(cited.index + cited[0].length);
    take(body.length);
  }
  return found;
}

/** The section with these passages taken out, and any line left with nothing to say. */
export function without(section: string, unbacked: string[]): string {
  let text = section;
  for (const passage of unbacked) text = text.replace(passage, "");
  const lines = text
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trimEnd())
    .filter(
      (line) =>
        !line.trim() ||
        line.trimStart().startsWith("#") ||
        line.slice(LEAD.exec(line)?.[0].length ?? 0).trim(),
    );
  const kept = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return kept.split("\n").some((line) => line.trim() && !line.trimStart().startsWith("#"))
    ? kept
    : `${kept}\n\nThe research found nothing reliable on this.`.trim();
}
