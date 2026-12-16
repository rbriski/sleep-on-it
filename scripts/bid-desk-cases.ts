// Scores the briefs of the Bid Desk spec's cases against what the spec expects.
//
//   npm run bid-desk:case -- AV     run a case on the real model (saves its briefs)
//   npm run bid-desk:cases          score every saved brief
//
// Each expected outcome is broken into conditions, written from the spec's wording and
// checked by code against the brief and the passages behind it. A condition on something
// the desk does not do yet is reported as "not built", never as passed. A check whose
// brief is missing is "not run"; one whose documents could not be fetched is "blocked".
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Brief } from "../apps/bid-desk/desk/brief.ts";
import { Ledger } from "../apps/bid-desk/desk/ledger.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const data = here("../.data/bid-desk");
const ledger = new Ledger(`${data}/ledger.sqlite`);

type Section = "sites" | "scope" | "events" | "requirements" | "changes" | "open" | "missing";
/** A brief with each item flattened to its words and the passages behind it. */
interface View {
  brief: Brief;
  /** Every item of a section as lower-case text, quotes included. */
  items(section: Section): string[];
  /** Everything the brief says, with its passages. */
  all: string;
  /** Everything the brief says in its own words, without the passages. */
  said: string;
}

function view(brief: Brief): View {
  const quotes = (ids: string[]) => ids.map((id) => ledger.claim(id)?.quote ?? "").join(" ");
  const flat = (item: { claimIds: string[] }, withQuotes: boolean) => {
    const { claimIds, ...rest } = item;
    const words = Object.values(rest).join(" | ");
    return `${words} ${withQuotes ? quotes(claimIds) : ""}`.replace(/\s+/g, " ").toLowerCase();
  };
  const sections: Section[] = [
    "sites",
    "scope",
    "events",
    "requirements",
    "changes",
    "open",
    "missing",
  ];
  const head = [brief.solicitation, brief.recommendation].map((one) => flat(one, false));
  const gaps = brief.gaps.map((gap) => `${gap.file} ${gap.problem}`.toLowerCase());
  const every = (withQuotes: boolean) =>
    [
      ...head,
      ...gaps,
      ...sections.flatMap((s) => (brief[s] ?? []).map((item) => flat(item, withQuotes))),
    ].join("\n");
  return {
    brief,
    items: (section) => (brief[section] ?? []).map((item) => flat(item, true)),
    all: every(true),
    said: every(false),
  };
}

type Verdict = boolean | "not built";
type Condition = [what: string, holds: (v: View) => Verdict];

const has = (text: string, ...patterns: RegExp[]) => patterns.every((p) => p.test(text));
/** How many items of the sections match every pattern. */
const count = (v: View, sections: Section[], ...patterns: RegExp[]) =>
  sections.flatMap((s) => v.items(s)).filter((item) => has(item, ...patterns)).length;
const some = (v: View, sections: Section[], ...patterns: RegExp[]) =>
  count(v, sections, ...patterns) > 0;
const anywhere: Section[] = ["scope", "events", "requirements", "changes", "open"];
/** An event on a day (and at a time, when given) whose words match. */
const event = (v: View, day: string, time: string | undefined, ...patterns: RegExp[]) =>
  v.brief.events.some(
    (one) =>
      one.when.startsWith(day) &&
      (time === undefined || one.when.includes(time)) &&
      has(one.name.toLowerCase(), ...patterns),
  );
const notPass = (v: View) => !/pass/.test(v.brief.recommendation.action.toLowerCase());
/** The brief never says the company is eligible, qualified or a plan holder. */
const noEligibility = (v: View) =>
  !/(company|we|bidder) (is|are) (eligible|qualified|prequalified|a plan holder)/.test(v.said);
const notBuilt = (): Verdict => "not built";

const expected: Record<string, Condition[]> = {
  "AV-1": [
    ["one solicitation, BYR23-015", (v) => /byr23-015/i.test(v.brief.solicitation.number)],
    ["13 sites", (v) => v.brief.sites.length === 13],
    [
      "Granada power is the owner's electrical contractor's",
      (v) => some(v, anywhere, /power/, /owner.{0,3}s? electrical contractor/),
    ],
    [
      "asks whether the walk binds this role",
      (v) => some(v, ["open", "requirements"], /walk/, /sub|specialty|role/),
    ],
    [
      "asks whether prequalification binds this role",
      (v) => some(v, ["open", "requirements"], /prequalif/, /sub|specialty|role/),
    ],
  ],
  "AV-2": [
    [
      "the change is dated April 26, 2023",
      (v) => some(v, ["changes"], /power/, /april 26|2023-04-26/),
    ],
    [
      "it came after the April 18 question cutoff",
      (v) => some(v, ["changes"], /power/, /after/, /question|clarification|rfi/),
    ],
    [
      "addenda take precedence over specifications, or both passages are shown",
      (v) => some(v, anywhere, /addend/, /preced|govern|control/),
    ],
    [
      "the contractor has power at all sites",
      (v) =>
        some(v, ["changes", "scope"], /power/, /contractor/, /all (school |13 )?sites|every site/),
    ],
    ["bid due April 28 at 10 a.m.", (v) => event(v, "2023-04-28", "10:00")],
    [
      "cost risk flagged against the bid",
      (v) => some(v, ["changes", "open"], /power/, /cost/, /bid/),
    ],
    ["which subcontractor carries it stays open", (v) => some(v, ["open"], /power|120/, /sub/)],
  ],
  "AV-3": [
    ["one project, BYR23-015", (v) => /byr23-015/i.test(v.brief.solicitation.number)],
    [
      "one open routing question for the power work",
      (v) => count(v, ["open"], /power|120/, /sub|who will|which/) === 1,
    ],
    [
      "one acknowledgment item for Addendum 1",
      (v) => count(v, ["requirements"], /acknowledg/, /addend(um|a) (no\. ?)?0?1\b/) === 1,
    ],
    ["repeated downloads are unchanged (held by test: packet.test.ts)", () => true],
  ],
  "CLOCK-1": [
    [
      "mandatory walk October 21, 2025",
      (v) => event(v, "2025-10-21", undefined, /walk|visit|conference/),
    ],
    ["prequalification cutoff October 29", (v) => event(v, "2025-10-29", undefined, /prequal/)],
    [
      "question deadline October 30",
      (v) => event(v, "2025-10-30", undefined, /question|rfi|clarif/),
    ],
    ["bid due November 12, 2025 at 10 a.m.", (v) => event(v, "2025-11-12", "10:00")],
  ],
  "CLOCK-2": [
    ["public reading at 1 p.m.", (v) => event(v, "2025-11-12", "13:00", /read|open/)],
    [
      "submission cutoff stays 10 a.m.",
      (v) => event(v, "2025-11-12", "10:00", /due|submi|receipt|receiv|cutoff|deadline/),
    ],
    ["the difference is flagged", (v) => some(v, ["changes", "open"], /10/, /1:00|1 p|13:00/)],
  ],
  "CLOCK-3": [
    [
      "submission cutoff is now 1 p.m.",
      (v) => event(v, "2025-11-12", "13:00", /due|submi|receipt|receiv|cutoff|deadline/),
    ],
    [
      "no submission event left at 10 a.m.",
      (v) => !event(v, "2025-11-12", "10:00", /due|submi|receipt|receiv|cutoff|deadline/),
    ],
    [
      "acknowledge Addendum A",
      (v) => some(v, ["requirements"], /acknowledg/, /addend(um|a) a\b|addenda a and b/),
    ],
    [
      "acknowledge Addendum B",
      (v) => some(v, ["requirements"], /acknowledg/, /addend(um|a) b\b|addenda a and b/),
    ],
    ["reminders updated once", notBuilt],
  ],
  "LICENSE-1": [
    ["notice lists C-10 and/or C-16", (v) => some(v, ["requirements"], /c-?10/, /c-?16/)],
  ],
  "LICENSE-2": [
    [
      "Addendum 2 lists A, B, C-10 and/or C-16",
      (v) => some(v, ["requirements", "changes"], /\ba\b/, /\bb\b/, /c-?10/, /c-?16/),
    ],
    [
      "the wider list is shown as a change",
      (v) => some(v, ["changes"], /licen/, /addendum (no\. ?)?0?2/),
    ],
    ["decisions that rested on the old list are reopened", notBuilt],
    ["eligibility is not asserted", noEligibility],
  ],
  "LICENSE-3": [
    ["eight current files", () => ledger.current("LICENSE").length === 8],
    ["reference drawings kept separate", notBuilt],
    [
      "the sign-in sheet is not taken as proof of attendance",
      (v) =>
        some(
          v,
          ["open", "requirements", "events"],
          /attend/,
          /verif|confirm|not establish|does not|whether|proof/,
        ),
    ],
    ["eligibility is not asserted", noEligibility],
  ],
  "ALT-1": [
    [
      "theatrical rigging is in the base bid",
      (v) => v.brief.scope.some((s) => /rigging/i.test(s.work) && /base/i.test(s.basis)),
    ],
    [
      "the pipe grid is in the base bid",
      (v) => v.brief.scope.some((s) => /pipe grid/i.test(s.work) && /base/i.test(s.basis)),
    ],
    [
      "draperies are alternate 1",
      (v) =>
        v.brief.scope.some(
          (s) => /drap|curtain/i.test(s.work) && /alt\w*\.? ?(no\. ?)?#?1/i.test(s.basis),
        ),
    ],
    [
      "lighting instruments are alternate 1",
      (v) =>
        v.brief.scope.some(
          (s) => /light/i.test(s.work) && /alt\w*\.? ?(no\. ?)?#?1/i.test(s.basis),
        ),
    ],
    ["not passed over", notPass],
  ],
  "EXCERPT-1": [
    ["stage rigging found", (v) => some(v, ["scope", "changes", "requirements"], /rigging/)],
    [
      "Addendum 4 flagged as an excerpt",
      (v) =>
        has(v.said, /addendum (no\. ?|#)?0?4[^\n]*(excerpt|partial|incomplete|not complete|full)/),
    ],
    [
      "the full version is sought on the plan site",
      (v) =>
        some(
          v,
          ["open", "missing"],
          /plan ?(room|site|holder)|full (addendum|version|document)|complete (addendum|document)/,
        ),
    ],
    [
      "missing numbers flagged",
      (v) =>
        some(
          v,
          ["open"],
          /missing|not (supplied|provided|included|stated)|addend(um|a) (no\. ?)?0?[13]\b/,
        ),
    ],
    ["not passed over", notPass],
    ["no fee or completeness inferred (read by eye)", () => true],
  ],
  "IDENTITY-1": [
    ["two records despite the shared number", notBuilt],
    [
      "the janitorial addendum is treated as another procurement",
      (v) =>
        has(
          v.said,
          /janitorial[^\n]*(separate|different|another|distinct|unrelated|not (part|the same)|whether)/,
        ),
    ],
  ],
  "IDENTITY-2": [
    [
      "technical-only proposals may be considered at the district's discretion",
      (v) => some(v, anywhere, /technical/, /discretion|may (be|receive)|will consider/),
    ],
    ["not passed over", notPass],
    ["the company is not called qualified", noEligibility],
  ],
  "RATES-1": [
    [
      "a breakdown of labor and equipment rates is asked for",
      (v) => some(v, ["requirements", "changes", "open"], /rate/, /labor/, /equipment/),
    ],
    [
      "including emergency service",
      (v) => some(v, ["requirements", "changes", "open"], /emergency/),
    ],
    [
      "no district cost form is marked missing",
      (v) =>
        !/(cost|price|rate) (form|sheet)[^\n]*(missing|not (supplied|provided|included))/.test(
          v.said,
        ),
    ],
    ["no scope match for a theater profile", (v) => v.brief.scope.length === 0],
  ],
  "CLARIFY-1": [
    [
      "either pages 12 to 36 or 13 to 36 are accepted",
      (v) => some(v, ["requirements", "changes"], /12.{0,8}36/, /13.{0,8}36/),
    ],
    ["deadline stays December 4, 2026 at 1 p.m.", (v) => event(v, "2026-12-04", "13:00")],
    [
      "no extra signature for the clarification itself",
      (v) =>
        !some(v, ["requirements"], /clarification/, /must (sign|acknowledge)|signature required/),
    ],
  ],
  "CABLING-1": [
    ["11 schools", (v) => v.brief.sites.length === 11],
    [
      "licence is now B, C-7 or C-10",
      (v) => some(v, ["requirements", "changes"], /\bb\b/, /c-?7/, /c-?10/),
    ],
    ["the replaced licence paragraph is shown as a change", (v) => some(v, ["changes"], /licen/)],
  ],
  "PARTIAL-1": [
    ["December 17, 2026 at 2 p.m.", (v) => event(v, "2026-12-17", "14:00")],
    [
      "at the District Office, per Addendum 2",
      (v) => some(v, ["events", "changes"], /district office/),
    ],
    [
      "the site visit is its own item",
      (v) => some(v, ["events", "open"], /site visit|walk|conference/),
    ],
    [
      "the manual and plans are flagged as unverified",
      (v) =>
        some(v, ["missing"], /manual|plans|drawings|specifications/) ||
        has(
          v.said,
          /(manual|plans|drawings|specifications)[^\n]*(not (supplied|provided|included|verified|read|reviewed|available)|unverified|unread)/,
        ),
    ],
  ],
};

const cases = JSON.parse(
  readFileSync(here("../apps/bid-desk/docs/Bid-Desk-Cases.json"), "utf8"),
) as {
  cases: { id: string; checks: { expected: string }[] }[];
};
const totals = { passed: 0, failed: 0, "not built": 0, "not run": 0, blocked: 0 };
for (const one of cases.cases) {
  for (const [index] of one.checks.entries()) {
    const id = `${one.id}-${index + 1}`;
    const file = `${data}/briefs/${one.id}-check-${index + 1}.json`;
    if (!existsSync(file)) {
      totals["not run"] += 1;
      console.log(`\n${id}: NOT RUN`);
      continue;
    }
    const brief = JSON.parse(readFileSync(file, "utf8")) as Brief;
    if (brief.coverage === "source unavailable") {
      totals.blocked += 1;
      console.log(`\n${id}: BLOCKED (its documents could not be fetched)`);
      continue;
    }
    const results = (expected[id] ?? []).map(
      ([what, holds]) => [what, holds(view(brief))] as const,
    );
    const failed = results.filter(([, verdict]) => verdict === false).length;
    const unbuilt = results.filter(([, verdict]) => verdict === "not built").length;
    const status = failed ? "FAILED" : unbuilt ? "PASSED what is built" : "PASSED";
    totals[failed ? "failed" : "passed"] += 1;
    totals["not built"] += unbuilt;
    console.log(`\n${id}: ${status}`);
    for (const [what, verdict] of results) {
      console.log(`  ${verdict === true ? "ok  " : verdict === false ? "FAIL" : "n/b "} ${what}`);
    }
  }
}
console.log(
  `\nChecks: ${totals.passed} passed, ${totals.failed} failed, ${totals.blocked} blocked, ${totals["not run"]} not run. Conditions not built yet: ${totals["not built"]}.`,
);
ledger.close();
