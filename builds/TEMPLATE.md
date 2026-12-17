---
requested_by: <agent, machine, repo>
created: <YYYY-MM-DD>
commit: <full commit hash on main>
# mac (or leave the line out), windows, or both.
platform: mac
# Optional. Leave all three out for an ordinary build: the agent adds 1 to the patch number.
# bump: minor        (a feature people will notice: 0.1.7 -> 0.2.0)
# bump: major        (a break or a first real release: 0.2.3 -> 1.0.0)
# version: X.Y.Z     (an exact number; must be higher than the last build)
# Optional. Leave both out for an ordinary build that stays on the DGX.
# release: github    (publish the verified .dmg / -Setup.exe as a GitHub Release; only when Bob says to)
# notify: <agent>    (your herdr agent's name: the build agent tells it when the build is done)
---

# <one line: which app, what to build and why>

## Run
<the exact commands, in order. For Sleep On It:>
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. Mac: `npm run package:mac -- --release`
5. Windows: `npm run package:win`

<for windows or both, keep these three lines:>
Windows folder: release/win-unpacked
Windows launcher: Sleep On It.exe
Windows icon: build/icon.ico

## Passes when
<checks the agent runs after the build, each with the result that counts as a pass>

<Mac: do not name a .dmg to replace: the agent names the file with the version>

<Windows, the automatic checks:>
Windows validates the signatures and timestamps, installs under a standard
account, checks both shortcuts and the Settings entry, simulates an upgrade,
runs the main process for 30 seconds and uninstalls without deleting the
sample download. Record the installer size and SHA-256.

## For Bob to check by hand
<Windows only: what the automatic test cannot show, such as the window, sign-in and a run>

## Notes
<anything known to be missing or untested>
