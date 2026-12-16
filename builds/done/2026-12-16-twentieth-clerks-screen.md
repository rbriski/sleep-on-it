---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-16
commit: bff381544f9564f18f09e4a9eeb90baa01c681f5
platform: mac
bump: minor
---

# Release build: the clerks shown in the app, and long runs that finish

Since the nineteenth build (0.3.3):

- **The clerks are on the screen.** The first screen has a closed section,
  "How the work gets done: meet the clerks". Every run has "Who did the
  work" between the graph and the step log. Each card names one clerk, its
  job, what it is given, what it hands back and who or what judges it.
- **A long run no longer fails when the report takes too long to rewrite.**
  The report job may take ten minutes, and a rewrite that still fails
  leaves the earlier report standing.
- The repository now also holds a second app, Bid Desk, under
  `apps/bid-desk/`. It is not packaged and nothing in this build should
  show it.

This is the build to hand to Bob.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (194 tests; about five minutes).
- The same checks as the sixth build, and the worker runs in the installed
  app as in the nineteenth.
- **The clerks section** (this build's special check, no sign-in needed):
  on the first screen, opening "How the work gets done: meet the clerks"
  shows 13 cards, the first headed "Briefer" and the last "Proofreader",
  each with "Given", "Hands back" and "Judged by". Say what you saw.
- Quit: the fourteenth build's quit test, at least six times, no dialog.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-16

**Passed, with one check done differently than written: the clerks section was checked in the built app's code, not on screen** (see below).

- Version: 0.4.0 (request said `bump: minor`; last build was 0.3.3).
- Commit built: 3278ae8 = bff381544f9564f18f09e4a9eeb90baa01c681f5 + "Set version to 0.4.0" (only `package.json` and `package-lock.json`). Branch `build/twentieth-clerks-screen`, pushed to the DGX. Main is not changed.
- Tests: `npm test` 194/194 passed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder. Nothing from `apps/bid-desk` is in the app.
- **The worker runs in the installed app:** in all 8 launches the process `node .../dist/worker.mjs --engine-data=...` ran with temporal and `opencode serve`. One 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing was left running, and no "database is not open" dialog appeared.
- **Clerks section (special check): not seen on screen.** A fresh profile opens on the sign-in screen: "Sleep On It / Give it a question at night... / Sign in with ChatGPT", with no other button and no `<details>` section. The section "How the work gets done: meet the clerks" belongs to the home screen that shows after sign-in (`apps/sleep-on-it/ui`: the home template holds `<details class="who"><summary>How the work gets done: meet the clerks</summary>`), so it cannot be reached without signing in, which I must not do. The request's note "no sign-in needed" does not hold for a fresh profile. What I did check, in the built app's code (`dist/main.cjs` and `dist/ui/app.js`): the list of clerks has 13 entries, in this order: Briefer, Planner, Searcher, Reader, Checker, Gap-finder, Sifter, Comparer, Writer, Coverer, Director, Decider, Proofreader. The first is "Briefer" and the last "Proofreader". Each of the 13 has `given`, `returns` and `checkedBy`, and the card template prints them as "Given", "Hands back" and "Judged by". The run screen has the "Who did the work" section. This shows the code is in the build; it does not show how the cards look. Bob can open the section after signing in.
- Not checked: the ten-minute report rewrite (needs a sign-in and a long run).
- .dmg: `builds/out/sleep-on-it-0.4.0-arm64.dmg`, 407307605 bytes, sha256 200afa0e2f98f5622a2fbca92b5ea32b652190b5825b04884fcc28ce1534cfaa (matches on the DGX).
