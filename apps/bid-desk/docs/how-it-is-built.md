# Bid Deck: how it is built

The product is described in [Bid-Desk.md](Bid-Desk.md). This page says what exists in
code today and how it works. It is the second app on the kit that Sleep On It runs on.

## Use the desktop app

From the repo root with Node 22.22.1, run `npm ci`, `npm run fetch:temporal` and
`npm run deck`. The internal directory and evaluation commands retain the original
`bid-desk` spelling. The desktop product has its own data directory and version.
`npm run deck:build` builds the shell and the bundled worker for a packaging check.

The steps below describe the development build. The 1.0.0 installers still
use the earlier **Today** and **Bid briefs** screens.

1. Select **Try a sample bid** to inspect three fictional projects without signing in.
   [Walk through a change to the price of electrical work](walkthrough/README.md).
   In **Workflow**, unlock the sample manager and inspect the two earlier calls.
   Approve their assignment rule with a reason. The third project gets an assignment
   and the cost question stays open. Quitting clears the demo.
2. Exit the demo. In **Workspace → Company settings**, set the trades and bidding role before the first packet.
   Those fields determine which claims are read and become fixed once checks begin.
   Store the manager passphrase safely. It controls edits and rule approval locally.
   The SQLite ledger and PDFs rely on the protection of your OS account.
3. Connect ChatGPT. Checking a packet sends its text to the connected model. Only
   submit documents you can share. Use one procurement per packet. Add public PDF
   URLs oldest first or attach local PDFs. Reference links stay outside the check.
4. **Decisions** opens with the most urgent bid’s recommendation and reason.
   When a confirmed fact would change the recommendation, select a matching answer
   or enter your own. **Wait for reply** saves a Watch decision. The supporting
   brief, other questions and original documents remain available below.
   Choose **Pursue**, **Watch** or **Pass**, confirm the owner and reason, and
   choose which changes should reopen the decision. Find saved and archived
   projects in **Bid history**. Use **Workflow → Edit workflow** to change the
   priority for the next check.
5. Keep the app running and computer awake for scheduled work. A board check finds
   candidate links on a public page. Review each lead before adding it. Nightly checks
   start at midnight Pacific. A four-hour schedule runs from the last attempt.
   Use **Documents** to add revisions, change the check schedule or archive a job to stop reminders. Notifications are local to this computer.

## Limits of v1

Manually check the district site, latest addenda, dates and qualification documents
before acting. Board discovery can miss links, including those behind forms. Group
documents yourself, even when two opportunities share a number. Download and unpack
archives separately. Text extraction can miss diagrams, scans and tables. The app
does not perform OCR, contact districts, send messages to owners, pay or submit bids.
The review budget is time per packet. It cannot guarantee a complete read.
Qualification notes are available for comparison by the estimator. No rule certifies
eligibility. A changed section can reopen review even if only its wording changed.

## Live case checks

[Read the v1 evaluation and outstanding cases](v1-evaluation.md).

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
| Place | One change that may move who is responsible for work: put into the fixed words a rule is written in (which work, from whom, to whom, which trade, whether a trade is named). | small model |
| Route | Apply the company's rules to the changes placed. A rule in force routes the job once and cites itself; otherwise the estimator is asked. Run on every check, since rules can change when documents have not. | code |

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

## Decisions and rules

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
