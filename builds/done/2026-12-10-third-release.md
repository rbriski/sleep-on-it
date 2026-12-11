---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-10
commit: 5aaf5b2cb58cede1088be03ada372c8012504b4d
---

# Release build with the work indicator, Dock progress and notifications

Your two packaging fixes are merged into main, so this builds from main with no
fix branch. It adds what landed after the last build: a work bar in the window,
progress and a badge on the Dock icon, and system notifications.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (64 tests).
- The same checks as `builds/done/2026-12-10-second-release.md`: exit 0 with
  notarization, `spctl` says `source=Notarized Developer ID`, the quarantined
  copy opens, the three child processes start and none is left after quitting.
- Launch the test copy with an empty `--user-data-dir`, as before.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size and sha256.

## Also find out
Last time the test copy showed "Signed in with ChatGPT" on an empty profile and
a new `auth.json` appeared. Before launching, record whether any of these
exist (names and dates only, never contents): `~/.codex/auth.json`,
`~/.local/share/opencode/auth.json`, `~/Library/Application Support/opencode`.
After launching, say whether the app again shows as signed in, and list the
files under `<user-data-dir>/data/opencode/data/` with their dates. Do not
open or print any `auth.json`.

## Build 2026-12-10

**Passed.** Built 5aaf5b2cb58cede1088be03ada372c8012504b4d from main, with no fix branch.

### Checks
- `npm ci`, `npm run fetch:temporal`: exit 0.
- `npm test`: 64 of 64 pass.
- `npm run package:mac -- --release`: exit 0, "notarization successful".
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID" (HYCS447GF3).
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected).
- App, temporal, node, opencode: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- Quarantined copy of the .dmg, app copied out and opened with an empty `--user-data-dir`: opened with no block; temporal, opencode and the worker running after 65 s; none left after quitting (SIGTERM).
- Installed size: 819 MB.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 292524078 bytes, sha256 d09d4ac1073a72e5bbf2fefc18d7820eb1588ffde10aafba3d1c59580a399966
- The work bar, Dock progress, badge and notifications were not exercised: they need a run, which needs a sign-in.

### The sign-in question
Before launch (names and dates only):
- `~/.codex/auth.json`: exists, Dec 1 11:14
- `~/.local/share/opencode/auth.json`: exists, May 1 17:09
- `~/Library/Application Support/opencode`: absent

All three were unchanged after the run.

**This time the app did not show as signed in.** The window showed "Sign in with ChatGPT". Files under `<user-data-dir>/data/opencode/data/`, launched 19:40:47:
- 19:41:10 `opencode/opencode.db`, `opencode.db-wal`, `opencode.db-shm`
- 19:41:11 `opencode/log/opencode.log`

No `auth.json`. So the two older credential files do not sign the app in by themselves. The likeliest explanation for last time is that someone used the sign-in button in the test window during its 65 seconds, but that is not confirmed.
