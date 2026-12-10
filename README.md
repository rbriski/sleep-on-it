# Sleep On It

Give it a question at night. Read the answer in the morning.

Sleep On It is a small desktop app that researches one question while you
sleep. You set a spend cap and a deadline. It works through the night on a
low-cost model, survives your laptop going to sleep, and leaves you three
things in the morning:

- a report with its sources;
- a receipt of the night: steps taken, retries, sleeps survived, what it cost;
- a short list of decisions it parked for you, each with the assumption it used
  in the meantime. Answer them and it finishes the report.

Status: early development. It runs from source on a Mac; there is no installer yet.

## How it works

The app bundles a local [Temporal](https://temporal.io) server, which keeps
track of every step so that a crash, a restart or a closed lid only pauses the
work. The model is reached through [OpenRouter](https://openrouter.ai) with
your own account, and everything else stays on your computer. See
[docs/architecture.md](docs/architecture.md).

## Run it

Requires Node 22.22.1 (see `.nvmrc`) and an [OpenRouter](https://openrouter.ai)
account with a few dollars of credit.

```sh
npm install
npm run fetch:temporal   # downloads the pinned Temporal binary into vendor/
npm run app
```

The app walks you through connecting OpenRouter in your browser. Then ask a
question, choose a 15-minute nap or overnight (ready by 7am), and set the most
it may spend. Closing the window leaves a run going; quitting the app pauses it
until the next launch. A closed laptop lid always puts the computer to sleep, so
the work continues when it wakes. [docs/mac-run.md](docs/mac-run.md) has a
first-run checklist.

## Develop

```sh
npm test                 # about a minute; starts a real local Temporal server
npm run check            # format and lint
npm run typecheck
npm run build            # builds the app into dist/
```

Tests never call OpenRouter. `npm run live-check` makes one real, paid research
call (a few cents) with the key in `OPENROUTER_API_KEY`.
