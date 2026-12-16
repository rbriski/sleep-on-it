---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-16
commit: def59d80b5d6874459956e62b9b1f18a43d6caad
---

# Release build: answers in the owner's own words, and pages that are not there

Since the seventeenth build (0.3.1):

- Every question the app asks, before the start and in the morning, has a
  box for an answer typed in the owner's own words.
- The app's hidden browser reports what the site answered for a page. A
  page that is not there (404 or 410) is dropped without being read, and an
  address that gave two parts of the question nothing is not tried again.
- Wording in three prompts.

This is the build to hand to Bob.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (163 tests; about four minutes).
- The same checks as the sixth build.
- Quit: the fourteenth build's quit test, at least six times, no dialog.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.
