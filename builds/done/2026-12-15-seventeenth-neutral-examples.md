---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-15
commit: b546593587b5e3b0afa030d40495e60fcf1e8f1a
---

# Release build with subject-neutral examples in one prompt

The only change since the sixteenth build (0.3.0) is wording in one prompt in
`src/research/prompts.ts`: three examples that named travel things now name
no subject. This is the build to hand to Bob.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (155 tests; about four minutes).
- The same checks as the sixth build.
- Quit: the fourteenth build's quit test, at least six times, no dialog.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-15

**Passed.**

- Version: 0.3.1 (no version guidance in the request, so patch + 1 from 0.3.0).
- Commit built: 7849263 = b546593587b5e3b0afa030d40495e60fcf1e8f1a + "Set version to 0.3.1" (only `package.json` and `package-lock.json`). Branch `build/seventeenth-neutral-examples`, pushed to the DGX. Main is not changed.
- Tests: `npm test` 155/155 passed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- Same checks as the sixth build: starts with a clean user-data folder; temporal, opencode and worker run; one 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing of the test copy was left, and no "database is not open" dialog appeared. (Bob's installed app in /Applications was running during the test; I did not touch it.)
- .dmg: `builds/out/sleep-on-it-0.3.1-arm64.dmg`, 405732172 bytes, sha256 b2e569d239d5a47edfeb9fa5caa6a8aeecf8251fa2694c160fd61203592f3933 (matches on the DGX).
