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

## Build 2026-12-14

**Passed the packaging checks, with one app defect found on quit (below).** Version: **0.1.4** (last build and main were 0.1.3; patch + 1, no `bump:` or `version:` in the request). Built from branch `build/twelfth-wider-and-deeper`, commit 26ec35d ("Set version to 0.1.4"), which is e9f4136c252d00caa8eae8eee55596a7c6e4182c (the commit this request names) plus a change to `package.json` and `package-lock.json` only. The branch is pushed here. **Main still says 0.1.3** until it is merged.

### Defect: an error dialog can stop the app quitting
- In the first of four quit tests the app did not exit. About 65 s after launch (sign-in screen, no run, empty profile) I sent a normal Quit (`NSRunningApplication.terminate()`). temporal, opencode and the worker exited, but the main process and three helpers stayed running for over a minute, and a second window appeared: **"A JavaScript error occurred in the main process. Uncaught Exception: Error: database is not open"**, with this stack (paths shortened): `#all (main.cjs:657)`, `Store.runs (main.cjs:677)`, `watch (main.cjs:21168)`, `Object.active (main.cjs:21302)`, `Timeout._onTimeout (main.cjs:21540)`. The dialog has an OK button. I killed that test copy.
- Three more quit tests (one alone, two at once) exited cleanly within 5 s with no dialog. So it is **intermittent, 1 of 4**, which fits a timer that polls the store firing just after the store closes on quit.
- Earlier builds (0.1.0 to 0.1.3) never showed this in the same check. This is app code (the polling `watch` and the store), so I did not touch it. Worth a look before anyone relies on an overnight run finishing and quitting cleanly.

### Checks
- `npm ci` (Node 22.22.1), `npm run fetch:temporal`: exit 0. `npm test`: 135 of 135 pass.
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- App `CFBundleShortVersionString`: 0.1.4.
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode, codex: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`. `bin/codex --version`: `codex-cli 0.177.0`. No `@openai` folder. Installed size 1.1 GB.
- Quarantined copy opened with an empty `--user-data-dir`: no block; temporal, opencode and the worker running after 65 s. No `auth.json`. One window on screen (980x780).
- Quit: see the defect above (clean in 3 of 4).
- .dmg: `builds/out/sleep-on-it-0.1.4-arm64.dmg`, 405714569 bytes, sha256 b5a45f2b30984f8956609b1ab215f2d3c9746b265eef0b274d709e1b27e5812f. Older .dmg files left in place.
- Not tested: the wider-and-deeper loop, which needs a run and so a sign-in. The Notes say no full overnight run has been made.
