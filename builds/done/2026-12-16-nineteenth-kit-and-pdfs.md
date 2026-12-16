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

## Build 2026-12-16

**Passed.**

- Version: 0.3.3 (no version guidance in the request, so patch + 1 from 0.3.2).
- Commit built: c12be26 = dfd2b66b5d8b64571b59301833d7a342e61d17a0 + "Set version to 0.3.3" (only `package.json` and `package-lock.json`). Branch `build/nineteenth-kit-and-pdfs`, pushed to the DGX. Main is not changed.
- Tests: `npm test` 169/169 passed.
- `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, origin=Developer ID Application: Robert Briski Jr (HYCS447GF3).
- `stapler validate`: app OK. .dmg has no ticket stapled (same as every earlier build).
- Quarantined copy of the .dmg mounted, app copied out: hardened runtime (flags=0x10000) and TeamIdentifier HYCS447GF3 on the app, temporal, node, opencode and codex. `codex --version` = 0.177.0. No `@openai` folder.
- **The worker runs in the installed app** (the request's special check): `Contents/Resources/app/dist/worker.mjs` is present, and in every one of the 8 launches of the quarantined copy the process `node .../dist/worker.mjs --engine-data=...` was running, with temporal and `opencode serve` alongside. One 980x780 window; no `auth.json`. I did not sign in and did not open or print any `auth.json`.
- **Quit test: 8 launches** (waits of 65 s, 25 s x5, 8 s, 45 s). Each time the app exited about 2 seconds after `terminate()`, nothing was left running, and no "database is not open" dialog appeared.
- Not checked: PDF reading (needs a sign-in and a real run).
- .dmg: `builds/out/sleep-on-it-0.3.3-arm64.dmg`, 407296980 bytes, sha256 113c6e21acee0661b219bb55ff5c5add2d4a2b109a24355ef06a903da11f444d (matches on the DGX). About 1.6 MB larger than 0.3.2 (unpdf).
- Filing note: the DGX checkout was on branch `bid-desk-packet` with uncommitted edits, so I filed this report on `main` through a temporary worktree and left that checkout alone. `main` is now one commit ahead of `bid-desk-packet`.
