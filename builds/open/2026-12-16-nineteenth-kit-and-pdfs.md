---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-16
commit: dfd2b66b5d8b64571b59301833d7a342e61d17a0
---

# Release build: the code split into kit/ and apps/, and PDFs read

Since the eighteenth build (0.3.2):

- The source moved. The foundation is in `kit/` and the app in
  `apps/sleep-on-it/`; there is no `src/` any more. The build commands
  are the same. Nothing the owner sees should change, so this build is
  mostly a check that the installed app still starts its worker.
- PDFs are fetched and their text read (new dependency: unpdf 2.2.3,
  bundled into the worker by esbuild).

This is the build to hand to Bob.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (169 tests; about four minutes).
- The same checks as the sixth build. In particular the worker runs in the
  installed app: it is now built from `apps/sleep-on-it/research/worker.ts`.
- Quit: the fourteenth build's quit test, at least six times, no dialog.
- The `.dmg` is in `builds/out/` under its versioned name; give its size
  and sha256.
- Do not sign in, and do not open or print any `auth.json`.
