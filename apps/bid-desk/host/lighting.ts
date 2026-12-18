import type { DecisionCase } from "../desk/cases.ts";
import type { ResponseDraft } from "../desk/response.ts";

// Fictional pages 6–16 of the lighting bid. One clause can change multiple sections.
export const lighting = [
  {
    title: "Controls compatibility",
    sections: ["scope", "terms", "pricing"],
    clause:
      "New lighting controls must work with the existing console. Approved adapters are permitted.",
    question: "Which interface can we support with the existing console?",
    stance: "Verify the console before quoting an adapter",
    opportunity: "A direct connection could avoid extra hardware and setup time.",
    risk: "A mismatch could keep the theater dark at handover.",
    unknown: "We need the installed console model and protocol.",
    reverse: "Include an approved adapter if the existing console uses a different protocol.",
    paths: [
      ["Direct connection verified", "Connect directly to the existing console."],
      ["An adapter is needed", "Include an adapter subject to approval and a supplier quote."],
    ],
  },
  {
    title: "Shutdown window",
    sections: ["schedule", "pricing"],
    clause: "All outages must take place during the ten-day winter recess.",
    question: "Can our crew cover the shutdown without overtime?",
    stance: "Reserve the crew before accepting the window",
    opportunity: "A clear ten-day stretch could let one crew finish without returning to site.",
    risk: "A conflict could require overtime and a premium for a second shift.",
    unknown: "The profile lists one crew and no calendar.",
    reverse: "Ask for a different window if the crew is already booked.",
    paths: [
      ["Regular shift confirmed", "Schedule work during recess at regular rates."],
      ["Crew already booked", "Request alternate dates before confirming labor costs."],
    ],
  },
  {
    title: "Insurance",
    sections: ["qualifications", "terms", "submission"],
    clause: "Provide proof of the specified excess liability coverage with the proposal.",
    question: "Can we document the excess coverage before the deadline?",
    stance: "Check the certificate with the broker today",
    opportunity: "Existing coverage could satisfy the request without a new policy.",
    risk: "An unsupported insurance statement puts eligibility in doubt.",
    unknown: "The business file has no excess liability certificate.",
    reverse: "Seek written guidance from the buyer if proof cannot be supplied on time.",
    paths: [
      ["Coverage documented", "Include the excess liability certificate in the package."],
      ["Proof pending", "Hold the coverage statement until the broker provides proof."],
    ],
  },
  {
    title: "Equipment lead time",
    sections: ["schedule", "pricing"],
    clause: "The winning bidder must deliver the control rack before the shutdown begins.",
    question: "Is delivery before the shutdown confirmed?",
    stance: "Reserve the rack subject to award",
    opportunity: "An early stock hold can avoid an expedited shipment.",
    risk: "Late delivery could consume the entire installation window.",
    unknown: "We have no stock allocation from the distributor.",
    reverse: "Quote expedited freight if standard shipping misses the window.",
    paths: [
      ["Stock reserved", "Schedule standard delivery before the shutdown."],
      ["Freight upgrade needed", "Check express freight costs before confirming delivery."],
    ],
  },
  {
    title: "Lift access",
    sections: ["scope", "pricing"],
    clause: "The installer provides all access equipment unless agreed in writing.",
    question: "Has the prime agreed in writing to provide a lift?",
    stance: "Carry a lift allowance until the prime confirms access",
    opportunity: "Sharing an approved lift could avoid mobilizing a second unit.",
    risk: "Assuming free access could leave an entire rental out of the price.",
    unknown: "The packet has no written exception.",
    reverse: "Remove the rental when the prime commits to providing access in writing.",
    paths: [
      ["We supply the lift", "Include lift rental and delivery."],
      ["Prime confirmed in writing", "Exclude lift rental under the written access agreement."],
    ],
  },
  {
    title: "Control training",
    sections: ["scope", "schedule"],
    clause: "Train school staff in two operator sessions. Remote delivery requires approval.",
    question: "Will we train on site or has remote delivery been approved?",
    stance: "Plan two on-site sessions",
    opportunity: "On-site training lets operators practice in the actual room.",
    risk: "Remote training without approval may have to be repeated.",
    unknown: "No training format exception is recorded.",
    reverse:
      "Use remote delivery if the school approves it and the staff have access to the console.",
    paths: [
      ["Train on site", "Deliver two operator sessions on site."],
      ["Remote delivery approved", "Deliver two approved remote operator sessions."],
    ],
  },
  {
    title: "After-hours testing",
    sections: ["schedule", "pricing"],
    clause: "Arrange a witnessed lighting test outside rehearsal hours.",
    question: "Can the witness attend during a daytime break?",
    stance: "Request a daytime test before pricing a return visit",
    opportunity: "A daytime test could fit the installation shift.",
    risk: "A separate evening call could add labor and travel.",
    unknown: "We have no confirmed witness availability.",
    reverse: "Include an evening visit if all day slots conflict with rehearsals.",
    paths: [
      ["Daytime slot confirmed", "Test during the agreed daytime break."],
      ["Evening visit needed", "Include an evening test visit and check premium rates."],
    ],
  },
  {
    title: "Service response",
    sections: ["terms", "pricing"],
    clause:
      "Provide next-business-day service for the first year. Identify a service partner if needed.",
    question: "Can we handle service calls with our own crew?",
    stance: "Verify availability during other installations",
    opportunity: "In-house support keeps the handover simple and retains the service relationship.",
    risk: "A traveling crew may be unable to handle an urgent return visit.",
    unknown: "The profile gives no backup service agreement.",
    reverse: "Quote a service partner if our crew cannot reliably return.",
    paths: [
      ["In-house cover confirmed", "Provide next-business-day service with our own crew."],
      [
        "Use a service partner",
        "Obtain a local service quote before committing to response times.",
      ],
    ],
  },
  {
    title: "School references",
    sections: ["qualifications", "submission"],
    clause: "List two comparable school projects with contacts authorized to discuss the work.",
    question: "Do we have permission to name two comparable school clients?",
    stance: "Obtain permission before listing contacts",
    opportunity: "The profile lists eight completed school projects to choose from.",
    risk: "Sharing a contact without consent could damage a client relationship.",
    unknown: "We have no permission record in the profile.",
    reverse: "Select other comparable projects if the first two clients decline.",
    paths: [
      ["Two clients approved", "Add the two approved school references."],
      ["Permission pending", "Request permission before including client contacts."],
    ],
  },
  {
    title: "Spare units",
    sections: ["scope", "pricing"],
    clause: "Offer four spare control modules as a separately priced option.",
    question: "Which source will supply the four optional modules?",
    stance: "Quote the four spares separately",
    opportunity: "An optional line keeps the base price competitive.",
    risk: "Using stock reserved for another site could force a rush order.",
    unknown: "We need an inventory check or a current supplier quote.",
    reverse: "Use a distributor quote if the warehouse cannot release four units.",
    paths: [
      ["Warehouse stock reserved", "Price four reserved modules as an option."],
      ["Buy from distributor", "Request a distributor quote for four optional modules."],
    ],
  },
  {
    title: "Test records",
    sections: ["submission", "scope"],
    clause:
      "Provide a signed test record at handover. The district accepts its form or an approved equivalent.",
    question: "Which test record will we use?",
    stance: "Use the district form",
    opportunity: "The standard form removes an approval step.",
    risk: "An unapproved template could delay acceptance and payment.",
    unknown: "The packet has no approval for our internal template.",
    reverse: "Reuse our template if the district confirms equivalence in writing.",
    paths: [
      ["Use district form", "Provide the district test record at handover."],
      ["Our form approved", "Provide the approved equivalent test record at handover."],
    ],
  },
];

export function lightingDecisions(d: ResponseDraft, words: Record<string, string>): DecisionCase[] {
  return lighting.map(
    (
      { clause, title, question, sections, paths, stance, opportunity, risk, unknown, reverse },
      i,
    ) => {
      const n = d.basis.evidence.findIndex((e) => e.text.includes(clause));
      const chosen = d.basis.answers[question];
      const change = paths.find(([answer]) => answer === chosen)?.[1];
      if (chosen)
        for (const id of sections)
          words[id] += `\n${change || "Review the exception before committing."}`;
      return {
        title,
        question,
        sections,
        why: clause,
        level: i < 2 ? "blocking" : "important",
        internal: true,
        claimIds: d.basis.evidence[n].claimIds,
        options: paths.map(([answer, effect]) => ({ answer, effect })),
        opinion: {
          stance,
          opportunity,
          risk,
          unknown,
          reverse,
          alternatives: paths.map(([, effect]) => effect),
          sources: [n + 1],
        },
      };
    },
  );
}
