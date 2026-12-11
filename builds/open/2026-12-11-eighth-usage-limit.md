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
