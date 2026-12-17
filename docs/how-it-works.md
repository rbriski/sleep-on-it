# How Sleep On It works

Sleep On It answers one question by researching it on the web for as long as
it is given: fifteen minutes for a nap, or until 6 in the morning. This page
describes the work as a workflow: what the jobs are, how they fan out and
merge, what code decides and what a model decides, and what Temporal does.

For the layers of the code and where each module lives, see
[architecture.md](architecture.md).

## The idea

The design follows three rules, taken from Steve Yegge's essay "The Counting
House":

1. **Each model call does one small job, with no memory of any other call.**
   It is given exactly what that job needs and nothing else.
2. **Code owns the process.** A model never decides what runs next. Where a
   model's judgment is needed (what is still missing, what to look into next),
   it returns a short list and code schedules the work.
3. **The model for each job is chosen by measurement.** A job goes to the
   smaller model only where a scored trial shows it is good enough.

The first version of this app broke the first two rules. It handed a model a
broad sub-question and let it search, read, judge and write in one go, and a
model then decided what to do next from prose summaries. A two-hour run spent
most of its time asking the same questions again. Nothing could be scored,
because no unit of work was small enough to have a right answer.

The roles below are this app's own. They were chosen by asking where an answer
can be checked: a quote is on the page or it is not; a claim is backed by its
quote or it is not.

## The jobs

Each job is one model call. The app calls the roles "clerks".

| Clerk | Given | Returns | Model |
| --- | --- | --- | --- |
| Planner | the question and what a full answer should cover | 4 to 10 parts to research separately, each saying which matters it takes up; code adds a part for any matter left out | large |
| Searcher | one part (or one search to make) | up to 8 page links | small, with web search |
| Reader | one page and one part | up to 8 claims, each with the exact quote it rests on | small |
| Checker | one claim and its quote | supported: yes or no | small |
| Gap-finder | one part and its supported claims | up to 3 new searches, or none | large |
| Sifter | one part's supported claims | up to 12 pairs that might contradict each other | large |
| Comparer | two claims from different pages | conflict, agree or unrelated, with a note | large |
| Writer | one part's supported claims and conflicts | that part's section, every fact cited | large |
| Decider | all sections | up to 3 choices only the owner can make, each with an assumption | large |
| Director | the report's findings and the parts so far | up to 6 new parts to research | large |
| Briefer | the question alone, before any research | what a full answer should cover (10 to 18 matters), what the owner asked to be handed, and up to 5 questions for the owner | large |
| Coverer | one matter and the findings | covered, thin or not covered | small |
| Writer (report) | all sections, decisions, conflicts | a short answer and up to 80 findings, as data; then what the owner asked to be handed, from the findings | large |
| Proofreader | one written passage and the claims of the pages it cites | backed, unbacked or no fact to check | large |

The app shows this table itself. "Meet the clerks" on the first screen, and "Who did
the work" under every report, list each clerk with what it is given, what it hands
back and who or what judges it; under a report each card also says how many jobs that
clerk did in the run and what came of them. The words come from `duties` in
`apps/sleep-on-it/research/policy.ts`.

The Writer also does three repair jobs when the Proofreader finds a fault:
it mends a section, amends a finding, rewrites the short answer, or makes
what the owner asked for once more.

Some work is done by code with no model at all:

- **Is the quote on the page?** A claim whose quote is not found in the page's
  text is dropped before the Checker sees it.
- **Cutting a section into passages** for the Proofreader, and cutting a
  passage back out.
- **Laying out the report.** The model returns findings as data. Code keeps
  only links to pages the run read, and counts how many separate sites back
  each finding.
- **Scheduling.** Which job runs next, how many at once, when to stop.

## The shape of a run

```
researchRun (parent workflow, one per question)
│
├─ Plan ─────────────────► 4–8 parts
│
├─ FAN OUT: a child workflow per part ─────────────────────┐
│                                                          │
│   partRun (child workflow)                               │
│   ├─ up to 3 rounds (1 for a nap):                       │
│   │    Search ─► page links                              │
│   │    FAN OUT: Read each page ─► claims with quotes     │
│   │             (a page that fails gets one more try)    │
│   │    FAN OUT: Check each claim ─► supported or not     │
│   │    stop if the round supported nothing new           │
│   │    Gap-finder ─► the next round's searches, or none  │
│   ├─ Sift ─► pairs that might clash                      │
│   ├─ FAN OUT: Compare each pair ─► conflicts recorded    │
│   ├─ Write this part's section                           │
│   └─ Proofread it (see "The check after writing")        │
│                                                          │
├─ MERGE: every child has written its section ◄────────────┘
├─ Decide ─► choices for the owner, each with an assumption
├─ Report 1: write, proofread, publish
│
├─ LOOP (overnight only) until a stop condition:
│    pass 2 only: a part for each answer the owner might give
│    Director ─► up to 6 new parts
│    FAN OUT: a child workflow per new part
│    Report rewritten from everything so far
│
├─ WAIT for the owner's decisions (a signal, up to 7 days)
├─ a decision that changed, not already worked out ─► a child each
├─ Final report (only if a decision changed)
└─ Finalize
```

### One part

A part is researched in rounds. In each round the Searcher's links are read in
parallel, and every claim the Reader returns is checked in parallel. A round
that supports no new claim ends the part's research: more of the same would
not help. Otherwise the Gap-finder is shown what has been established and
names what is still missing, and those searches are the next round.

When the rounds are over, the Sifter looks across the part's supported claims
for pairs that might contradict each other, and the Comparer judges each pair.
Comparing every claim with every other would be thousands of calls for a large
part; the Sifter is there to propose the few worth comparing.

Then the Writer writes the part's section from its supported claims and its
recorded conflicts, and the section is proofread.

### Before the research starts

Two jobs run side by side on the question alone. The Briefer names three to
five kinds of people who would see the question differently, lists what each
would want settled, and merges that into 10 to 18 matters. It says what the
owner asked to be handed (up to four things, each named by its form). It
also names up to five questions only the owner can answer, starting with the
plain facts the answer depends on. Each option it offers must be a complete
answer; the owner can pick one or type their own, here and in the morning, and
the Planner is told not to invent a specific (a place, a date, an amount) the
owner has not given. Both are optional: if either
fails, the run goes on without it.

The workflow then sets the run to "asking" and waits on a Temporal condition
for a `begin` signal, for at most ten minutes overnight and five for a nap. The owner can answer
any question, edit the list of matters and press start; the app writes those
to the record and sends the signal. With no signal the run starts on its own,
and unanswered questions become decisions for the morning, exactly like the
Decider's. The time a nap may wait is on top of its fifteen minutes.

The Planner is given the matters and the owner's answers, and its parts must
take up every matter between them.

### The overnight loop

A nap ends after the first report. A night goes on:

- **Pass 2** adds one part for each answer the owner might give to an open
  decision, other than the one assumed. If the owner picks that answer in the
  morning, the research is already done.
- **After every draft**, the Coverer holds each matter not yet covered
  against the findings: one small job per matter.
- **Every pass**, the Director reads the findings and names up to six new
  parts. Even passes widen: code hands it the matters the findings do not
  cover, missing ones before thin ones, and it writes a part for each. A
  matter is given up on after two looks. With none left, it is asked for
  sides of the question nobody listed. Odd passes deepen:
  something thin, a rival option, something missing, or a claim to confirm
  from a better source. Code chooses which, not the model.
- The new parts are researched as children, exactly like the first ones, and
  the report is written again from all sections. The findings grow with the
  research, up to 40, grouped by topic.

The loop stops when any of these is true:

- the time for research is up (15 minutes before 6am);
- the owner pressed stop;
- the run has used its share of the ChatGPT allowance;
- three passes in a row added nothing: the Director named no new part, or
  the new parts added no supported claim.

### Decisions

The Decider looks for choices that are the owner's to make: a preference, not
a fact that more research could settle. The run does not wait for them. It
goes ahead on a stated assumption, and the draft says what was assumed.

When the owner answers, a decision that matches the assumption changes
nothing. One that differs, and was not worked out overnight, becomes a new
part with thirty minutes of its own to research, and the final report is
written with it.

## Where work fans out and where it merges

| Fan-out | How | Merge |
| --- | --- | --- |
| Parts of the question | child workflows | all children finished; their sections are in the database |
| Pages in a round | parallel activities | claims saved as rows |
| Claims from those pages | parallel activities | each row marked supported or not |
| Pairs to compare | parallel activities | conflicts saved as rows |
| Passages of a section | parallel activities | each row given a verdict |
| Findings of the report | parallel activities | publishing leaves out what failed |

The merges are in the app's database, not in a model. No model is ever handed
"everything so far" to make sense of. The next job is given the rows it needs:
the Writer gets one part's supported claims, the Proofreader gets the claims
of the pages one passage cites.

This is also why what was found stays out of Temporal's history. Activities
pass ids and counts; the content is in SQLite.

## The check after writing

Writing is where a model is most likely to say more than it was given, so
everything written is checked.

**Sections.** Code cuts a section into passages, each ending at the group of
links it cites. One Proofreader call per passage is shown the owner's
question, the passage, and the supported claims of the pages it cites. (A
passage that cites nothing is held against the pages cited around it.)

- The owner's own facts are allowed: the checker sees the question.
- The Writer's advice is allowed: "the stronger option for this owner" is a
  judgment. A measurable claim dressed as one ("the fastest") is not.
- A passage found unbacked goes back to the Writer once, with the reason.
- The mended section is cut and checked again.
- What still fails is cut out by code.

**Findings.** Each finding at the top of the report is checked against the
pages it names. One that fails is rewritten once to what those pages say and
checked again. If it still fails it is left out.

**The short answer.** It cites nothing itself, so it is checked against the
findings that held up, and rewritten if it says more than they do.

**What you asked for.** After the findings and the short answer have been
checked, the Writer makes each thing the owner asked to be handed, in full,
from the findings that held up. It is checked against them, made once more
if it says something they do not, and left out if it still does.

**Carried findings.** Each writing of the report is given the findings of
the one before. It repeats those that still hold and adds to them, so the
findings grow through the night. A finding repeated word for word was
checked the first time and is not checked again.

If a check cannot be made, the passage is left as written and the run carries
on. The receipt counts what was caught.

## What Temporal does

The app bundles a Temporal dev server and runs one worker.

- **It remembers where the run is.** Close the lid, quit the app or lose the
  network, and the run resumes at the step it was on.
- **Child workflows.** One workflow per part keeps each history small (a night
  is thousands of jobs) and lets a part be called off on its own.
- **Three task queues set the pace.**

  | Queue | Work | At once |
  | --- | --- | --- |
  | main | large-model jobs | 3 |
  | small | reading, checking, comparing | 4 |
  | search | web searches | 2 |

- **Retries.** A failed job is tried again, up to 20 times, 5 seconds to a
  minute apart. A job that fails the same way four times is given up on, and
  the part carries on without it.
- **Heartbeats.** A job that stops reporting for 40 seconds (the computer
  slept, the worker died) is retried without waiting out its time limit.
- **Timers.** The deadline, the wait for the owner's decisions, and the wait
  when ChatGPT says when a usage limit lifts.
- **Signals.** "Stop" and "here is my decision". Stop cancels the jobs still
  waiting their turn at once; jobs under way finish and are kept.
- **Cancellation scopes.** A part's research runs inside one, so the deadline
  or a stop ends it cleanly and the part is still written up from what it has.

Two things Temporal does not do here:

- **It does not hold the results.** The database does. Each job is recorded
  there with an id made from its inputs, so a job that finished is never paid
  for twice, even if Temporal runs the activity again.
- **It does not survive an update on its own.** Each run records the version
  of the workflow that started it. A run from an older version is closed when
  the app starts, with the reason shown, in place of being left stuck.

## Limits the run keeps to

- **Time.** Research stops 15 minutes before the deadline (2 for a nap), and
  the rest is for writing.
- **The ChatGPT allowance.** The run asks ChatGPT how much of the account's
  allowance is used. It stops researching once it has used a fifth of it, or
  when nine tenths is gone whoever used it. A new question is not started
  above nine tenths.
- **A usage limit that is hit anyway.** The refusal says when the limit lifts.
  If that is before morning the run waits exactly that long. If not, it stops
  researching and writes up what it has.

In each case the owner is told why the run stopped early.

## Which model does which job, and why

Every row of `apps/sleep-on-it/research/policy.ts` records the evidence for its model. As
of 2026-12-11:

| Clerk | Model | Evidence |
| --- | --- | --- |
| Checker | small | 209 labelled pairs: wrong "supported" 1 time in 96; finds 95 of 101 good claims |
| Reader | small | 47 pages: 92% of its quotes were on the page (large: 100%); the rest are dropped by code |
| Searcher | small | two live searches returned 8 real pages each; not compared with the large model |
| Comparer | large | 364 labelled pairs (2026-12-16): large agrees with the label on 78%, small on 67%; large finds 35 of 37 real conflicts, small 29 |
| Planner | large | blind trial: large better in 4 of 5 |
| Gap-finder | large | blind trial: large better in 5 of 5 |
| Writer | large | blind trial: large better in 7 of 8; small stated more that nothing backed |
| Decider | large | blind trial: large better in 2 of 3 by a model, 3 of 3 by a person |
| Director | large | blind trial: large better in 2 of 3 |
| Sifter | large | same run: large's pairs led to 51 conflicts, small's to 33 |
| Proofreader | large | 101 labelled passages: caught 10 of 14, wrongly flagged 4 of 87; small flagged 9 |
| Briefer | large | one real question: named 18 matters, among them the weather and crowds a night had left thin; not tried on small |
| Coverer | small | 18 matters against a real report, twice per model: small and large agreed on 14 or 15 |

The blind trials gave both models the same job from stored runs, and a judge
that did not know which wrote which picked the better answer. A person then
judged eight of the pairs and picked the large model in all eight.

The scripts that produce these numbers:

| Command | Scores |
| --- | --- |
| `npm run eval` | the Checker, against `evals/checker.jsonl` |
| `npm run eval -- --bid-desk` | the same Checker with Bid Desk’s prompt and labelled bid examples in `evals/bid-checker.jsonl` |
| `npm run eval:collect` | the Reader, on saved pages |
| `npm run eval:compare -- <run> [small]` | the Sifter and Comparer, on a stored run |
| `npm run eval:comparer -- [small\|large]` | the Comparer, against `evals/comparer.jsonl` |
| `npm run eval:clerks` | the large-model jobs, on both models, for blind judging |
| `npm run eval:proof -- <folder>` | the Proofreader, on sections from `eval:clerks` |

## What is not yet measured

- The Searcher has never been compared with the large model, and whether the
  Reader's claims are as useful as the large model's is not scored.
- The Comparer still calls a conflict too readily: against 364 labelled pairs,
  35 of the large model's 74 conflicts are ones by the labels. The labels came
  from one model and are strict; some "false" conflicts are differences a reader
  would want to see. `npm run eval:comparer` reproduces the score.
- The Sifter's misses: how many real contradictions it never proposes.
- The Decider and Director rest on three cases each.
- The rewriting after a failed check has been tested only against stand-in
  models. In two real runs nothing needed rewriting.
- Everything above was measured on a Pro account and two questions. A Plus
  account has a five-hour allowance that a night will run into.
