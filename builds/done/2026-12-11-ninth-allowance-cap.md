---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: b851491c5811c70d0d034b2da04f00eed36126d8
---

# Release build with the allowance cap and the free-account warning

No packaging changes. A run now keeps to a share of the ChatGPT allowance,
warns on a free account, and tells the owner when it stopped early.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (119 tests).
- The same checks as the sixth build.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-11

**Passed.** Built b851491c5811c70d0d034b2da04f00eed36126d8, no fix branch, no packaging changes.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 119 of 119 pass (first run).
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex in the copied-out app: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- `bin/codex --version`: `codex-cli 0.177.0`, 285257216 bytes. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json` in the profile.
- Windows: one on screen (980x780); four off-screen 1512x33 strips owned by the app, as before. One app registered with the Dock.
- Quit with a normal application terminate: no processes left after 12 s.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 405711027 bytes, sha256 e15bba2123f8ad58850459bdddb1e08a9af0aa82f0139214cfd0d5fa1b74233b
- Not tested: the allowance cap, the free-account warning and the early-stop notice, which need a run and so a sign-in.

## Build 2026-12-11, rebuilt as version 0.1.1

**Passed.** Bob asked for the ninth build again with a patch version bump. Version: **0.1.1** (was 0.1.0). Built from branch `build/ninth-allowance-cap`, commit 94d29f6 ("Set version to 0.1.1"), which is b851491c5811c70d0d034b2da04f00eed36126d8 plus a change to `package.json` and `package-lock.json` only (`version` 0.1.0 to 0.1.1). The branch is pushed here. **Main still says 0.1.0** until the branch is merged. Main has newer commits than b851491 (for example the test-stand-in fix), which this build does not include.

### Checks
- `npm ci` (Node 22.22.1), `npm test`: 119 of 119 pass.
- `npm run package:mac -- --release`: the first two tries failed on network errors reaching Apple (`codesign`: "A timestamp was expected but was not found"; `notarytool history`: "The request timed out"). Apple's hosts answered normally right after, and no file was changed. The third try passed, "Signed and notarized".
- App `CFBundleShortVersionString`: 0.1.1.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`. `bin/codex --version`: `codex-cli 0.177.0`. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json`. One window on screen (980x780), one Dock entry. Quit with a normal terminate: nothing left.
- .dmg: `builds/out/sleep-on-it-0.1.1-arm64.dmg`, 405707953 bytes, sha256 5b7cb5ff3bb14e16c32ca830dbd254b9ed28fe0ebd2fd584b512abb3481d5e37. The older `sleep-on-it-0.1.0-arm64.dmg` (the ninth build, e15bba21...) is left in place.
- Not tested: a run, which needs a sign-in.
