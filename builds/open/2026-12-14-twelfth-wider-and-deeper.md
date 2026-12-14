---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-14
commit: e9f4136c252d00caa8eae8eee55596a7c6e4182c
---

# Release build that keeps widening and deepening the report through the night

No packaging changes. An overnight run no longer stops on the first look that
adds nothing, its looks alternate between wider and deeper, and the report's
findings are grouped by topic.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (135 tests; about three minutes).
- The same checks as the sixth build.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.

## Notes
The new loop has passed its tests and its prompts were tried on a copy of a
real night's research, but no full overnight run has been made with it.
