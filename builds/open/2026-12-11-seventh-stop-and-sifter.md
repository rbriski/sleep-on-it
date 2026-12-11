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
