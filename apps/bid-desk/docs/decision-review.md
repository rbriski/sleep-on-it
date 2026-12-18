# Design review for multiple bid decisions

The screen has three jobs. Show what each clerk found, make a recommendation
a person can act on and show how their answer changes the response.

## What changed with more decisions

We compared three ways of navigating the same fictional bid with 1, 3, 12
and 30 decisions. Each version had the same six response sections. The tasks
were to find the last issue, identify the affected pages, answer the wiring
question and tell whether the estimate was ready.

| Approach | What the review showed |
| --- | --- |
| One decision at a time | The recommendation stays prominent. Getting to the last issue takes 11 advances at 12 and 29 at 30. |
| Links inside the draft | Easy to start with a page. One decision can apply to multiple pages, producing 25 links for 12 decisions and 57 for 30 in this fixture. |
| One list beside a recommendation | Each decision appears once. The selection can show its evidence, relevant clerks and pages together. A permanent list takes up too much space for one or two items. |

These are counts from the example layouts and scripted browser checks. We
did not measure completion times with contractors.

## The design in the source build

A second reviewer inspected the rendered screens before and after the
changes. The first pass caught a narrow report that pushed later clerks down
the page, duplicated findings, and a primary button that looked like a
recommended answer to an unresolved fact. The second pass caught repeated
question lists, early decision counts and offscreen clerks during the tour.

| View | What belongs here |
| --- | --- |
| Find bids | Listing pages read, match reasons, exceptions and handoff to document checks |
| Clerk list | Names, status and a short finding. Highlight the clerks involved in the selected decision. |
| Clerk report | Assignment, findings, original evidence, who receives the work and links to decisions or draft pages |
| Decision | Recommended course, opportunity, risk, what would reverse it and the facts to confirm. Unconfirmed answers carry equal visual weight. |
| Draft | Wording and numbers, open counts, edits, references and earlier versions. A link opens the responsible clerk’s findings. |
| Final review | Remaining checks, a link to the full review and the decision to pursue, watch or pass |

### How the layout adapts

- Show a single decision directly, two or three as named buttons and longer
  lists in a searchable index. These are display thresholds. They do not
  limit the number of decisions in a bid.
- Each page has its own open count. Select the count to see the linked
  recommendations, with blocking decisions first. The writer can finish a
  section while it is open. Editing becomes available when the check finishes.
  Confirmation appears beside the draft, leaving the next recommendation readable.
- With a narrow desktop window, the list goes above the recommendation. The
  clerks stay on the left and the draft moves to two columns. At 810
  pixels and below the clerk list runs horizontally and follows active work.

## Repeat the check

Use the [sample walkthrough](how-it-is-built.md#try-the-workflow). Check that
Find bids shows the listing pages, the matches and a posting still to review.
Start the walkthrough. The first step should show the listing and PDF before
the draft fills in. Confirm that no previous answers change.

Open the Scope clerk from the normal window and at the 860 × 600 minimum.
Check the links to both affected pages. Try the third decision first. When
the wiring choice changes the price, the crew question should still hold up
Pricing. Changing the site walk answer should affect Qualifications and
Submission while leaving the price alone.

In Theater lighting retrofit search for **Test records**, open **Scope**,
then switch to the other sections it affects. Answer this item first.
Scope and Submission should keep the previous details and add the new
instruction. The list should have eleven decisions. Answer through the
transition to three buttons, one recommendation and finally the overall
review. Revisit the last answer through **12 answered**.

The larger 30-item case is a generated stress test in
`test/bid-desk/workflow.test.ts` and `test/bid-desk/cases.test.ts`.
`test/bid-desk/handoffs.test.ts` covers discovery progress, separation of
evidence from copy, and the handoff to editable wording. The packaged worker
tests use local model fixtures and a real Temporal server.

## Release review with real packets

We repeated the review with saved states from live desktop checks. Actual
posting names, qualifications and price lines were longer than the examples.
The review found clipped text, clerk names split in the middle of a word,
and a disappearing blocker count as the list shrank. The layout now wraps
long values, keeps the clerk names together and shows how many decisions
block a commitment on both sides of the four-to-three transition.

The selected recommendation stays in view after an answer. Its status
names the sections being rechecked. Unrelated decisions keep their names
and choices. The clerk report explains what the specialist found. The
draft page shows the wording, evidence and any edits. An internal cost
reported by the Estimator needs a separate selling price before it can
appear as an offer.

### Independent review before 1.2.0

A separate UX reviewer followed the saved live cases. The March decision
had offered the buyer's hypothetical acceptance as an answer. The Analyst
now proposes actions within the bidder's control. Unreviewed outcomes,
blank prices and deferrals stay out of the shortcuts. If no choices remain,
the bidder can record a specific answer or move to the next decision.

During the supply bid the Writer briefly showed “Complete” after drafting
two sections. The clerk list now says “2 of 6 written” between batches,
and missing attachments have an explanatory label. Long questions wrap
within a two-line preview and appear once in the recommendation. A
**More decisions** button appears when the list overflows. The reviewer
cleared the release concerns in the revised screens. The review used
screenshots. Interactions and exports were checked separately.

In a browser at 1220, 860 and 390 pixels wide, we opened 48 clerk reports
and 18 draft pages per width. We checked source links, keyboard focus on
closing a report, reduced motion, and every count from 30 open decisions
through zero. The narrowest width tests wrapping below the desktop minimum.
The 30-decision sequence uses generated decisions. The live runs use
prepared fictional businesses and real public documents.
