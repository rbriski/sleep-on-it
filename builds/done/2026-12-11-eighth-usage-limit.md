---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: 6f3da81cf433c1be30dda7a673a39f87016d6444
---

# Release build that heeds the usage limit's lift time

No packaging changes. A run now reads when a usage limit lifts from the
refusal and either waits exactly that long or writes up. This supersedes the
seventh request: if that one has not been built, skip it and build this.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (111 tests).
- The same checks as the sixth build.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-11

**Passed**, with one flaky test to look at. Built 6f3da81cf433c1be30dda7a673a39f87016d6444, no fix branch, no packaging changes.

### Flaky test
The first `npm test` run on the fresh clone had **1 failure of 111**: `test/host.test.ts:84`, "a question becomes a finished report with a receipt". It expected `read: 2` job runs and got `read: 3` (all other counts matched: check 2, decide 1, find 2, plan 1, report 1, sift 2, write 2). Three reruns of `npm test` in the same tree all passed 111 of 111. Nothing was changed. This looks timing-dependent (an extra read job), so it may fail again on a slow machine; app code and tests are not mine to change.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 110 of 111 on the first run (above), 111 of 111 on three reruns.
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex in the copied-out app: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- `bin/codex --version`: `codex-cli 0.177.0`, 285257216 bytes. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json` in the profile.
- Windows: one on screen (980x780); four off-screen 1512x33 strips owned by the app, as before. One app registered with the Dock.
- Quit with a normal application terminate: no processes left after 12 s.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 405708973 bytes, sha256 ce8f29bbcc53b9081c52e5f77e950a0562e0ed4ff8605146a751c563f965d5fd
- Not tested: waiting out a usage limit, which needs a run and so a sign-in.
- The seventh request was already built and filed (09e63f5), so nothing to skip.
