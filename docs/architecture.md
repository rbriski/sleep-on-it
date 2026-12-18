# Architecture

How Sleep On It is put together and where new code goes.

## What the app is

An Electron desktop app that researches one question overnight. Electron's main
process starts three child processes and stops them on quit:

- the Temporal development server (a pinned `temporal` binary in `vendor/`),
  with its state saved to a file in the app's data folder;
- OpenCode (the pinned `opencode-ai` package), which holds the ChatGPT sign-in
  and talks to the model. It is shut in its own folder under the app's data and
  may do nothing but answer and read web pages it is given;
- the worker, a plain Node process that runs the research workflows and their
  activities. Each job is one short conversation with OpenCode over local HTTP,
  removed when the job ends.

Pages are read through the app's own browser. Many sites (hotels, airlines,
government pages) refuse anything that is not a real browser, so the shell
loads each page in a hidden window and takes the text a person would see. The
window is sandboxed in a throwaway session and can reach nothing in the app,
open nothing, download nothing and be granted nothing. The worker is a separate
process, so the host offers the reader to it on a local address with a token
(`kit/web/page-service.ts`). A refusal or security-check screen counts as no
page, and then, or when there is no browser (tests, `npm run live-run`), the
model fetches the page itself through OpenCode.

Writing is checked after the fact. `apps/sleep-on-it/research/passages.ts` cuts a section
into passages by code, each ending at the links it cites, so a passage can be
taken out again exactly. The Proofreader (one call per passage, the large
model, `npm run eval:proof` for its score) is shown the owner's question, the
passage and the supported claims of the cited pages. Unbacked passages go back
to the Writer once (`mend`), the section is checked again, and what still
fails is cut by code (`trim`). The report is written in three steps for the
same reason: `report` keeps what the model gave, each finding is proofread
(and rewritten once by `amend` if it fails), the short answer is proofread
against the findings left (and rewritten by `reanswer` if it fails), what
the owner asked to be handed is made from those findings and proofread
against them (`deliver`, once more if it fails), and `publish` lays out what
held up. Each writing is given the findings of the one before and carries
them forward; a finding carried word for word is not proofread again.

The account's allowance is watched. `kit/model/usage.ts` asks ChatGPT how
much of the current window is used (the address Codex's own status uses; it is
not a published interface, so no answer means no cap). The workflow reads it
before each round and each rewrite and ends the research once the run has used
its share. A usage limit that is hit anyway is waited out for as long as its
message says, or ends the research when it lifts after the deadline.

Web searches are the exception: the worker runs Codex (the pinned
`@openai/codex` package) once per search, because OpenCode's own search is a
free shared service that refuses heavy use. Codex is given only the short-lived
token from OpenCode's sign-in, never the one that renews it, so the owner signs
in once and the two cannot lock each other out.

## How a run works

A run is one parent workflow and one child workflow for each part of the
question. The parent plans the parts, starts the children, then finds the
decisions that are the owner's, writes the report around the children's
sections, and waits for the owner's answers. Each child searches, reads every
new page, checks every claim, asks what is still missing, and repeats for a
bounded number of rounds. Codex gets a JSON Schema for the list of pages.
A malformed reply fails the step and uses the normal retry policy. When the
first round adds no pages and another round is available, the gap finder
can propose up to three narrower searches. It sees the opening question
and all previous searches. A later round without a new supported claim
ends the part. A page that will not load is tried once more. Before
writing its section the child has a model name pairs of checked claims that
look contradictory, and each pair is compared with its two passages; confirmed
contradictions are recorded and must be stated in the section and the report.

Before planning, two jobs work from the question alone: what a full answer
should cover (the `matters` table) and what the owner asked to be handed
(`runs.asked_for`), and up to five questions for the owner
(kept with the decisions, in `parked`). The workflow waits up to ten minutes (five
for a nap) for a `begin` signal carrying the owner's answers; the host writes any
change to the matters before sending it. After each draft, one small job per
matter marks it settled, thin or missing against the findings, and the
widening looks below are sent to the unsettled ones first.

Overnight the parent then loops until the deadline: it adds a part for each
answer the owner might give to a decision, asks a model to read the findings
and name further parts, researches them as more children, and rewrites the
report. The Director sees which earlier parts produced supported claims
so it can revisit unanswered questions from another angle. Code alternates what the model is asked for: sides of the question not
yet covered, then what would found the findings better (depth on the
recommendation, rivals, what is missing, a second source). Three loops in a
row that add nothing end the night early. The report is laid out by code
(`apps/sleep-on-it/research/report.ts`): the model gives findings by topic and the pages
each rests on; code drops any page the run did not read, counts the separate
sites, and attaches the sections as supporting material.

Every job is one model call with no memory of any other, and its step ID names
its input (`read:<page>`, `check:<claim>`), so the same job cannot be issued
twice. Three task queues pace the work against the account's usage limit: one
for searches, one for the many small reading and checking jobs, one for
workflows and the larger model. `apps/sleep-on-it/research/policy.ts` records which model
does each job and the measurement behind it.

The app's own SQLite database is the record of every run: steps, the ledger of
sub-questions, pages, claims and sections, decisions, reports and the receipt.
Temporal's file only holds runs in flight and can be discarded between app
versions. Temporal documents its development server as not meant for
production, so nothing the owner needs to keep lives only there. A run started
by an older version of the workflow is closed when the app starts.

Only IDs and counts pass through Temporal; pages and claims stay in the app
database. The ChatGPT sign-in is kept by OpenCode in its own folder, and the
app never holds a password or a key.

## Shared clerks

Both apps use the Searcher in `kit/clerks/search.ts`. It requests structured
web results, filters unusable addresses and deduplicates pages. Each app
chooses the query and result limit.

Both apps call the Reader and Checker in `kit/clerks/quotes.ts`. The Reader
uses supplied text or a page fetched for that call, parses each claim once,
and checks whether the quote occurs on the page. A match cannot cut through
a word or number. The Checker accepts only an explicit boolean true for
support. Each app supplies its own prompts and model size. Bid Deck also
keeps each claim's site, event and time beside the passage that produced it.
Comparing documents and writing conclusions remain specific to each app.

## Layers

The code is in two parts. `kit/` is the foundation: Temporal, the model, web
pages, the record of runs and steps, and the wrapper every job runs in. It
knows nothing about research and never imports from an app
(`test/kit/kit.test.ts` holds it to that). `apps/sleep-on-it/` is this app: its
workflows, clerks, prompts, ledger and screens. `apps/bid-desk/` is a second
app on the same kit. Bid Deck has its own Electron shell, host, screens,
workflow and ledger. See
[apps/bid-desk/docs/how-it-is-built.md](../apps/bid-desk/docs/how-it-is-built.md).
The apps never import from each other (the same test holds them to that).
Tests are sorted the same way: `test/kit/`, `test/sleep-on-it/`,
`test/bid-desk/`.

<!-- structure:layers:begin -->
| Layer | Files | Owns | Must not |
| --- | --- | --- | --- |
| kit/engine | `kit/engine/engine.ts`, `kit/engine/lease.ts`, `kit/engine/ports.ts`, `kit/engine/process.ts` | Starting, supervising and stopping the Temporal server, the worker and any extra service processes; ports; the data folder. | Import from an app, or know anything about what an app does, the model or the screens. |
| kit/model | `kit/model/codex.ts`, `kit/model/model.ts`, `kit/model/opencode.ts`, `kit/model/usage.ts` | The model: OpenCode on a ChatGPT subscription for reading and thinking, and Codex on the same sign-in for web search. Starting them shut in their own folders, sign-in, and one request per job. | Import from an app, store anything or decide what a job is for. |
| kit/web | `kit/web/browser.ts`, `kit/web/page-service.ts`, `kit/web/pdf.ts` | Reading web pages: the page as the app's browser saw it, offered to the worker on a local address, and the text of a PDF. | Import from an app or Electron, or decide what is worth reading. |
| kit/runs | `kit/runs/runs.ts` | The record every app keeps: runs, each run's steps, questions set aside for the owner, and wakes. An app extends it with tables of its own. | Import from an app, or hold a table only one app needs. |
| kit/steps | `kit/steps/step.ts` | The wrapper every job runs in: saved under its step ID, never paid for twice, stopped when it keeps failing the same way, and a usage limit passed on with when it lifts. | Import from an app or know what any job is for. |
| kit/clerks | `kit/clerks/passages.ts`, `kit/clerks/quotes.ts`, `kit/clerks/search.ts` | Shared web search results, quoted claims, passage checks and splitting text for proofreading. | Import from an app or hold a prompt. |
| kit/files | `kit/files/files.ts` | Fetching a file as anyone signed out could and keeping it under what it contains, so an unchanged file is told from a new version. | Import from an app, sign in anywhere, or take a refusal to mean nothing is there. |
| kit/workflow | `kit/workflow/failures.ts`, `kit/workflow/patience.ts`, `kit/workflow/queues.ts` | What every app's workflow needs inside Temporal: the queues its work is spread over, and reading why a step failed and when a usage limit lifts. | Import from an app, or use anything Temporal's workflow sandbox forbids. |
| kit/stack | `kit/stack/stack.ts`, `kit/stack/worker.ts` | Starting what a run stands on (Temporal, the app's worker, the model, the page service) and telling the worker where each is. | Import from an app or decide what runs. |
| kit/desktop | `kit/desktop/reader-window.ts` | What an Electron app on the kit needs that is not particular to it: the hidden window that reads a page. | Import from an app. |
| sleep-on-it/shell | `apps/sleep-on-it/shell/locations.ts`, `apps/sleep-on-it/shell/main.ts`, `apps/sleep-on-it/shell/preload.ts` | The Electron window, preload and IPC registration. Wiring only. | Decide anything. No other layer imports Electron. |
| sleep-on-it/host | `apps/sleep-on-it/host/activity.ts`, `apps/sleep-on-it/host/host.ts`, `apps/sleep-on-it/host/protocol.ts`, `apps/sleep-on-it/host/roster.ts`, `apps/sleep-on-it/host/schedule.ts`, `apps/sleep-on-it/host/stages.ts` | Commands from the screens, the state sent back to them, and starting the engine with OpenCode as a service. | Import Electron or hold research logic. |
| sleep-on-it/research | `apps/sleep-on-it/research/activities.ts`, `apps/sleep-on-it/research/clerks.ts`, `apps/sleep-on-it/research/policy.ts`, `apps/sleep-on-it/research/prompts.ts`, `apps/sleep-on-it/research/report.ts`, `apps/sleep-on-it/research/types.ts`, `apps/sleep-on-it/research/worker.ts`, `apps/sleep-on-it/research/workflows.ts` | The research workflows, their activities (one small job each), the clerks, prompts, the policy of which model does which job, and the worker that runs them. | Talk to the model except through providers, or put what was found into Temporal history. |
| sleep-on-it/store | `apps/sleep-on-it/store/store.ts` | The app database: runs, steps, and the ledger of sub-questions, pages, claims and sections; decisions; reports. | Decide behaviour. |
| sleep-on-it/ui | `apps/sleep-on-it/ui/app.ts`, `apps/sleep-on-it/ui/clerks.ts`, `apps/sleep-on-it/ui/format.ts`, `apps/sleep-on-it/ui/graph.ts`, `apps/sleep-on-it/ui/markdown.ts` | The screens: rendering state and sending commands. | Decide what is allowed or call anything but the preload bridge. |
| bid-desk/shell | `apps/bid-desk/shell/main.ts`, `apps/bid-desk/shell/preload.ts` | Bid Deck window, local file dialogs, public page reader and IPC. | Make bid decisions or expose desktop APIs directly to the renderer. |
| bid-desk/host | `apps/bid-desk/host/demo.ts`, `apps/bid-desk/host/discovery.ts`, `apps/bid-desk/host/drafts.ts`, `apps/bid-desk/host/host.ts`, `apps/bid-desk/host/lighting.ts`, `apps/bid-desk/host/protocol.ts`, `apps/bid-desk/host/view.ts` | Bid Deck commands, discovery and draft lifecycle, scheduling, access and view state. | Import Electron or another app. |
| bid-desk/ui | `apps/bid-desk/ui/app.ts`, `apps/bid-desk/ui/brief.ts`, `apps/bid-desk/ui/decision.ts`, `apps/bid-desk/ui/forms.ts`, `apps/bid-desk/ui/handoff.ts`, `apps/bid-desk/ui/html.ts`, `apps/bid-desk/ui/icons.ts`, `apps/bid-desk/ui/response.ts`, `apps/bid-desk/ui/review.ts`, `apps/bid-desk/ui/stages.ts`, `apps/bid-desk/ui/workflow.ts`, `apps/bid-desk/ui/workspace.ts` | Bid Deck recommendations, decision prompts, workflow setup, supporting evidence and user commands. | Grant authority, read files or call anything outside the preload bridge. |
| bid-desk/desk | `apps/bid-desk/desk/activities.ts`, `apps/bid-desk/desk/analysis.ts`, `apps/bid-desk/desk/brief.ts`, `apps/bid-desk/desk/cases.ts`, `apps/bid-desk/desk/checklist.ts`, `apps/bid-desk/desk/deadlines.ts`, `apps/bid-desk/desk/decision.ts`, `apps/bid-desk/desk/desk.ts`, `apps/bid-desk/desk/discovery.ts`, `apps/bid-desk/desk/ledger.ts`, `apps/bid-desk/desk/policy.ts`, `apps/bid-desk/desk/portfolio.ts`, `apps/bid-desk/desk/profile.ts`, `apps/bid-desk/desk/prompts.ts`, `apps/bid-desk/desk/response.ts`, `apps/bid-desk/desk/types.ts`, `apps/bid-desk/desk/worker.ts`, `apps/bid-desk/desk/workflows.ts` | Business profiles, matching, packet evidence, specialist clerks, decision analysis, revisable responses, coverage checks and prior decisions. | Log in, pay, send a request or get round a gate. Let a model decide what counts as the same call, when a proposal opens or what a rule may do. Import from another app. |
<!-- structure:layers:end -->

Electron imports belong in `apps/sleep-on-it/shell/`, `apps/bid-desk/shell/`
and `kit/desktop/`. Everything else takes what it needs as arguments, so it
runs under `node --test` with fakes.

## Rules of thumb

1. No decisions in the shell. An `if` about product behaviour belongs in the host.
2. A job is saved under its step ID before it returns. A retried job returns the
   saved result, so nothing is paid for twice. Code, not a model, decides what
   runs next.
3. The worker runs on real Node, never inside Electron: Temporal supports
   nothing else.
4. Every code file belongs to a layer in `.structure.json`. Run
   `structure check` before calling work done.
