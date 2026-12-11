import type { Note, Parked } from "../store/store.ts";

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

export function investigatePrompt(question: string, topic: string): string {
  return `The owner's overall question:
"""${question}"""

Research this one part of it, using web search:
"""${topic}"""

Write a research note of 200 to 500 words. Give specific facts, figures, dates and names. Cite each claim inline as a markdown link to the page it came from. Where sources disagree or you could not confirm something, say so plainly. Do not answer the overall question; stay on this part.

End with one final line that starts with "SUMMARY:" and gives the two most important findings in under 50 words.`;
}

export function reflectPrompt(
  question: string,
  notes: Note[],
  parked: Parked[],
  parkedLeft: number,
): string {
  const found = notes.map((note, i) => `${i + 1}. ${note.topic}\n   ${note.summary}`).join("\n");
  const asked = parked.map((p) => `- ${p.question} (assuming: ${p.assumption})`).join("\n");
  return `The owner's question:
"""${question}"""

What you have researched so far:
${found || "(nothing yet)"}

Judgment calls already set aside for the owner:
${asked || "(none)"}

Decide what to do next.

1. Follow-ups: up to 6 further sub-questions that would materially improve the answer: gaps, claims that need a second source, contradictions between notes, important options not yet examined. Each must stand on its own and must not repeat what is already researched. If the research is enough for a solid answer, give none.

2. Judgment calls: at most ${parkedLeft} decisions that only the owner can make (their budget, taste, appetite for risk, constraints you cannot know) and that would change your recommendation. Do not ask for facts you can look up. For each, give 2 to 4 short options, the one you will assume meanwhile, and why it matters. Most questions need none or one.

Reply with JSON only:
{"follow_ups": ["..."], "parked": [{"question": "...", "options": ["...", "..."], "assumption": "one of the options, copied exactly", "why": "..."}]}`;
}

export function verifyPrompt(question: string, claim: string): string {
  return `The owner's overall question:
"""${question}"""

Double-check this one point, using web search:
"""${claim}"""

Look for sources independent of whoever first made the claim. Write a research note of 150 to 400 words with specific facts, figures and dates, citing each inline as a markdown link to the page it came from.

Some things are not published anywhere: a price for exact dates, live availability, what a business will guarantee. If this is one of them, stop looking, say so, and say exactly whom the owner should ask and what to ask them.

End with two final lines:
VERDICT: one word, "confirmed" (independent sources agree), "contradicted" (they disagree; give the corrected fact in the note), or "unconfirmed" (it cannot be settled from what is published online).
SUMMARY: the outcome in under 50 words.`;
}

export function checkPrompt(question: string, notes: Note[]): string {
  const line = (note: Note, i: number) => `${i + 1}. ${note.topic}\n   ${note.summary}`;
  const found = notes
    .filter((note) => note.verdict === null)
    .map(line)
    .join("\n");
  const checked = notes
    .filter((note) => note.verdict !== null)
    .map((note, i) => `${i + 1}. ${note.topic} (${note.verdict})\n   ${note.summary}`)
    .join("\n");
  return `The owner's question:
"""${question}"""

What you have researched so far:
${found || "(nothing yet)"}

Already double-checked, with how each turned out:
${checked || "(nothing yet)"}

There is time left before the report is due. Use it to make the answer more trustworthy, not longer.

Pick up to 6 claims the answer will rest on that most deserve a second look: a figure or fact from a single source, a claim from a seller or other interested party, a point where two notes disagree, or something likely to be out of date. Skip anything already confirmed by independent sources, and anything that would not change the answer.

Each point is double-checked once. Never ask again about anything in the already double-checked list: not reworded, not narrowed, not from a different kind of source. An "unconfirmed" point stays unconfirmed; the report will tell the owner whom to ask. Do not pick claims that can only be settled by a booking, a quote or a phone call.

Write each as a question that stands on its own and can be settled by finding an independent source (name the subject and the claim; never write "it" or "the above"). If nothing new deserves a second look, give none.

Reply with JSON only:
{"questions": ["...", "..."]}`;
}

export function reportPrompt(question: string, notes: Note[], parked: Parked[]): string {
  const material = notes
    .map((note) => {
      const outcome = note.verdict ? `\n(Double-check: ${note.verdict})` : "";
      return `### ${note.topic}${outcome}\n${note.body}`;
    })
    .join("\n\n");
  const decisions = parked
    .map((p) =>
      p.answer === null
        ? `- ${p.question}\n  Not answered yet. Assume: ${p.assumption}`
        : `- ${p.question}\n  The owner decided: ${p.answer}`,
    )
    .join("\n");
  return `The owner's question:
"""${question}"""

Your research notes:
${material || "(no notes: say plainly that the research found nothing)"}

Decisions:
${decisions || "(none)"}

Write the report the owner will read in the morning, in markdown.

- Start with "## The short answer": a direct recommendation or answer in under 100 words.
- Then the sections that fit this question, with the reasoning, the numbers, and the trade-offs.
- Honour every decision the owner made. For each decision not answered yet, state the assumption you used in a section called "## What I assumed" and say how the answer would change if the assumption is wrong. Leave that section out if there are no such decisions.
- Where a double-check contradicted an earlier note, use the corrected fact.
- End with "## What I could not confirm" for gaps, disagreements between sources, and every double-check marked unconfirmed. For each, say whom the owner should ask and what to ask. Leave it out if there are none.
- Keep the markdown links from the notes as citations. Cite only pages that appear in the notes. Do not add facts that are not in the notes.
- Plain words, no filler, no title line.`;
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
