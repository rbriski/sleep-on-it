---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-16
commit: 781b5b5c5b79861f31b55b5b1ec240036d7fe37a
platform: both
release: github
notify: sleep-on-it
---

# Sleep On It for Mac and Windows, on one version

Sleep On It only. Bid Desk (`apps/bid-desk/`) is not packaged and nothing in
this build should show it.

Bob wants Mac and Windows on the same version, and every build that passes
published on GitHub. The last Mac build is 0.4.0 and the last Windows build
is 0.4.1, from different code. This builds both from one version commit
(an ordinary patch bump, so 0.4.2).

Since the Mac 0.4.0 build the code has: a check that the research plan takes
up every matter the question raised; the Comparer on the larger model; and
the Windows work. Since the Windows 0.4.1 build nothing in the app has
changed: only `builds/` documents and the version.

The commit above is on GitHub `main`.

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
- `npm test` passes (200 tests; about five minutes).
- **Mac:** the same checks as the twentieth build: signature, notarization,
  the quarantined copy, the worker running in the installed app, and the quit
  test at least six times with no dialog. The `.dmg` is in `builds/out/`
  under its versioned name; give its size and sha256.
- **Windows:** the same checks as the twenty-first build. Windows validates
  the signatures and timestamps, installs under a standard account, checks
  both shortcuts and the Settings entry, simulates an upgrade, runs the main
  process for 30 seconds and uninstalls without deleting the sample download.
  Record the installer size and SHA-256.
- Both files carry the same version.
- Do not sign in, and do not open or print any `auth.json`.

## For Bob to check by hand
Windows, as in the twenty-first request and still not done: the window opens
with no menu bar and "Sign in with ChatGPT" comes back signed in; a
nap-length question runs to a report; quitting leaves no `temporal`,
`node`, `opencode` or `codex` in Task Manager; the app opens again after
being ended from Task Manager.

## Notes
- Not checked in any build: the clerks section on screen (it shows after
  sign-in), the ten-minute report rewrite, the plan check and the larger
  Comparer on a real run.
- The Windows folder is about 1.4 GB unpacked, 470 MB of it Codex's own
  folder, kept whole.
