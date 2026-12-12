---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: 0279249e7be1191f773c1dabf1f55a8565dde4a5
---

# Release build with the check after writing

No packaging changes. What the app writes is now checked passage by passage
against the claims it cites.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (132 tests; it now takes about three minutes).
- The same checks as the sixth build.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-11

**Passed.** Version: **0.1.3** (last build and main were 0.1.2; patch + 1, no `bump:` or `version:` in the request). Built from branch `build/eleventh-check-after-writing`, commit c4f916e ("Set version to 0.1.3"), which is 0279249e7be1191f773c1dabf1f55a8565dde4a5 (the commit this request names) plus a change to `package.json` and `package-lock.json` only. The branch is pushed here. **Main still says 0.1.2** until the branch is merged.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 132 of 132 pass.
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- App `CFBundleShortVersionString`: 0.1.3.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`. `bin/codex --version`: `codex-cli 0.177.0`. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json`. One window on screen (980x780), one Dock entry. Quit with a normal terminate: nothing left.
- .dmg: `builds/out/sleep-on-it-0.1.3-arm64.dmg`, 405711024 bytes, sha256 2cdc0d77b6c261d2d1fd756df400bfe30c1f8c2568f148ce2707b052ec1cd262. Older .dmg files left in place.
- Not tested: the check after writing, which needs a run and so a sign-in.
