---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: 7a0dc3b20fb9fae4b776f74f682b2a4d4b8536e1
---

# Release build with the stricter Checker

No packaging changes. The Checker's instructions changed, and a test stand-in
that caused one flaky failure on the eighth build is fixed.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (119 tests).
- The same checks as the sixth build.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-11

**Passed.** Version: **0.1.2** (last build was 0.1.1; patch + 1, no `bump:` or `version:` in the request). Built from branch `build/tenth-stricter-checker`, commit 67a60ba ("Set version to 0.1.2"), which is 7a0dc3b20fb9fae4b776f74f682b2a4d4b8536e1 (the commit this request names) plus a change to `package.json` and `package-lock.json` only. The branch is pushed here. **Main still says 0.1.0** until the branch is merged. Note `build/ninth-allowance-cap` (0.1.1) is also unmerged; both change the same version lines, so merge one, then set the other to 0.1.2 or take the higher.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 119 of 119 pass.
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- App `CFBundleShortVersionString`: 0.1.2.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`. `bin/codex --version`: `codex-cli 0.177.0`. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json`. One window on screen (980x780), one Dock entry. Quit with a normal terminate: nothing left.
- .dmg: `builds/out/sleep-on-it-0.1.2-arm64.dmg`, 405709828 bytes, sha256 538d1147a6ec406c60b04d9956cbeba3e942de88544e2fc126d0e5f70d8edfef. Older .dmg files left in place.
- Not tested: the stricter Checker, which needs a run and so a sign-in.
