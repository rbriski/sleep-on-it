---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-14
commit: 47578af03000e34326f0127620e23d4fa0ff1f20
bump: minor
---

# Release build that asks first and works to a checklist of what to cover

No packaging changes. Before researching, the app now works out what a full
answer should cover and up to three questions for the owner, shows both, and
waits up to ten minutes overnight. It also includes the fix for the error
dialog on quit that the twelfth build found.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (146 tests; about three and a half minutes).
- The same checks as the sixth build.
- Quit: repeat the twelfth build's quit test at least six times. No
  "database is not open" dialog, and the app exits each time.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Notes
The opening step needs a sign-in, so it cannot be checked in the build. A
real run with it is under way on the DGX as this is filed; its result is not
known yet.
