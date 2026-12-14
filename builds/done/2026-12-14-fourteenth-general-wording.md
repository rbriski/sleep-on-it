---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-14
commit: e704bea871a6281e0a38f9baf3efa513ee3333ec
version: 0.2.1
---

# Release build with two prompt wording fixes on top of the thirteenth

Supersedes `2026-12-14-thirteenth-ask-first.md` if that one has not been
built yet; if it has, this is the build to hand to Bob. The only change since
the thirteenth's commit is wording in two prompts. No packaging changes.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (146 tests; about three and a half minutes).
- The same checks as the sixth build.
- Quit: repeat the twelfth build's quit test at least six times. No
  "database is not open" dialog, and the app exits each time.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Notes
The opening step has passed an 80-minute real run on the DGX. Its screen
("Before I start") has not been seen in a real window, and the ten-minute
wait has not been sat through on a real run.

## Build 2026-12-14

**Passed.**

- Version: 0.2.1 (the request's `version:`; main at that commit said 0.1.4).
- Commit built: 369fa7c = e704bea871a6281e0a38f9baf3efa513ee3333ec + "Set version to 0.2.1" (only `package.json` and `package-lock.json`). Branch `build/fourteenth-general-wording`, pushed to the DGX. Main is not changed.
- Tests: `npm test` 146/146 passed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- Same checks as the sixth build: starts with a clean user-data folder; temporal, opencode and worker run; one 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing was left running, and no "database is not open" dialog appeared.
- Not checked: the "Before I start" screen and the ten-minute wait; both need a sign-in.
- .dmg: `builds/out/sleep-on-it-0.2.1-arm64.dmg`, 405732866 bytes, sha256 9fde2d22c0470697c6eeab1da4f86b8ec740f55fc422dafc5f35ea5fbcc6ef9f (matches on the DGX).
- The thirteenth request was already built and filed as 0.2.0; 0.2.1 is the one to hand to Bob.
