---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-15
commit: 4d54bb14d67141f0e0b09394af8e19e775052185
bump: minor
---

# Release build that makes what the owner asked for and writes plain findings

After Bob's second full night: the report now includes what he asked to be
handed (made from the checked findings), findings carry over between drafts
and are stated without hedges, the coverage check is stricter, and up to five
questions are asked first. Changes are in research, store, host and ui; one
new column (`runs.asked_for`) added by the usual upgrade. No packaging changes.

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

- Version: 0.3.0 (request said `bump: minor`; last build was 0.2.2).
- Commit built: e550912 = 4d54bb14d67141f0e0b09394af8e19e775052185 + "Set version to 0.3.0" (only `package.json` and `package-lock.json`). Branch `build/sixteenth-what-you-asked-for`, pushed to the DGX. Main is not changed.
- Tests: `npm test` 155/155 passed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- Same checks as the sixth build: starts with a clean user-data folder; temporal, opencode and worker run; one 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing of the test copy was left, and no "database is not open" dialog appeared. (Bob's installed app in /Applications was running during the test; I did not touch it.)
- Not checked: the new report, carried-over findings and up-to-five questions; they need a sign-in and a real run.
- .dmg: `builds/out/sleep-on-it-0.3.0-arm64.dmg`, 405726967 bytes, sha256 3788912168b866564954761227632744ef20bf654bda8dcb63e82bcf951009e0 (matches on the DGX).
