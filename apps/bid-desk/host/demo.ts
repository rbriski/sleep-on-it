import type { Brief } from "../desk/brief.ts";
import { type DecisionCase, forSection, pendingCases } from "../desk/cases.ts";
import type { Lead, Search } from "../desk/discovery.ts";
import type { Ledger } from "../desk/ledger.ts";
import { Policy, type Situation } from "../desk/policy.ts";
import { type Job, pacific } from "../desk/portfolio.ts";
import { exampleBusiness } from "../desk/profile.ts";
import { beginDraft, contextFor, responseFor, revise } from "../desk/response.ts";
import { lighting, lightingDecisions } from "./lighting.ts";
import { answersFor, read } from "./view.ts";

/** Fictional packets use an isolated, in-memory ledger. No network or account. */
export function seed(db: Ledger, now: number) {
  const policy = new Policy(db, () => now);
  const leads: Lead[] = [];
  for (const [n, title] of [
    "Auditorium modernization",
    "Library media systems",
    "Theater lighting retrofit",
  ].entries()) {
    const id = `sample-${n}`,
      run = `${id}-first`;
    const district = ["Cedar Valley Schools", "North Ridge Unified", "Bayview Public Schools"][n];
    const site = ["Cedar High", "Ridge Middle", "Bayview Arts Academy"][n];
    const trade = ["Stage rigging and pipe grid", "AV equipment", "Lighting controls"][n];
    const domain = ["cedarvalley", "northridge", "bayview"][n];
    const listing: Lead = {
      origin: `https://${domain}.example/purchasing/bids`,
      url: `https://${domain}.example/bids/${id}.pdf`,
      title,
      match: "Likely",
      assessed: true,
      why: [
        "The district needs stage rigging for a school auditorium. Northline has completed eight school projects.",
        "The school needs audiovisual equipment, one of Northline’s specialties.",
        "The theater needs lighting controls. Northline can supply them, but the district has extra testing requirements.",
      ][n],
    };
    leads.push(listing);
    const day = (days: number) => pacific(now + days * 86400000).slice(0, 10);
    const equipment = ["stage rigging motors", "AV equipment", "lighting controls"][n];
    const question = `Should we include the electrical connections for the ${equipment} in our price, or will the electrical subcontractor cover them?`;
    const change = `The district originally agreed to provide electrical power for the ${equipment}. Addendum 1 now makes the prime contractor responsible.`;
    const quotes = [
      `${district} requests proposals for ${title} at ${site}.`,
      `Base bid includes ${trade} at ${site}.`,
      `Attendance at the site walk on ${day(n - 3)} at 09:00 PT is mandatory for prime bidders.`,
      `Submit the bid by ${day(12 + n)} at 14:00 PT. Acknowledge Addendum 1.`,
      `Addendum 1. Delete “Owner shall supply power to the ${equipment}.” Replace with “The Contractor shall furnish and install all electrical connections to the ${equipment}.”`,
    ];
    if (n === 2) quotes.push(...lighting.map((x) => x.clause));
    db.addSolicitation(id, now);
    const { file } = db.addFile({
      key: "spec",
      solicitationId: id,
      title: `${site} bid documents including Addendum 1`,
      url: "",
      supplied: false,
      sha256: id,
      status: "read",
      problem: "",
      fetchedMs: now,
      pages: quotes.map((text, i) => ({ text, number: i + 1, readable: true })),
    });
    db.setCurrent(id, [file.id]);
    const ids = db.pages(file.id).map((p) => {
      const topic =
        ["identity", "scope", "dates", "dates", "responsibility"][p.number - 1] ?? "requirements";
      db.setTopics(p.id, [topic]);
      const [c] = db.addClaims(p, id, topic, [
        { text: p.text, quote: p.text, site, event: "", when: "" },
      ]);
      db.setClaimStatus(c.id, "supported");
      return [c.id];
    });
    const situation: Situation = {
      company: "demo",
      type: "responsibility moved",
      role: "subcontractor",
      trade: "audiovisual systems",
      facts: { work: "power", from: "owner", to: "contractor", "trade named": "no" },
      missing: [],
      open: ["Which subcontractor carries power?"],
    };
    db.put("sampleSituation", id, situation);
    if (n < 2)
      policy.decide({
        by: { id: "Morgan", role: "estimator" },
        jobId: id,
        situation,
        action: { kind: "assign", to: "Electrical lead" },
        reason: "Confirm power scope",
        evidence: ids[4],
      });
    const brief: Brief = {
      made: "sample",
      coverage: "all identified files checked",
      supplied: [],
      gaps: [],
      missing: [],
      solicitation: { district, number: `DEMO-0${n + 1}`, title, claimIds: ids[0] },
      sites: [{ name: site, claimIds: ids[0] }],
      scope: [{ site, work: trade, basis: "Base bid", by: "Contractor", claimIds: ids[1] }],
      events: [
        {
          name: "Site walk for prime bidders",
          when: `${day(n - 3)} 09:00`,
          zone: "PT",
          mandatory: true,
          claimIds: ids[2],
        },
        {
          name: "Bid due",
          when: `${day(12 + n)} 14:00`,
          zone: "PT",
          mandatory: true,
          claimIds: ids[3],
        },
      ],
      requirements: [
        ...(n === 2
          ? lighting.map((x, i) => ({
              text: x.clause,
              binds: "Supplier",
              when: "With the bid",
              claimIds: ids[5 + i],
            }))
          : []),
        { text: "Acknowledge Addendum 1", binds: "Prime", when: "With the bid", claimIds: ids[3] },
      ],
      changes: [{ text: change, claimIds: ids[4] }],
      open: [
        {
          question,
          why: "The prime contractor must provide the connections. The bid doesn’t say which subcontractor should price them. If both trades leave them out, the cost goes uncovered.",
          claimIds: ids[4],
        },
      ],
      recommendation: {
        action: "Hold the estimate until wiring is assigned",
        reason: `Addendum 1 makes the prime contractor responsible for electrical connections to the ${equipment}. It leaves the trade open. Pricing now could omit the wiring or count it twice.`,
        claimIds: ids[4],
      },
      tree: {
        question: 1,
        paths: [
          {
            answer: "The electrical subcontractor covers it",
            action: "review for estimate",
            reason: `Prepare the ${trade.toLowerCase()} estimate. Note that the electrical subcontractor covers the connections so the cost is counted once.`,
          },
          {
            answer: "Our team covers it",
            action: "resolve a question",
            reason:
              n === 0
                ? "Verify the $8,000 in quote Q-17 before committing to the $84,000 subtotal."
                : `Get a wiring quote for the ${equipment} before setting your price. Include the connections in the estimate.`,
          },
        ],
      },
      routing: [],
    };
    db.saveBrief(run, id, JSON.stringify(brief), now);
    db.put<Job>("job", id, {
      id,
      title,
      owner: "Morgan",
      listing,
      frequency: "once",
      last: now,
      success: now,
      documents: [],
      run,
      changed: n === 0,
    });
    demoDraft(db, id, now);
  }
  leads.push({
    origin: leads[0].origin,
    url: "https://cedarvalley.example/bids/summer-work",
    title: "Summer facilities upgrades",
    match: "Review",
    assessed: true,
    why: "The posting lists several buildings but gives no equipment details. Check the scope before requesting documents.",
  });
  db.put<Search>("search", "latest", {
    id: "sample",
    at: now,
    running: false,
    web: false,
    auto: true,
    leads,
    errors: [],
    sources: [...new Set(leads.map((l) => l.origin))].map((url) => ({
      url,
      status: "read",
      added: leads.filter((l) => l.origin === url).length,
    })),
  });
}

/** The sample follows both paths using fictional prices. No remote model runs in the demo. */
export function demoDraft(db: Ledger, id: string, now: number) {
  const job = db.get<Job>("job", id);
  if (!job?.run) return;
  const b = read(db, job.run);
  if (!b) return;
  const answers = answersFor(db, id, b);
  const ctx = contextFor(db, id, b, exampleBusiness, answers);
  const prior = responseFor(db, id);
  let draft = beginDraft(job.title, job.run, ctx, prior);
  const answer = answers[b.open[0].question];
  const out = answer === b.tree?.paths[0].answer;
  const inside = answer === b.tree?.paths[1].answer;
  const known = !!answer && (inside || out);
  const first = id === "sample-0";
  const crew = crewDecision(b),
    walk = walkDecision(b);
  const capacity = first ? answers[crew.question] : undefined;
  const visit = first ? answers[walk.question] : undefined;
  const available = capacity === crew.options[0].answer;
  const conflict = capacity === crew.options[1].answer;
  const attended = visit === walk.options[0].answer;
  const missed = visit === walk.options[1].answer;
  if (first) draft.cases = [draft.cases[0], crew, walk];
  draft.cases[0] = {
    ...draft.cases[0],
    title: "Electrical scope",
    sections: ["scope", "pricing", "terms"],
  };
  const allocation = out
    ? "The electrical subcontractor covers final connections. Our price excludes that work."
    : inside
      ? "Our scope includes the final electrical connections."
      : "Electrical connections pending confirmation.";
  const notice = first
    ? "Quote Q-17 adds $8,000 if we carry the connections."
    : "A missing quote could erase the margin.";
  const price = first
    ? [
        `Rigging  $64,000`,
        `Controls  $12,000`,
        `Electrical  ${out ? "Excluded" : inside ? "$8,000" : "Pending"}`,
        `Subtotal  ${out ? "$76,000" : inside ? "$84,000" : "Pending"}`,
        `Crew costs  ${available ? "Regular time" : conflict ? "Requote" : "Pending"}`,
      ].join("\n")
    : `Request a supplier quote.\n${allocation}`;
  const words: Record<string, string> = {
    qualifications:
      "Northline Stage Works has completed 14 AV installations, including eight school projects. Our lead technician holds a CTS credential.",
    scope: `We will provide ${b.scope[0].work.toLowerCase()} at ${b.sites[0].name}. ${allocation}`,
    schedule: b.events.map((e) => `${e.when}  ${e.name}`).join("\n"),
    pricing: price,
    terms: `We acknowledge Addendum 1. ${out ? "We will coordinate the connection points with the electrical subcontractor." : inside ? "We will include connection testing in our installation plan." : "Confirm the electrical split in writing before fixing the price."}`,
    submission: `Acknowledge Addendum 1\n${attended ? "Prime’s attendance confirmed" : missed ? "Find an eligible prime" : "Confirm the prime’s site walk"}\nReview pricing and sign the submission`,
  };
  if (first) {
    words.schedule += available
      ? "\nCrew available during the proposed window"
      : conflict
        ? "\nAlternate dates required"
        : "\nCrew dates pending";
    words.qualifications += attended
      ? " The prime confirmed site walk attendance."
      : missed
        ? " An eligible prime must be identified."
        : " Site walk eligibility is pending.";
    if (crew.opinion)
      crew.opinion.sources = ctx.evidence.flatMap((e, i) =>
        e.text.startsWith("Scope") ? [i + 1] : [],
      );
    if (walk.opinion)
      walk.opinion.sources = ctx.evidence.flatMap((e, i) =>
        e.text.includes("Site walk for prime") ? [i + 1] : [],
      );
  }
  if (id === "sample-2") draft.cases = [draft.cases[0], ...lightingDecisions(draft, words)];
  for (const p of draft.sections) {
    if (
      prior &&
      JSON.stringify(prior.basis.answers) !== JSON.stringify(answers) &&
      !draft.cases.some(
        (c) => c.sections.includes(p.id) && prior.basis.answers[c.question] !== answers[c.question],
      )
    ) {
      const saved = prior.sections.find((s) => s.id === p.id);
      if (saved) {
        Object.assign(p, saved);
        continue;
      }
    }
    const types: Record<string, string[]> = {
      qualifications: ["Project"],
      scope: ["Scope", "Change"],
      pricing: ["Scope", "Change"],
      terms: ["Requirement", "Change"],
      schedule: ["Deadline"],
      submission: ["Requirement", "Deadline"],
    };
    const sources = ctx.evidence.flatMap((e, i) => {
      const kind = e.text.split(" · ")[0];
      const linked = draft.cases.filter((c) => c.internal && c.opinion?.sources.includes(i + 1));
      // A scope or deadline can also support a staffing decision. Only the extra lighting
      // requirements are exclusive to the sections named by their own decision.
      const section = types[p.id].includes(kind) && !(kind === "Requirement" && linked.length);
      return section || linked.some((c) => c.sections.includes(p.id)) ? [i + 1] : [];
    });
    const unresolved = forSection(draft, answers, p.id);
    const pending =
      unresolved.length ||
      draft.cases.some(
        (c) =>
          c.sections.includes(p.id) &&
          answers[c.question] &&
          !c.options.some((o) => o.answer === answers[c.question]),
      ) ||
      (!known && ["scope", "terms", "pricing"].includes(p.id)) ||
      (first &&
        ((!available && crew.sections.includes(p.id)) ||
          (!attended && walk.sections.includes(p.id))));
    const status = pending
      ? "blocked"
      : p.id === "submission" || (p.id === "pricing" && (!first || inside))
        ? "review"
        : "checked";
    const references = [
      ...new Set(
        sources.flatMap((n) =>
          ctx.evidence[n - 1].claimIds.map(
            (c) => `${b.sites[0].name} · page ${db.page(db.claim(c)?.pageId ?? "")?.number}`,
          ),
        ),
      ),
    ];
    if (["qualifications", "pricing"].includes(p.id)) references.push("Example business profile");
    for (const c of draft.cases)
      if (c.sections.includes(p.id) && answers[c.question])
        references.push(`Your answer · ${answers[c.question]}`);
    const findings: Record<string, string> = {
      qualifications:
        "Eight of Northline’s 14 AV installations were school projects. The lead technician holds a CTS credential.",
      scope: `The base bid includes ${b.scope[0].work.toLowerCase()}. Addendum 1 puts connections on the prime. ${allocation}`,
      schedule: `The prime’s site walk is mandatory. Bids are due ${b.events[1].when} PT.`,
      pricing: first
        ? `Rigging and controls total $76,000. ${inside ? "Quote Q-17 adds $8,000 for a subtotal of $84,000." : out ? "Wiring is excluded. Confirm it in writing." : notice}`
        : `Supplier pricing is missing. ${allocation}`,
      terms: b.changes[0].text,
      submission: "The prime must acknowledge Addendum 1 and attend the site walk.",
    };
    const labels: Record<string, string> = {
      qualifications: attended
        ? "Attendance confirmed"
        : missed
          ? "Find another prime"
          : "Prime’s site walk",
      scope: out ? "Connections excluded" : inside ? "Connections included" : "Final connections",
      schedule: conflict
        ? "Crew dates conflict"
        : available
          ? "Crew available"
          : "Installation dates",
      pricing: conflict
        ? "Requote labor"
        : first
          ? out
            ? "$76,000 subtotal"
            : inside
              ? "$84,000 subtotal"
              : "$8,000 at stake"
          : "Quote needed",
      terms: "Addendum 1 · page 5",
      submission: "Signature and forms",
    };
    p.findings = {
      label: labels[p.id],
      text: findings[p.id],
      missing: "",
      sources,
    };
    draft = revise(
      draft,
      {
        ...p,
        text: words[p.id],
        status,
        sources,
        references,
        reason: pending
          ? unresolved.length
            ? `Waiting on ${unresolved.length} ${unresolved.length === 1 ? "decision" : "decisions"}.`
            : "Review the exception before committing."
          : status === "review"
            ? "Confirm before submitting."
            : "Checked against the sample information.",
      },
      now,
    );
  }
  draft.opinion = {
    stance: out
      ? "Prepare an estimate with a written exclusion"
      : inside
        ? "Verify the wiring quote before setting the price"
        : answer
          ? "Resolve the exception before committing"
          : b.recommendation.action,
    opportunity: out
      ? "Keep the offer competitive without charging twice."
      : inside
        ? "A complete installation price gives the prime one point of contact."
        : "Keep preparing the rest of the response while you confirm the split.",
    risk: out
      ? "Get the exclusion accepted in writing so the cost cannot fall back to us."
      : notice,
    unknown: known
      ? first && available
        ? "The prime still has to accept our scope."
        : "Confirm crew availability for the installation window."
      : "The addendum names the prime, but doesn’t name the trade.",
    reverse: out
      ? "Include the cost if the prime rejects the exclusion."
      : "If the electrical subcontractor confirms coverage, exclude wiring in writing.",
    alternatives: first
      ? ["Exclude with confirmation — $76,000", "Include quote Q-17 — $84,000"]
      : ["Get the quote before pricing", "Exclude only with written confirmation"],
    sources: ctx.evidence.flatMap((e, i) => (e.text.startsWith("Change") ? [i + 1] : [])),
  };
  draft.cases[0].opinion = draft.opinion;
  if (missed && walk.opinion)
    draft.opinion = {
      ...walk.opinion,
      recommend: "Watch",
      stance: "Find an eligible prime before sending a quote",
      reason:
        "The current prime missed the mandatory site walk. The district has not confirmed a make-up date.",
      opportunity:
        "A different prime that attended the walk could use the same scope and pricing work.",
      unknown: "We need an attendance record or a written exception from the district.",
      reverse:
        "Reconsider this prime if the district accepts a make-up visit or grants a written exception.",
    };
  else if (conflict && crew.opinion)
    draft.opinion = {
      ...crew.opinion,
      recommend: "Watch",
      stance: "Reschedule the crew before committing to a price",
      reason: "The only installation crew is already booked. The subtotal assumes regular rates.",
      opportunity: "An alternate window could preserve the planned labor allowance.",
      unknown: "Neither a different installation window nor overtime costs have been confirmed.",
      reverse:
        "Proceed once the district accepts new dates or the estimate covers additional labor.",
    };
  draft.audit = [
    ...pendingCases(draft, answers).map((c) => c.question),
    ...draft.cases
      .filter(
        (c) => answers[c.question] && !c.options.some((o) => o.answer === answers[c.question]),
      )
      .map((c) => `Review the exception for ${c.title.toLowerCase()}.`),
    ...(first && capacity && !available ? ["Recheck dates and labor costs."] : []),
    ...(first && visit && !attended ? ["Verify the prime is eligible before quoting."] : []),
    ...(inside ? ["Confirm the electrical quote and its expiration."] : []),
    ...(!first ? ["Obtain supplier pricing and confirm attendance at the site walk."] : []),
    "Verify the acknowledgement of Addendum 1.",
    "Sign the bid form before submission.",
  ];
  db.put("response", id, draft);
}

function crewDecision(b: Brief): DecisionCase {
  return {
    title: "Crew availability",
    internal: true,
    question: "Can our installation crew take this project at regular rates?",
    why: "Northline has one crew. The packet gives a bid deadline, but the crew calendar is missing.",
    level: "important",
    claimIds: b.scope[0].claimIds,
    sections: ["schedule", "pricing"],
    options: [
      {
        answer: "Crew available at regular rates",
        effect: "Keep the labor allowance and record availability.",
      },
      {
        answer: "The crew is already booked",
        effect: "Requote labor and ask for alternate dates.",
      },
    ],
    opinion: {
      stance: "Keep drafting, but verify the crew calendar",
      opportunity: "A gap between jobs could let us take the work at regular rates.",
      risk: "A clash may require overtime or a second crew. Either would change the estimate.",
      unknown: "The business profile lists one installation crew. We have no confirmed opening.",
      reverse:
        "If dates overlap, ask for a different window or price additional labor before committing.",
      alternatives: ["Reserve the crew provisionally", "Quote a different window"],
      sources: [],
    },
  };
}
function walkDecision(b: Brief): DecisionCase {
  return {
    title: "Site walk",
    internal: true,
    question: "Has the prime confirmed attendance at the mandatory site walk?",
    why: "The walk is required for the prime bidder. We need confirmation before quoting to that team.",
    level: "important",
    claimIds: b.events[0].claimIds,
    sections: ["qualifications", "submission"],
    options: [
      {
        answer: "Attendance confirmed",
        effect: "Record the prime’s confirmation on the checklist.",
      },
      {
        answer: "The prime missed the walk",
        effect: "Flag eligibility and look for another prime.",
      },
    ],
    opinion: {
      stance: "Get the prime’s confirmation before committing",
      opportunity:
        "An eligible prime lets us keep the bid moving without sending our own crew to a prime-only walk.",
      risk: "We could spend time preparing a quote for a bidder that cannot qualify.",
      unknown: `The packet specifies ${b.events[0].when}. It gives no attendance record.`,
      reverse:
        "If the prime missed the walk, ask the district about a make-up date or find another eligible bidder.",
      alternatives: ["Ask for the attendance record", "Find an eligible prime"],
      sources: [],
    },
  };
}
