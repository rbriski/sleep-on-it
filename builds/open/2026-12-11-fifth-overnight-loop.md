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
