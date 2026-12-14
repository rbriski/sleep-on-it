---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-14
commit: e704bea871a6281e0a38f9baf3efa513ee3333ec
version: 0.2.1
---

# Release build with two prompt wording fixes on top of the thirteenth

Supersedes `2026-12-14-thirteenth-ask-first.md` if that one has not been
built yet; if it has, this is the build to hand to Bob. The only change since
the thirteenth's commit is wording in two prompts. No packaging changes.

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
The opening step has passed an 80-minute real run on the DGX. Its screen
("Before I start") has not been seen in a real window, and the ten-minute
wait has not been sat through on a real run.
