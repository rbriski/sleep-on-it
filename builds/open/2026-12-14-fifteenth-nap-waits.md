---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-14
commit: 85170925fd6d9d1b2f364682a4c932cdf728664d
---

# Release build where a nap also waits for answers before it starts

Bob tried 0.2.1 with a nap: it asked its first questions and began at once,
with no way to answer. A nap now stops on the "Before I start" screen for up
to five minutes, as a night does for ten. One change in
`src/host/schedule.ts`, plus tests and docs. No packaging changes.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (147 tests; about four minutes).
- The same checks as the sixth build.
- Quit: the fourteenth build's quit test, at least six times, no dialog.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.
