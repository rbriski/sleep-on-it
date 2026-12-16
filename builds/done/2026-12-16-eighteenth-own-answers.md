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

## Build 2026-12-16

**Passed.**

- Version: 0.3.2 (no version guidance in the request, so patch + 1 from 0.3.1).
- Commit built: a85d430 = def59d80b5d6874459956e62b9b1f18a43d6caad + "Set version to 0.3.2" (only `package.json` and `package-lock.json`). Branch `build/eighteenth-own-answers`, pushed to the DGX. Main is not changed.
- First prompt of the day: the request had `commit: PENDING`, so I did not build it. I built after the commit was filled in.
- Tests: `npm test` 163/163 passed.
- Packaging: the first two tries failed on Apple network errors (`codesign`: "A timestamp was expected but was not found"; `notarytool history`: "The request timed out"). The third try passed with no change to any file.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- Same checks as the sixth build: starts with a clean user-data folder; temporal, opencode and worker run; one 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing was left running, and no "database is not open" dialog appeared.
- Not checked: the answer boxes and the dropped 404/410 pages; they need a sign-in and a real run.
- .dmg: `builds/out/sleep-on-it-0.3.2-arm64.dmg`, 405728798 bytes, sha256 866c2a3c23d89ff082cba77ec96d89dc713194c3a82954e07cf5837ca0b4221d (matches on the DGX).
