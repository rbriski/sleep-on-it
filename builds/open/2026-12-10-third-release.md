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
