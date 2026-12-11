---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: ccf9b75066b9de5ef0f03bace2466313377547fa
---

# Release build with the quick stop and the decision fix

No packaging changes since the sixth build. Research changes only: stopping
takes effect at once, a decision changed after the deadline is researched, and
more contradictions are looked for. This is the build Bob should install.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (107 tests).
- The same checks as the sixth build.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-11

**Passed.** Built ccf9b75066b9de5ef0f03bace2466313377547fa, no fix branch, no packaging changes.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 107 of 107 pass.
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex in the copied-out app: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- `bin/codex --version`: `codex-cli 0.177.0`, 285257216 bytes. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json` in the profile.
- Windows: one on screen (980x780); four off-screen 1512x33 menu-bar-height strips owned by the app, as in the sixth build. One app registered with the Dock. Mission Control not opened.
- Quit with a normal application terminate: no processes left after 12 s.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 405704269 bytes, sha256 dd3e2397fe419cec032c6d62a76ece982ea534e85e475ee1f441dc523ca7a9cd
- Not tested: quick stop, the decision fix and the Sifter, which need a run and so a sign-in.
