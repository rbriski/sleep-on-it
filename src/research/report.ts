import type { Page } from "../store/store.ts";

/** What the model gives for the top of the report. Code checks it and lays it out. */
export interface Findings {
  answer: string;
  /** `topic` is a short heading shared by findings that belong together. */
  findings: { topic?: string; text: string; urls: string[] }[];
  assumed: { assumption: string; otherwise: string }[];
  unconfirmed: string[];
  /** What the owner asked to be handed, produced from the findings, as markdown. */
  delivered?: string;
}

/** The heading over what the owner asked to be handed. */
const ASKED_HEADING = "## What you asked for";

/** The heading the research behind the findings is attached under. */
export const SUPPORT_HEADING = "## Supporting material";

const site = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** How well a finding is backed, counted from the pages it names. */
function backing(sites: number): string {
  if (sites === 0) return "no page kept for this";
  return sites === 1 ? "one source" : `${sites} independent sites`;
}

/**
 * The report: the short answer, what the owner asked to be handed, a page of findings by topic, each with the pages that back it and a count of
 * the separate sites they are on, then the research itself as supporting material. A page
 * the run did not read is not accepted as backing, whatever the model says.
 */
export function layOut(
  given: Findings,
  sections: string[],
  read: Page[],
  disagreements: string[] = [],
): { markdown: string; findings: number; wellBacked: number } {
  // Compared loosely: a model may change the case of an address or drop its last slash.
  const loosely = (url: string) => url.toLowerCase().replace(/\/+$/, "");
  const pages = new Map(read.map((page) => [loosely(page.url), page]));
  let wellBacked = 0;
  // Findings with no topic come first; the rest sit under their topic, topics in the
  // order they first appear.
  const topics = new Map<string, string[]>([["", []]]);
  for (const finding of given.findings) {
    const backedBy = [...new Set(finding.urls.map(loosely))].flatMap((url) => pages.get(url) ?? []);
    const sites = new Set(backedBy.map((page) => site(page.url))).size;
    if (sites > 1) wellBacked += 1;
    const links = backedBy.map((page) => `[${page.title || site(page.url)}](${page.url})`);
    const topic = finding.topic?.trim() ?? "";
    const line = `- ${finding.text.trim()} ${[...links, `*${backing(sites)}*`].join(" · ")}`;
    topics.set(topic, [...(topics.get(topic) ?? []), line]);
  }
  const findings = [...topics]
    .filter(([, lines]) => lines.length > 0)
    .map(([topic, lines]) => (topic ? `### ${topic}\n` : "") + lines.join("\n"));
  const assumed = given.assumed.map(
    (item) => `- **${item.assumption.trim()}** ${item.otherwise.trim()}`,
  );
  const parts = [
    `## The short answer\n${given.answer.trim()}`,
    given.delivered?.trim() ? `${ASKED_HEADING}\n${given.delivered.trim()}` : "",
    findings.length ? `## Findings\n${findings.join("\n\n")}` : "",
    assumed.length ? `## What I assumed\n${assumed.join("\n")}` : "",
    given.unconfirmed.length
      ? `## What I could not confirm\n${given.unconfirmed.map((item) => `- ${item.trim()}`).join("\n")}`
      : "",
    sections.length
      ? `---\n\n${SUPPORT_HEADING}\nThe research behind the findings, part by part. Every fact here was checked against the page it links to.`
      : "",
    ...sections,
    disagreements.length
      ? `### Where sources disagree\n${disagreements.map((line) => `- ${line}`).join("\n")}`
      : "",
  ];
  return {
    markdown: parts.filter(Boolean).join("\n\n"),
    findings: given.findings.length,
    wellBacked,
  };
}

/** The findings alone: the report without its supporting material. */
export const findingsOf = (report: string) => report.split(`---\n\n${SUPPORT_HEADING}`)[0].trim();
