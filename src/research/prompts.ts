import type { Claim, Page, Parked } from "../store/store.ts";

export const system =
  "You are a careful research assistant working overnight for one person. You are honest " +
  "about what you could not find, you prefer primary sources, and you never invent facts, " +
  "numbers or sources.";

export function planPrompt(question: string): string {
  return `The owner's question:
"""${question}"""

Break this into 4 to 8 sub-questions that, answered well, would let you write a useful, specific answer. Each must be answerable with web research and must stand on its own (name the subject; never write "it" or "the above"). Cover what a thoughtful person would want checked: the options, costs, risks, and what could change the answer.

Reply with JSON only:
{"topics": ["sub-question", "..."]}`;
}

/** Claims as a numbered list, each with the page it came from. */
function listed(claims: Claim[], pages: Map<string, Page>): string {
  return claims
    .map((claim, i) => {
      const page = pages.get(claim.pageId);
      return `${i + 1}. ${claim.text}\n   Source: [${page?.title || page?.url}](${page?.url})`;
    })
    .join("\n");
}

export function gapPrompt(
  question: string,
  subquestion: string,
  supported: Claim[],
  searched: string[],
): string {
  return `The owner's overall question:
"""${question}"""

The part being researched:
"""${subquestion}"""

What the pages read so far establish:
${supported.map((claim, i) => `${i + 1}. ${claim.text}`).join("\n") || "(nothing yet)"}

Searches already made for this part:
${searched.map((query) => `- ${query}`).join("\n")}

Is anything important still missing to answer this part well: a figure nobody gave, only one side of a disagreement, a seller's claim with no independent source, an obvious option not covered? If so, give up to 3 new web searches, each a full question that stands on its own and differs in substance from the searches already made. If what is established is enough, or the missing piece is something no web page will hold (a price for exact dates, live availability, what a business will promise), give none.

Reply with JSON only:
{"searches": ["...", "..."]}`;
}

export function writePrompt(
  question: string,
  subquestion: string,
  supported: Claim[],
  pages: Map<string, Page>,
): string {
  return `The owner's overall question:
"""${question}"""

Write the section of the report that covers this part:
"""${subquestion}"""

Everything established for this part, each point checked against the page it came from:
${listed(supported, pages) || "(nothing was established)"}

Write the section in markdown, 100 to 350 words.
- Start with a "### " heading of a few plain words.
- Use only the points above. Do not add facts, figures or sources of your own.
- After each fact, cite its page as a markdown link, exactly as given.
- Where points disagree, say so and give both. Where the part is left unanswered, say what is missing in one sentence.
- If nothing was established, write the heading and one sentence saying the research found nothing reliable on this.
- Plain words, no filler.`;
}

export function decidePrompt(
  question: string,
  sections: string[],
  parked: Parked[],
  parkedLeft: number,
): string {
  const asked = parked.map((p) => `- ${p.question} (assuming: ${p.assumption})`).join("\n");
  return `The owner's question:
"""${question}"""

The research so far, section by section:
${sections.join("\n\n") || "(nothing yet)"}

Judgment calls already set aside for the owner:
${asked || "(none)"}

Name at most ${parkedLeft} decisions that only the owner can make (their budget, taste, appetite for risk, where they live, constraints you cannot know) and that would change the recommendation. Do not ask for facts that can be looked up. For each, give 2 to 4 short options, the one to assume meanwhile, and why it matters. Most questions need none or one.

Reply with JSON only:
{"parked": [{"question": "...", "options": ["...", "..."], "assumption": "one of the options, copied exactly", "why": "..."}]}`;
}

/** The line the report's opening and closing are divided by; the sections go between. */
export const SECTIONS_HERE = "=====";

export function reportPrompt(
  question: string,
  sections: string[],
  parked: Parked[],
  unsupported: Claim[],
): string {
  const decisions = parked
    .map((p) =>
      p.answer === null
        ? `- ${p.question}\n  Not answered yet. Assume: ${p.assumption}`
        : `- ${p.question}\n  The owner decided: ${p.answer}`,
    )
    .join("\n");
  return `The owner's question:
"""${question}"""

The sections of the report, already written and checked:
${sections.join("\n\n") || "(no sections: say plainly that the research found nothing)"}

Decisions:
${decisions || "(none)"}

Claims that pages made but their own text did not bear out:
${unsupported.map((claim) => `- ${claim.text}`).join("\n") || "(none)"}

Write what goes around those sections, in markdown. The sections themselves are inserted for you; do not repeat them.

First, the opening:
- "## The short answer": a direct recommendation or answer in under 120 words, resting only on the sections. Honour every decision the owner made.
- If any decision is not answered yet, "## What I assumed": each assumption and how the answer changes if it is wrong.

Then a line containing only ${SECTIONS_HERE}

Then the closing:
- "## What I could not confirm": the gaps the sections admit, disagreements between sources, and anything that needs a quote or a phone call, with whom to ask. Leave it out if there is nothing.

No title line, no filler, and no facts that are not in the sections.`;
}

export function readPrompt(question: string, subquestion: string, url: string): string {
  return `Fetch this one page and nothing else:
${url}

The owner's overall question:
"""${question}"""

The part of it you are reading for:
"""${subquestion}"""

List the claims on this page that bear on that part: specific facts, figures, prices, dates, rules and stated limits. At most 8, the most useful first. Leave out anything the page does not say, and anything off the subject.

For each claim give:
- "text": the claim in one plain sentence that stands on its own (name the subject; no "it" or "they").
- "quote": the passage from the page that says so, copied word for word, 8 to 60 words, from one place on the page. Do not join separate passages and do not tidy the wording.

If the page cannot be fetched, or says nothing on the subject, give no claims.

Reply with JSON only:
{"claims": [{"text": "...", "quote": "..."}]}`;
}

export function supportPrompt(claim: string, quote: string): string {
  return `A claim, and a passage quoted from a web page.

Claim:
"""${claim}"""

Passage:
"""${quote}"""

Does the passage say what the claim says? The claim may name the subject or the source (a product, a place, an organisation, a study) that the passage leaves unnamed: accept that. Judge the substance.

Answer no if a number, range, date or unit in the claim differs from the passage; if the claim says more than the passage does ("always" for "often", "is" for "may be", a cause, a detail or a comparison the passage does not give); or if the passage is about something else.

Reply with JSON only:
{"supported": true} or {"supported": false}`;
}

export function findPrompt(question: string, subquestion: string): string {
  return `The owner's overall question:
"""${question}"""

Search the web for pages that would help answer this part of it:
"""${subquestion}"""

Give up to 8 pages worth reading in full, the most useful first. Prefer primary sources (the maker, the operator, the regulator, the study itself) and independent reviewers over resellers and listicles. Include pages that might disagree with each other. Give each page's own address, not a search result address. Do not answer the question.

Reply with JSON only:
{"pages": [{"url": "https://...", "title": "..."}]}`;
}
