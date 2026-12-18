/**
 * What a bid brief has to settle. Each topic is one question a reader takes to one page.
 * This is data, so a topic can be added, tested and measured without touching a prompt.
 */
export interface Topic {
  id: string;
  /** What the topic covers, for the clerk that sorts pages. */
  covers: string;
  /** The question a reader takes to a page. `{trades}` is the company's trades. */
  question: string;
  /**
   * The sorting round the topic joined in; 1 when left out. Pages are sorted once per
   * round, so a topic added later is looked for on its own and nothing already read is
   * read again. When READING next goes up, every topic can go back to round 1.
   */
  round?: number;
}

export const checklist: Topic[] = [
  {
    id: "identity",
    covers:
      "a cover, notice, invitation or table of sites that states which solicitation this is (the buyer or district, the bid or proposal number, its title) or lists the sites, destinations or service areas it covers. Not a page that merely carries the project name in a header, footer or title block",
    question:
      "Which solicitation is this: the buyer or district, the bid or proposal number, the title, and each school site, facility, delivery location or service area it covers? Give one claim for each site named.",
  },
  {
    id: "scope",
    covers: "goods, services or work in the company's trades: {trades}",
    question:
      "What goods, work or services does this page call for that match {trades}? Give each deliverable, location, quantity and unit, lot, base or alternate and who supplies, installs or supports it. Include service levels and acceptance criteria.",
  },
  {
    id: "responsibility",
    covers:
      "who is responsible for work the company's trades depend on or border: delivery, approvals, integration, support, power, conduit, structure, backing, data, patching, programming",
    question:
      "Who does this page make responsible for work that these trades depend on or border, such as delivery, acceptance, support, power, conduit, structure, backing, data, patching or programming: {trades}? Say which party, for what, and at which site.",
  },
  {
    id: "dates",
    covers:
      "dated events: job walks, prequalification, questions, substitution requests, quotes, submission, bid opening, award, milestones, delivery, start and end of service. Include and the date an addendum, notice or answer to questions was itself issued",
    question:
      'What dated events does this page set: job walks, prequalification, questions, substitution requests, quotes, submission, bid opening, award, delivery, milestones and service periods? Read every schedule row, including interviews, service starts and contract starts stated only as a month and year. Keep conflicting dates visible. Give one claim for each event with its date, its local time when stated, where it happens, and whether it is mandatory. If this page shows the date this document itself was issued (an addendum, a notice, answers to questions), give that too, as the event "document issued".',
  },
  {
    id: "requirements",
    covers:
      "payment and contract terms, delivery, warranty, liability, response format, scoring, and what a bidder must hold or hand in: licence classes, bonds, insurance, forms, signatures, addendum acknowledgments, prequalification",
    question:
      "What obligations, commercial terms, required response sections, scoring criteria or delivery conditions apply? What does this page require a bidder to hold or hand in: licence classes, bonds, insurance, forms, signatures, addendum acknowledgments, prequalification? Say whether it applies to the prime bidder, to subcontractors, or to both.",
  },
  {
    id: "precedence",
    covers:
      "which document governs when documents disagree, and what this document changes in earlier ones",
    question:
      "What does this page say about which document governs when the documents disagree, or about what this document changes, replaces or adds in earlier documents?",
  },
  {
    id: "completeness",
    round: 2,
    covers:
      "whether this document is whole and which other documents the bid rests on: a statement that this is an excerpt, a summary or part of a larger document; other bid documents it names (a project manual, specifications, plans, drawings, forms, other addenda) and where a bidder gets them",
    question:
      "Does this page say this document is an excerpt, a summary or part of a larger document? Which other bid documents does it name (a project manual, specifications, plans, drawings, forms, other addenda by number), and where does it say a bidder gets them? Give one claim for each.",
  },
];

/** The sorting rounds, in order. */
export const rounds = [...new Set(checklist.map((topic) => topic.round ?? 1))].sort();
export const inRound = (round: number) => checklist.filter((topic) => (topic.round ?? 1) === round);

export const topicOf = (id: string) => checklist.find((topic) => topic.id === id);
