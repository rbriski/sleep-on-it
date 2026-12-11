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
