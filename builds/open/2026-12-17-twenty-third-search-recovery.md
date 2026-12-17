---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-17
commit: 4251de90a6ce0a11a1c245045067f41a14cda8c4
platform: both
bump: minor
release: github
notify: sleep-on-it
---

# Sleep On It 0.5.0 for Mac and Windows

Build Sleep On It only. This version adds overnight follow-up searches after
an empty start, shows evidence gaps and simplifies the report screen.
The requested commit is on GitHub main.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. Mac: `npm run package:mac -- --release`
5. Windows: `npm run package:win`

Windows folder: release/win-unpacked
Windows launcher: Sleep On It.exe
Windows icon: build/icon.ico

## Passes when
- All 203 tests pass with fake models.
- Mac signature and notarization pass. Check the quarantined copy, verify the
  installed worker starts and quit at least six times without a dialog.
- Windows validates signatures and timestamps, installs under a standard
  account, checks both shortcuts and the Settings entry, simulates an upgrade,
  runs the main process for 30 seconds and uninstalls without deleting the
  sample download. Require PASS and exit zero.
- Deliver both versioned artifacts from the same version commit to builds/out/.
  Verify sizes and SHA-256. Report both and the verified GitHub release URL.
- Do not sign in or open any auth file.

## For Bob to check by hand
Follow docs/mac-run.md for the overnight market analysis. On Windows verify
interactive rendering, sign-in, a nap, quit and restart.

## Notes
Workflow 13 closes older in-flight runs on upgrade. The live Codex response
and overnight research quality need separate verification.
