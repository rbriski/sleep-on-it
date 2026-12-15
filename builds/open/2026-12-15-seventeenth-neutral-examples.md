---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-15
commit: b546593587b5e3b0afa030d40495e60fcf1e8f1a
---

# Release build with subject-neutral examples in one prompt

The only change since the sixteenth build (0.3.0) is wording in one prompt in
`src/research/prompts.ts`: three examples that named travel things now name
no subject. This is the build to hand to Bob.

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
