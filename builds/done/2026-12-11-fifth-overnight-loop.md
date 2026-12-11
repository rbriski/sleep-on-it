---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: 22a7ec2079ee3c429426825d1c75d0ed3bdc3d2f
---

# Release build with the overnight loop, findings-first report and the Comparer

No packaging changes since the fourth build. The research flow changed: an
overnight run now keeps researching and rewriting its report until 6am, the
report opens with short findings, and contradictions between sources are
looked for.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (96 tests).
- The same checks as `builds/done/2026-12-10-fourth-small-jobs.md`, including
  `bin/codex --version` printing 0.177.0 from the copied-out app.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Build 2026-12-11

**Passed.** Built 00673b43ea080bc270359d3138ff1a83d4fbd3eb from main, no fix branch, nothing needed changing.

### Checks
- `npm ci`, `npm run fetch:temporal`: exit 0. `npm test`: 95 of 95 pass.
- `npm run package:mac -- --release`: exit 0, "notarization successful".
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex in the copied-out app: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- `bin/codex --version` from the copied-out app: `codex-cli 0.177.0`. No `@openai` folder in the app.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s; none left after quitting (SIGTERM). Window showed "Sign in with ChatGPT"; no `auth.json` in the profile.
- Installed size: 1.1 GB. `bin/codex`: 285257216 bytes.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 405700643 bytes, sha256 ca5249d6c5ec351759c0fca2ad472f21fa75a6cd9816c2e4a1a263c2ec002992
- Not tested: a run (overnight loop, findings-first report, Comparer), which needs a sign-in.

## Build 2026-12-11, correction

**Passed**, built 22a7ec2079ee3c429426825d1c75d0ed3bdc3d2f, the commit this request names. **The section above is superseded:** it built 00673b4. The request was changed to 22a7ec2 (in 8808ab0) while that build ran, and the build agent did not reread it before filing.

### Checks
- `npm ci`, `npm run fetch:temporal`: exit 0. `npm test`: 96 of 96 pass.
- `npm run package:mac -- --release`: exit 0, "notarization successful".
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex in the copied-out app: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- `bin/codex --version` from the copied-out app: `codex-cli 0.177.0`. No `@openai` folder in the app.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s; none left after quitting (SIGTERM). Window showed "Sign in with ChatGPT"; no `auth.json` in the profile.
- Installed size: 1.1 GB. `bin/codex`: 285257216 bytes.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 405696717 bytes, sha256 fcd7f954043c19d1d5bd48b30e6726370bd2e416c12032dc173581b661c2d652
- Not tested: a run, which needs a sign-in.
