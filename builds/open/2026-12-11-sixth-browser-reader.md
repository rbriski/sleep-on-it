---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-11
commit: 7253b0a5df895e86088a33591bc5bbfede8714a5
---

# Release build with the hidden browser reader and the new graph

Sorry for changing the fifth request under you; this one will not be edited
after filing. No packaging changes. New since 22a7ec2: web pages are read in a
hidden, sandboxed browser window (`src/shell/reader-window.ts`), offered to
the worker by a local service (`src/host/page-service.ts`), and the graph
draws one mark per part of the question.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (105 tests).
- The same checks as the fifth build.
- With the test copy open: no extra window appears on screen, in the Dock or
  in Mission Control, and the app quits cleanly. The reader cannot run without
  a sign-in, so say only what you could see.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size and sha256.
- Do not sign in, and do not open or print any `auth.json`.
