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

## Build 2026-12-14

**Passed.**

- Version: 0.2.2 (no version guidance in the request, so patch + 1 from 0.2.1).
- Commit built: c96b0cd = 85170925fd6d9d1b2f364682a4c932cdf728664d + "Set version to 0.2.2" (only `package.json` and `package-lock.json`). Branch `build/fifteenth-nap-waits`, pushed to the DGX. Main is not changed.
- Tests: `npm test` 147/147 passed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- Same checks as the sixth build: starts with a clean user-data folder; temporal, opencode and worker run; one 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing of the test copy was left, and no "database is not open" dialog appeared. (Bob's installed app in /Applications was running during the test; I did not touch it.)
- Not checked: the nap's "Before I start" wait; it needs a sign-in.
- .dmg: `builds/out/sleep-on-it-0.2.2-arm64.dmg`, 405731215 bytes, sha256 bbad49f65969920a1db723d5d4d5746c1e9645e6a285eb6f586b0621bb79fca3 (matches on the DGX).
