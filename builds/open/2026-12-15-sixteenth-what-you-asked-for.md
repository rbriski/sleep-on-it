---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-15
commit: 4d54bb14d67141f0e0b09394af8e19e775052185
bump: minor
---

# Release build that makes what the owner asked for and writes plain findings

After Bob's second full night: the report now includes what he asked to be
handed (made from the checked findings), findings carry over between drafts
and are stated without hedges, the coverage check is stricter, and up to five
questions are asked first. Changes are in research, store, host and ui; one
new column (`runs.asked_for`) added by the usual upgrade. No packaging changes.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (155 tests; about four minutes).
- The same checks as the sixth build.
- Quit: the fourteenth build's quit test, at least six times, no dialog.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.
