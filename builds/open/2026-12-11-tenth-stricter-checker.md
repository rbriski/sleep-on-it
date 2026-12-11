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
