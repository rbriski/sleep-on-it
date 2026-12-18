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

- Keep the clerk sequence and section previews in place. Each specialist
  has its own finding and handoff. Select a decision to highlight every
  clerk and section it affects.
- Show one recommendation with the opportunity, risk and reason to change
  course. Put source passages and alternatives one step deeper.
- Show a single decision directly, two or three as named buttons and longer
  lists in a searchable index. These are display thresholds. They do not
  limit the number of decisions in a bid.
- Each page has its own open count. Select the count to see the linked
  recommendations, with blocking decisions first. Open the page for full text,
  findings, sources, preserved edits and earlier versions. Confirmation appears
  beside the draft, leaving the next recommendation readable.
- With a narrow desktop window, the list goes above the recommendation. The
  clerks stay on the left and the draft moves to two columns.

## Repeat the check

Use the [sample walkthrough](how-it-is-built.md#try-the-workflow). Check the
normal window and the 860 × 600 minimum. Try the third decision first. When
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
`test/bid-desk/workflow.test.ts` and `test/bid-desk/cases.test.ts`. The
packaged worker tests use local model fixtures and a real Temporal server.
