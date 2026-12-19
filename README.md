# Sleep On It

Give it a question at night. Read the answer in the morning.

Sleep On It is a small desktop app that researches one question while you
sleep. It works through the night on your own ChatGPT account, survives your
laptop going to sleep, and leaves you three things in the morning:

- a report in which every fact links to the page it came from;
- a receipt of the night: pages read, claims checked, contradictions found,
  retries, sleeps survived;
- a short list of decisions it parked for you, each with the assumption it used
  in the meantime. Answer them and it finishes the report.

[Download Sleep On It 0.5.0 for Mac or Windows](https://github.com/rbriski/sleep-on-it/releases/tag/v0.5.0).
See [packaging](docs/packaging.md) for the build process.

## Bid Deck

[Download Bid Deck 1.2.0 for Apple silicon or Windows x64](https://github.com/rbriski/sleep-on-it/releases/tag/bid-deck-v1.2.0).

Bid Deck checks public listings against a prepared business profile.
Follow the clerks from a match to the original documents and a growing
response. Each decision includes a recommendation, tradeoffs and evidence.
An answer sends the affected sections back for review. You decide whether
to pursue, watch or pass. The app never submits a bid.

The Searcher, Reader and Checker are shared with Sleep On It. Each app
keeps its own data. The exported draft includes internal notes and answers
that you should remove before sharing.

Run `npm run deck` after the setup below. A fresh workspace opens with
Northline Stage Works, a fictional California stage subcontractor. **Try a
sample bid** needs no account or file. Follow a match into a bid with one,
three or twelve decisions. Select a clerk for its findings, evidence and
next handoff. Open a draft section to read or edit the wording.

**Connect ChatGPT** to search public listings or check a PDF with Northline’s
profile. To use your own business, choose **Settings** → **Change profile**.
Bid Deck keeps your saved profile when you reopen the app.

[Setup and walkthrough](apps/bid-desk/docs/how-it-is-built.md) · [Example business profile](apps/bid-desk/docs/example-business.json) · [Live evaluation](apps/bid-desk/docs/v1.2-evaluation.md) · [Earlier 1.1.0 walkthrough](apps/bid-desk/docs/walkthrough/README.md)

## How it works

The app bundles a local [Temporal](https://temporal.io) server, which keeps
track of every step so that a crash, a restart or a closed lid only pauses the
work. When ChatGPT's usage limit is reached, the run rests for twenty minutes
and carries on.

The research is done as many small jobs, each one model call that remembers
nothing of the others: search for pages on one part of the question, read one
page and list what it says with the exact passage, check that one passage
really supports one claim, compare two claims that look contradictory. The app's own code, not a model, keeps the ledger of
pages and claims and decides what runs next, so no job is ever done twice. A
quote that is not on its page is thrown away by code. Which model does which
job is decided by measurement (`npm run eval`): the smaller model reads and
checks, the larger one plans and writes.

Before it researches anything, the app works out from the question alone what
a full answer should cover, as several kinds of people who know the subject
would see it, what you asked to be handed at the end (a plan, a comparison,
a shortlist), and up to five things worth asking you first. It shows you
these and waits (ten minutes overnight, five for a nap): you can answer by
picking an option or typing your own words, remove
what does not matter and add what it missed, then say go. If you have gone to
bed it starts on its own and keeps the questions for later. After every draft, each
item on that list is held against the findings and marked covered, thin or
not covered; the report's receipt says how many are covered.

Overnight, if the first search for part of the question returns no pages,
the app can try up to three narrower searches in the next round. For example,
a local market question might lead to separate searches for purchasing
records, establishment counts and competitors’ prices. When planning more
work, the app sees which earlier questions still have no supported claims.

The first overnight report is only the start. The app reads its own draft and
looks further, turn about in two ways. One look widens it: first whatever on
the list the findings do not cover yet, then sides of the question nobody
listed. The next
deepens it: the recommended answer in specifics, the alternatives it passed
over, what it could not confirm, a second source for anything resting on one.
It also researches every answer you might give to the decisions it left you.
After each look it rewrites the report, and repeats until 6am or until three
looks in a row add nothing. The report grows with the night: it opens with a
short answer, then what you asked for, made in full from the findings (a
schedule, a table, the steps). After that come up to 80 findings grouped by
topic, each stated plainly and showing the pages behind it and how many
separate sites agree; what could not be established is listed once, on its
own. Each rewrite keeps the earlier findings and adds to them. The research itself is attached
below as supporting material.

Open **Review decisions** above the draft to confirm or change the assumptions.
**Coverage** shows where the answer is still thin. **Research details** holds
the receipt, graph, research team and step log. A search job can run several
web searches. After at least three jobs, a warning appears if half or more
added no new pages, including failed jobs and repeats of pages already found
for the same part.

What is written is checked too. Each section is cut into passages, and each
passage is held against the checked claims of the pages it cites. A passage
that says more than they do is rewritten once and, if it still does not hold
up, taken out. A finding at the top of the report is checked against the
pages it names, rewritten once if they do not back it, and left out if they
still do not. The short answer is then checked against the findings that are
left, and rewritten if it says more than they do. What you asked for is
checked the same way, made once more if it fails and left out if it fails
again. The receipt counts what was
caught.

A question cannot use up your ChatGPT plan. The app asks ChatGPT how much of
your allowance is used; a run stops researching and writes up once it has used
a fifth of it, will not start when nine tenths is already gone, and tells you
when it stopped early for that reason. On a free account, which has enough
for roughly one short run a month, it warns you before you ask.

Pages are read in the app's own hidden browser window, as you would see them,
because many sites turn away anything else. Those pages are loaded from your
computer and your connection; no reading service sits in between. A PDF is
fetched and its text read out (up to the first 50,000 characters; a scanned
PDF with no text in it cannot be read). A page its
site says is not there is dropped without being read, and an address that has
given two parts of the question nothing is not tried again that night.

The model is reached through bundled copies of
[OpenCode](https://opencode.ai), which reads and thinks, and OpenAI's Codex,
which does the web searches. You sign in to your ChatGPT subscription once, in
your browser, and both use it. There is no API key and nothing extra to buy. The app never sees
your password, and what it finds stays on your computer. See
[docs/architecture.md](docs/architecture.md). The run as a workflow (the jobs, how
they fan out and merge, what Temporal does, which model does what and why) is
in [docs/how-it-works.md](docs/how-it-works.md).

## Run it

Requires Node 22.22.1 (see `.nvmrc`) and a ChatGPT account. A paid plan gets
the stronger model and higher limits; a free account is switched to a smaller
model automatically.

```sh
npm install
npm run fetch:temporal   # downloads the pinned Temporal binary into vendor/
npm run app
```

The app asks you to sign in with ChatGPT. Then ask a question and choose a
15-minute nap or overnight (ready by 6am). Closing the window leaves a run
going; quitting the app pauses it until the next launch. A closed laptop lid
always puts the computer to sleep, so the work continues when it wakes.
[docs/mac-run.md](docs/mac-run.md) has a first-run checklist.

## Develop

```sh
npm test                 # about a minute; starts a real local Temporal server
npm run check            # format and lint
npm run typecheck
npm run build            # builds the app into dist/
npm run package:mac      # on a Mac: the installable app, into release/
```

Tests never reach ChatGPT; a stand-in for OpenCode answers them.
`npm run live-check` runs one real planning step on your ChatGPT account, and
signs in first if it needs to. `npm run live-run` runs a whole 15-minute
question for real.
