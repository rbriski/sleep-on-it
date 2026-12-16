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
