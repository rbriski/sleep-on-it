# Running it on the Mac

The app is built and tested on the DGX, which has no screen, no keychain and no
lid. These checks need the Mac. Work through them in order and note anything
that differs from what the step says to expect.

## Set up

```sh
git clone dgx:dev/sleep-on-it ~/dev/sleep-on-it
cd ~/dev/sleep-on-it
node --version           # must be 22.22.1; `nvm install` reads .nvmrc
npm install
npm run fetch:temporal   # downloads the Mac build of Temporal into vendor/
npm test
```

`npm test` takes about a minute. All 41 tests passing on the Mac confirms the
two things the DGX could not: Temporal's Mac binary starts, and the worker's
native module loads on Apple silicon.

## 1. Connect

```sh
npm run app
```

Expect the Connect screen. Click **Connect OpenRouter**. Your browser opens
OpenRouter with a spend limit of $10 filled in for the new key. Approve it and
the browser shows "You're connected". The app moves to the question screen and
its footer shows what is left on the limit.

macOS may ask once to let the app use the keychain; that is where the key is kept.

## 2. A nap

Ask a real question, leave **A nap** selected and the cap at $1. Expect:

- a night-sky screen with steps appearing as it works;
- within 15 minutes, a report with links, and the receipt;
- possibly one to three decisions to make. Pick an option that differs from
  what it assumed: it should do one more step and rewrite the report.

Compare the receipt's cost with the key's activity page on OpenRouter.

## 3. The lid

Start another nap. When two or three steps are done, close the lid for five
minutes, then open it. Expect the run to carry on, and the receipt to show
**Sleeps survived: 1** and probably a retry or two.

This is the check that matters most. Temporal's documentation describes
restarting its server, not suspending the computer under it.

## 4. A real night

Choose **Overnight**, set the cap you are comfortable with, and go to bed. On a
laptop, leave it plugged in. With the lid open the app keeps the Mac awake
while it works; with the lid closed it works whenever the Mac is awake.

## Worth knowing

- Closing the window leaves the run going. Quitting the app pauses it; it
  resumes the next time the app starts.
- Everything is in `~/Library/Application Support/Sleep On It/`. Deleting that
  folder resets the app.
- To try another model for a session: `SLEEP_ON_IT_MODEL=<openrouter id> npm run app`.
- `OPENROUTER_API_KEY=... npm run live-check -- <model> <model>` makes one real
  research call per model, for a few cents, and prints what each returned and
  what it cost.
