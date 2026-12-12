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
