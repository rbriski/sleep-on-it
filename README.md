# Sleep On It

Give it a question at night. Read the answer in the morning.

Sleep On It is a small desktop app that researches one question while you
sleep. It works through the night on your own ChatGPT account, survives your
laptop going to sleep, and leaves you three things in the morning:

- a report with its sources;
- a receipt of the night: steps taken, retries, sleeps survived, searches made;
- a short list of decisions it parked for you, each with the assumption it used
  in the meantime. Answer them and it finishes the report.

Status: early development. It runs from source on a Mac. An installable app can be
built (see [docs/packaging.md](docs/packaging.md)); there is no public download yet.

## How it works

The app bundles a local [Temporal](https://temporal.io) server, which keeps
track of every step so that a crash, a restart or a closed lid only pauses the
work. When ChatGPT's usage limit is reached, the run rests for twenty minutes
and carries on.

The model is reached through a bundled copy of
[OpenCode](https://opencode.ai), which signs in to your ChatGPT subscription in
your browser. There is no API key and nothing extra to buy. The app never sees
your password, and what it finds stays on your computer. See
[docs/architecture.md](docs/architecture.md).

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
15-minute nap or overnight (ready by 7am). Closing the window leaves a run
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
`npm run live-check` runs one real research step on your ChatGPT account, and
signs in first if it needs to.
