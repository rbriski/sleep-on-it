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

## Develop

Requires Node 22.22.1 (see `.nvmrc`).

```sh
npm install
npm run fetch:temporal   # downloads the pinned Temporal binary into vendor/
npm test
npm run check            # format and lint
npm run typecheck
```
