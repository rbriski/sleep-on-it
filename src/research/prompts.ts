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

export function checkPrompt(question: string, notes: Note[]): string {
  const found = notes.map((note, i) => `${i + 1}. ${note.topic}\n   ${note.summary}`).join("\n");
  return `The owner's question:
"""${question}"""

What you have researched so far:
${found || "(nothing yet)"}

There is time left before the report is due. Use it to make the answer more trustworthy, not longer.

Pick up to 6 claims the answer will rest on that most deserve a second look: a figure or fact from a single source, a claim from a seller or other interested party, a point where two notes disagree, or something likely to be out of date. Skip anything already confirmed by independent sources, and anything that would not change the answer.

Write each as a question that stands on its own and can be settled by finding an independent source (name the subject and the claim; never write "it" or "the above"). If nothing deserves a second look, give none.

Reply with JSON only:
{"questions": ["...", "..."]}`;
}

export function reportPrompt(question: string, notes: Note[], parked: Parked[]): string {
  const material = notes.map((note) => `### ${note.topic}\n${note.body}`).join("\n\n");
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
- End with "## What I could not confirm" for gaps and disagreements between sources. Leave it out if there are none.
- Keep the markdown links from the notes as citations. Cite only pages that appear in the notes. Do not add facts that are not in the notes.
- Plain words, no filler, no title line.`;
}
