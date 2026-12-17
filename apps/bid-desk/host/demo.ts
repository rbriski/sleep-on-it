import type { Brief } from "../desk/brief.ts";
import type { Ledger } from "../desk/ledger.ts";
import { Policy, type Situation } from "../desk/policy.ts";
import { type Job, pacific } from "../desk/portfolio.ts";

/** Fictional packets use an isolated, in-memory ledger. No network or account. */
export function seed(db: Ledger, now: number) {
  const policy = new Policy(db, () => now);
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
    const day = (days: number) => pacific(now + days * 86400000).slice(0, 10);
    const equipment = ["stage rigging motors", "AV equipment", "lighting controls"][n];
    const question = `Should we include the electrical connections for the ${equipment} in our price, or will the electrical subcontractor cover them?`;
    const change = `The district originally agreed to provide electrical power for the ${equipment}. Addendum 1 now makes the prime contractor responsible.`;
    const quotes = [
      `${district} requests proposals for ${title} at ${site}.`,
      `Base bid includes ${trade} at ${site}.`,
      `Attendance at the site walk on ${day(n * 3 + 1)} at 09:00 is mandatory for prime bidders.`,
      `Submit the bid by ${day(12 + n)} at 14:00. Acknowledge Addendum 1.`,
      `Addendum 1. Delete “Owner shall supply power to the ${equipment}.” Replace with “The Contractor shall furnish and install all electrical connections to the ${equipment}.”`,
    ];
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
      const [c] = db.addClaims(p, id, "scope", [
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
          when: `${day(n * 3 + 1)} 09:00`,
          mandatory: true,
          claimIds: ids[2],
        },
        { name: "Bid due", when: `${day(12 + n)} 14:00`, mandatory: true, claimIds: ids[3] },
      ],
      requirements: [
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
            reason: `Get a wiring quote for the ${equipment} before setting your price. Include the connections in the estimate.`,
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
      frequency: "once",
      last: now,
      success: now,
      documents: [],
      run,
      changed: n === 0,
    });
  }
}
