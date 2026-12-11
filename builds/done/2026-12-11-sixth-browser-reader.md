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

## Build 2026-12-11

**Passed.** Built 7253b0a5df895e86088a33591bc5bbfede8714a5, no fix branch, no packaging changes.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 105 of 105 pass.
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex in the copied-out app: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- `bin/codex --version`: `codex-cli 0.177.0`, 285257216 bytes. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. Window showed "Sign in with ChatGPT"; no `auth.json` in the profile.
- Extra windows: one window on screen (980x780, the app's own). The window list also had four off-screen 1512x33 strips owned by the app (menu-bar height, not on screen). One app registered with the Dock (one pid, type Foreground). Mission Control was not opened; this rests on the window list.
- Quit with a normal application terminate (`NSRunningApplication.terminate()`): no processes left after 12 s.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 405685793 bytes, sha256 e321ce3ebb24d0985c844a243000ca6cccc1b21b2efa2e7d2434f769627befda
- Not tested: the hidden reader window itself and a run. The reader is only created when a run reads a page, which needs a sign-in, so the window and Dock checks above are of the app at the sign-in screen.
