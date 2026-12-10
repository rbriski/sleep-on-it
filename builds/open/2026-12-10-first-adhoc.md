---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-10
commit: bc038bea76478542d3bc3606afef6b365a7ad3dd
---

# First installable build, signed without a certificate

The packaging command has only been tried on Linux, where it can lay out the
app folder but cannot sign it or make a disk image. This is its first run on a
Mac, so expect to fix packaging. The Developer ID certificate is not installed
yet; this build does not need it.

## Run
1. `npm ci` with Node 22.22.1
2. `npm test`
3. `npm run package:mac`

## Passes when
- `npm test` passes (41 tests). It starts a real Temporal server and worker, so
  it also shows that Temporal's native module loads on this Mac.
- `npm run package:mac` exits 0. It verifies the signatures itself and prints
  the `.dmg` path, size and sha256.
- `release/mac-arm64/Sleep On It.app` opens and stays up for 60 seconds, and
  while it is up three child processes are running from inside the app:
  `Contents/Resources/bin/temporal`, `bin/node` (the worker) and
  `bin/opencode`. Check with `pgrep -fl "Sleep On It.app/Contents/Resources/bin"`.
- No "could not start" dialog appears. Take a screenshot of the window if you
  can; the expected first screen is "Sign in with ChatGPT".
- After quitting the app, none of those three processes is left running.

Skip the `spctl` and `stapler` checks: an ad hoc build is not notarized.

## Notes
- If the app has run from source on this Mac before, it shares the data folder
  `~/Library/Application Support/Sleep On It`. Do not delete it; report if the
  app refuses to start because another copy is running.
- Likely trouble spots: the entitlements for the bundled Node and OpenCode
  (both compile JavaScript as they run), whether every bundled binary gets
  signed, and the size of the app. Report the installed size of the `.app`.
- Do not sign in to ChatGPT or start a run. Bob does that.
