---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-14
commit: 47578af03000e34326f0127620e23d4fa0ff1f20
bump: minor
---

# Release build that asks first and works to a checklist of what to cover

No packaging changes. Before researching, the app now works out what a full
answer should cover and up to three questions for the owner, shows both, and
waits up to ten minutes overnight. It also includes the fix for the error
dialog on quit that the twelfth build found.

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
The opening step needs a sign-in, so it cannot be checked in the build. A
real run with it is under way on the DGX as this is filed; its result is not
known yet.

## Build 2026-12-14

**Passed.**

- Version: 0.2.0 (request said `bump: minor`; last build was 0.1.4)
- Commit built: 57333b4 = 47578af03000e34326f0127620e23d4fa0ff1f20 + "Set version to 0.2.0" (only `package.json` and `package-lock.json`). Branch `build/thirteenth-ask-first`, pushed to the DGX. Main still says 0.1.4 until you merge it.
- Tests: `npm test` 146/146 passed.
- Delay: the first try stopped at notarization because the `notary` keychain profile was missing on the Mac. Bob restored it; nothing else changed and no fix was needed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK ("The validate action worked!"). .dmg has no ticket stapled (as in every earlier build; the app inside is stapled).
- Quarantined copy of the .dmg mounted and the app copied out: signed with hardened runtime (flags=0x10000), TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- Same checks as the sixth build: app starts with a clean user-data folder; temporal, opencode and worker processes run; one 980x780 window; no `auth.json` created. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time `terminate()` closed the app in about 2 seconds, with no helper, temporal, opencode or worker left behind and no "database is not open" dialog. The twelfth build failed this once in four.
- Not checked: the new ask-first opening step needs a sign-in.
- .dmg: `builds/out/sleep-on-it-0.2.0-arm64.dmg`, 405729727 bytes, sha256 9ea587f3b5d28def31bb281544ed68135b40102a75e6c39a8c27a8d9317c803b (matches on the DGX).
