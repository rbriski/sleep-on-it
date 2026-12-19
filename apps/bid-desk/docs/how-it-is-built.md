# Bid Deck

Bid Deck starts with a business profile, finds opportunities and drafts a response
from the bid documents. The clerks surface decisions that require your judgment.
Each bid has its own workflow and answer history on this computer.

These instructions cover [Bid Deck 1.2.1](https://github.com/rbriski/sleep-on-it/releases/tag/bid-deck-v1.2.1).
The [build report](../../../builds/done/2026-12-18-bid-deck-startup.md)
lists the Mac and Windows checks and installer hashes. The
[1.1.0 walkthrough](walkthrough/README.md) shows the earlier release.

## Try the workflow

From the repository root with Node 22.22.1, run `npm ci`, `npm run fetch:temporal`
and `npm run deck`. Use `npm run deck:build` to build the Electron shell and
packaged worker without launching them.

A fresh workspace opens with [Northline Stage Works](example-business.json)
already loaded. This fictional California subcontractor installs stage equipment
for schools and community theaters. It has one crew and usually bids on jobs
under $100,000. The clerks use the profile to match opportunities, flag risks
and draft the response. A saved business takes precedence on the next launch.

Choose **Try a sample bid** to explore a fictional search without signing in.
You can start while live search and PDF review are still loading. Your
sample decisions stay in memory until you quit. **Exit sample** returns to
your saved workspace, including any bids you checked there.

1. **Find bids** shows four listings from three fictional district pages.
   See why three match Northline’s work and why one needs a closer look.
   Choose **Review 3 decisions** beside Auditorium modernization, or select
   **Watch the walkthrough** to see the handoffs from the listing page to the
   draft. It plays saved material, makes no network requests and keeps your
   answers. Selecting a clerk pauses the tour. Use **Next** to step through it
   and **Resume** to continue. Reduced motion starts the walkthrough paused.
2. Try **Site walk** first. Confirm attendance and check Qualifications and
   Submission. Two other decisions stay open.
3. Confirm that the electrical subcontractor covers wiring. The sample subtotal
   becomes $76,000. Pricing still needs a crew decision.
4. Select the answered count and change the wiring answer to **Our team covers it**.
   The draft includes the $8,000 quote. Open Pricing for sources and earlier versions.
5. Choose **Bids** to switch to Library media systems for one decision or
   Theater lighting retrofit for twelve. Try finding **Test records** and
   following the links from a page to the decisions that affect it. Choose
   **Use district form** and check the new line in Scope and Submission.
   Open a card to see the full text and supporting evidence.
6. In Auditorium modernization, change the site walk answer to **The prime
   missed the walk**. The recommendation calls for an eligible prime. A saved
   choice to pursue the bid is flagged for another look.

### Working through many decisions

The highlighted clerks and outlined pages follow your selection. One open
decision has no selector. With two or three, select a named button. Four or
more get a searchable list grouped by impact. **More decisions** scrolls
the list without changing the selection. **Next decision** leaves the
current item unanswered. The open count on a page shows the recommendation
for each linked decision, with blocking decisions first.
A single answer can affect several pages, and each page can depend on several
answers. [Read the design review](decision-review.md).

The Analyst proposes actions within your control. A condition you want to
offer still needs the buyer’s agreement. Use **Record answer** for a name,
a price or a decision with no suitable shortcut. The **answered** count
opens your saved answers. **Change answer** sends the affected sections
back to the clerks without deleting earlier versions.

The clerk list stays in place. Select **Scope** for a wider report with the
next handoff, findings for Scope of work and Schedule, and cited passages.
The current decision comes first among the linked decisions. **Show in draft**
focuses its page. A specialist with one section can open it directly.

A draft page contains the writer’s wording, edits and version history. Follow
the link to the responsible clerk for the reasoning and shared evidence.
**Draft sources** includes citations for the wording and any additional
passages the writer used. While the writer is still working, opening a page
can show the incoming handoff with any earlier wording clearly separated.
The section updates in place as the writer finishes. Clerk notes never stand
in for draft text on the cards or in the export.

## Start a real bid

1. If you’re in the sample, choose **Exit sample**. You can search public
   listings or check a real PDF with Northline’s example profile. The app
   saves these checks in your workspace. Northline’s qualifications and
   prices are fictional. Its wiring quote only applies to the sample school.
   Briefs and drafts exported from these checks identify the example profile.
   To bid for your own business, choose **Settings** → **Change profile**.
   Import or paste a prepared JSON profile and choose **Save profile**.
   A password-protected profile from an earlier version still needs its
   original passphrase. Recheck existing bids after changing the profile.
2. Connect ChatGPT. The clerks use the profile, packet text, answers, relevant
   earlier bids and discussion when analyzing your bid. Only use material you
   can share with the connected model. The local files and database rely on the
   protection of your operating system account.
3. Choose **Find bids** to inspect your listing pages and optionally search the
   public web. The Bid finder reads public pages, collects bid links and
   removes duplicates. Open the listing page count for per-page progress
   and failures. Web queries use your offers and region. The Matching clerk
   compares up to 60 titles against your work, role, region and preferences.
   **Title only** marks a preliminary match based on listing text and URL.
   Uncertain leads remain visible. Choose **Check PDF** or **Add documents**.
   The finder groups bid documents with a clearly labeled notice or numbered
   addendum when the titles identify a single packet on the same HTTPS site.
   Check the files before relying on the group. Add anything else manually.
   Automatic checks can start up to three PDF downloads per search. Every file
   in the packet must fit within the remaining allowance and share the HTTPS
   origin of the listing page in your profile. Web results stay available for
   manual review.
   Open the Bid finder or Matching clerk on a resulting bid to see the
   original listing or the reason for its match, even after another search.
4. Alternatively, use **Add a bid** to attach PDFs or enter public PDF links,
   oldest first. Use one procurement per packet. Keep posting URLs as reference
   links. **Documents** lets you add revisions, schedule checks or archive a bid.
   Nightly checks start at midnight Pacific. A four-hour check runs four hours
   after the last attempt. Keep the app open and the computer awake.
5. Read the recommendation and tradeoffs. Check the wording under **Evidence and
   alternatives**. Use **Next decision** to move on without answering. Choose an
   answer only when confirmed. **Other answer** records your own wording.
   **Ask a follow-up** compares your question with the draft, evidence and
   saved answers. It leaves the decisions and wording alone. If the check
   stops, **Retry question** resends that question once the draft is available.
   To change the draft, select the answered count and change the answer.
6. Open a response page to edit it, inspect its sources and review earlier versions.
   The Writer keeps edits and proposes revisions separately. **Read full draft**
   includes review findings. **Export draft** saves a working document containing
   a separate **Internal review** section with notes and answers. Remove it
   and verify all promises, prices and attachments before sharing the draft.
7. Record **Pursue**, **Watch** or **Pass** with your reason. These are local
   decisions. Only you can sign or submit a bid outside the app.

### Business profile fields

| JSON key | Meaning |
| --- | --- |
| `name` | Required business name |
| `offers` | Required list of one to forty products, services or trades |
| `region`, `role` | Geography and how the business would bid |
| `preferences`, `risk` | Preferred work, limits and terms to escalate |
| `qualifications`, `references` | Credentials and experience, including any conditions on their use |
| `capacity`, `pricing` | Staffing assumptions, constraints and pricing context. Identify the project for any quote |
| `sources` | Up to twenty public listing page URLs. Keep login details, private links and access tokens out |

The profile accepts plain strings except for the two lists. Leave unknown fields
out. The current build takes a prepared profile. Guided interviewing and
importing historical proposals are deferred.

### Keep private costs out of an offer

Label supplier costs and internal estimates explicitly. Give the customer
price in a separate sentence. For example, use “Our supplier cost is $8.
The approved delivered rate is $12.” Bid Deck screens the Writer's
instructions, specialist handoff and generated wording for copied amounts
marked private or illustrative. It replaces them with `[pending]` and can
also withhold a subtotal on the same line. When an answer is labeled
fictional or illustrative, the specialists and Writer receive a reminder
to verify the terms in place of the whole answer. The Analyst and checker
can still inspect the original. Keep real authorizations separate from
mock terms and clearly identify customer-facing estimates and conditions.
The clerks use your report of checking a provider quote. They cannot
authenticate it. Verify the underlying agreement before relying on it.

The amount check uses dollar amounts written with `$` or `USD`. It can
miss paraphrases, derived prices or other currencies. It preserves manual
edits. Check every section, including wording you entered, before sharing.
The exported working file still includes your answers under **Internal review**.

## Limits

Check the buyer's site, latest addenda, deadlines, time zone and qualification
documents before acting. The app shows the buyer's clock time and checks the
cited passage for a time zone. Supported North American zones and UTC or GMT
are converted to Pacific time for reminders. **Verify time zone** means that
the app could not establish the zone. It uses Pacific time for scheduling in
that case. Check the buyer's local deadline yourself.

For a short schedule entry such as “Contract start March, 2027”, the app
can send the full row to the Checker when the Reader skips it. This fallback
covers a limited set of English event labels and dates with full month names.
A month without a day is useful for planning and does not trigger a reminder.

Discovery can miss unlinked opportunities or include closed listings. Open the
buyer's page for additional files, questions and amendments. Unpack archives
separately. Text extraction can miss drawings, scans and tables. There is no OCR
or automatic sign-in to buyer portals.
Time budgets apply separately to document checks and response runs.
A verified page has passed a model check against the supplied information.
A person must still check completeness and accuracy.

## How the clerks work

The Searcher, Reader and Checker share implementations with Sleep On It.
Each product supplies the questions and instructions for its clerks.
When a short quote leaves the subject of a requirement unclear, the Reader
can include neighboring wording from the same page. The Checker still has
to verify the claim. Each cited passage stays on one page.
Bid Deck keeps separate settings, bids, responses and a work log in
`bid-deck.sqlite`. New records use the existing ledger.

- `discoverBids` combines public search results with links from the chosen
  listing pages. A matching pass ranks the leads. Review each source before
  depending on a match.
- `checkPacket` collects documents, reads their pages, verifies claims and
  builds a cited brief. It can provide an initial conditional recommendation
  for one important question before detailed analysis is ready.
- `prepareResponse` assesses the other decisions in independent groups of five
  and checks the profile for further decisions. Specialists work in parallel on
  scope, qualifications, costs and terms. Each relevant section goes to a writer
  and an independent checker. When the bid asks for a cover letter or work
  plan, look in Qualifications and Scope of work for draft wording. A final
  review compares the assembled response.
  You can read completed sections as work continues. The analyst can surface
  a further decision if an answer exposes a new tradeoff. The Briefer uses
  the business profile when deciding which tradeoffs to surface. A choice
  already settled for this bid can stay in the background. If it conflicts
  with a requirement, the clerks should flag that conflict.
- A decision has one identity across all the sections it affects. A confirmed
  answer refreshes those sections. The final reviewer also checks whether
  the Writer introduced a condition in another section, such as a rate that
  assumes a particular start date. A new link requires a matching passage
  in its text or clerk notes. If the impact is unknown the entire response
  is checked again. Answers arriving during a check queue a follow-up pass.
  A section with another pending decision keeps its open count. A section
  awaiting a revised answer no longer counts as verified. **Stop** keeps
  answers already recorded and stops the queued rewrite. Use **Refresh draft**
  when ready. Export waits for the answers to be applied.
- History provides context for advice. The analyst draws on up to five related
  prior bids, including saved choices and recent answers. Evidence still comes
  from the current packet. Changing a material answer flags the saved choice for
  review. Changed profile or document evidence causes a fresh analysis.
- Clearance to bid, supplier commitments, outbound messages and submission
  always remain with the person using the app.

## Live case checks

[Read the 1.2 live desktop evaluation](v1.2-evaluation.md) for four public
bids from discovery through human decisions and draft export. The
[original CLI evaluation](v1-evaluation.md) and its outstanding cases use a
different test set.

Run the [original packet cases](Bid-Desk-Cases.json) from the command line.

```bash
node --experimental-strip-types scripts/bid-desk-fixtures.ts   # fetch the cases' PDFs once
npm run bid-desk:case -- AV            # every check of one case, on the real model
npm run bid-desk:case -- AV --check 2  # one check
npm run bid-desk:cases                 # score every saved brief against the spec
```

The scorer breaks each expected outcome into conditions written from the spec's wording
and checks them in code against the brief and its passages. Conditions outside the single-packet CLI are
reported as "not built" in this scorer. Desktop tests separately exercise reminders,
decision reopening, reference links and distinct posting identities.

The fetched PDFs are the districts' files and stay in `.data/bid-desk/`, outside git.
Each brief is printed with the passage behind every item and saved under
`.data/bid-desk/briefs/`.

## How a packet becomes a brief

One Temporal workflow (`checkPacket`) per check of a solicitation. Code decides what runs
next; each clerk is one model call with a fresh context.

| Step | What it does | Who |
| --- | --- | --- |
| Collect | Fetch each document in the order listed, keep it under what it contains, split it into pages. A page with next to no text (a scan, a drawing) is marked unreadable. | code |
| Sort | One page: which topics of the checklist does it bear on? Once per round of the checklist, so a topic added later is looked for without re-reading anything. | small model |
| Read | One page, one topic: claims, each with its exact passage, and the site, event and date where there is one. | small model |
| Check | The passage is really on the page, and a site is one the page names (code). The passage says what the claim says (model). | code, small model |
| Compare | On each topic that more than one document speaks to: where a later document changes or contradicts an earlier one. | large model |
| Brief | Write the sections separately, identify open questions, then recommend an action from the cited items. | large model, code |
| Place (CLI only) | One change that may move who is responsible for work: put into the fixed words a rule is written in (which work, from whom, to whom, which trade, whether a trade is named). | small model |
| Route (CLI only) | Apply the company's rules to the changes placed. A rule in force routes the job once and cites itself; otherwise the estimator is asked. Run on every check, since rules can change when documents have not. | code |

The checklist (`desk/checklist.ts`) is data: identity, scope, responsibility, dates,
requirements, precedence and completeness. A topic can be added and measured without touching a prompt.

### Writing the brief

The Reader and Checker share their implementation with Sleep On It in
`kit/clerks/quotes.ts`. The apps supply different instructions for their
documents. Bid Deck keeps the site, event and time from each individual
claim, even if two claims quote the same passage.

The workflow schedules seven independent jobs for solicitation identity,
sites, scope, events, requirements, changes and missing documents. Each
receives relevant checked claims and comparisons. One claim can inform
several sections. Dated obligations go to the requirements writer and
event annotations reach the dates writer even when a different topic
produced them. Scope also receives the
quoted scope passages so list items stay with their headings. A section
without evidence stays empty and costs no model call.

Each job numbers its own evidence. Only the requested section survives,
and citations resolve to the original claims before the section is stored
in the step log. Open questions use the saved sections and unresolved
comparisons. The recommendation sees the cited items and open questions.
It cannot rewrite earlier sections. A recommendation without sources falls
back to resolving a question.

The last step can also propose two to four conditional recommendations for
one numbered question. Both the question and original recommendation need
citations. The app validates the alternatives, follows an exact answer locally
and leaves other replies for human review. A changed answer to the deciding
question reopens a saved decision. Changing the company priority invalidates
the cached brief on the next check. Neither the model nor an assignment rule
can record a pursuit decision or send a bid.

Raise `BRIEFING` in `desk/types.ts` when briefing changes. The next check
then writes a fresh brief while reusing the checked claims.

### Checking the shared Checker

`npm run eval -- --bid-desk` runs both models with the Bid Deck prompt on
24 synthetic examples in `evals/bid-checker.jsonl`. Each passage has one
supported claim and one near miss, such as confusing a public reading time
with a submission deadline. This small set checks specific errors and cannot
establish overall accuracy. Run `npm run eval` separately for the Sleep On It
prompt and examples. Both commands use the signed-in account. Results go to
separate files in `evals/work/`. The regular test suite uses fake models.

### Versions, and never reading twice

A file is recorded by what it contains. The same file seen again is the same version, and
its pages and claims are already there, so nothing is read again; when nothing at all has
changed, the last brief stands. A changed file at the same address is a new version: it
is read, and the old version's claims stop standing. Each step is saved under an ID made
from the file's contents, so an interrupted check picks up where it stopped.

Changing the checklist or a reader's prompt means raising `READING` in `desk/types.ts`;
pages are then read afresh.

### Gaps

A file that could not be fetched is `unavailable`. A page without text is unreadable. Both
are listed in the brief as gaps, and the brief's coverage says "partial" or "source
unavailable". Neither is ever taken to mean a requirement is absent. With no checked
claim behind it, the only recommendation the code allows is to resolve a question.

A file the owner attached themselves (because a site refused the desk, say) is labelled
as supplied, in the ledger and at the top of the brief.

The desk never logs in, pays, sends a request or gets round a gate. A site that refuses a
plain signed-out fetch is reported as refused.

A packet can also be incomplete without any fetch failing: a document says it is an
excerpt, or the notice names a project manual and plans that were not among the files
checked. The checklist's `completeness` topic reads for this. The brief lists each such
document under "named but not checked", with where the packet says to get it, and its
coverage is then "partial". Nothing is assumed about what those documents contain.

## Legacy CLI routing

The packet evaluation still exercises the original policy engine. The desktop
workflow skips assignment and policy approval.

`desk/policy.ts` is plain code; no model takes part.

- An estimator's call on a job opens its task at once.
- One job is one vote: its latest human decision still standing. Repeats, replays and
  anything a rule did never count.
- The second matching call on a different job (same company, role, trade, kind of call,
  conditions, action and reason, under the same policy version) opens one proposal for the
  manager. It never starts a rule.
- Only the manager approves, rejects or withdraws. A rule may assign, tag or remind. It
  cannot settle scope, waive a requirement, certify eligibility, move a deadline, spend or
  make the bid decision, however many matching decisions there are.
- A comparable case decided the other way blocks approval until the manager explains it.
- A rule acts once per job, cites its version and approver, and leaves the job's open
  questions open. Missing evidence means a person is asked for it.
- Changed facts mark earlier work for review. An override pauses the rule. A rollback
  withdraws it and lists the open work it made. History is only ever added to.

The spec's manager replay (steps A to F and its four independent checks) is
`test/bid-desk/policy.test.ts`. The whole loop through the workflow (two estimator calls
on two packets, one approval, the third packet routed by the rule with its cost question
still open) is the "third job" test in `test/bid-desk/packet.test.ts`.
