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

## Build 2026-12-17

**Passed** (Mac and Windows). Version: **0.4.2** (no version guidance in the request, so patch + 1 from 0.4.1, the last build).

- Commit built: e3fb7af = 781b5b5c5b79861f31b55b5b1ec240036d7fe37a + "Set version to 0.4.2" (only `package.json` and `package-lock.json`). Branch `build/twenty-second-both-platforms`, pushed to the DGX. Main is not changed and still says 0.4.1 until you merge that branch. The version commit is not on GitHub; the release tag points at the requested commit 781b5b5, which is.
- Platform: both, one version commit. Node 22.22.1. `npm ci`, `npm run fetch:temporal`: exit 0. `npm test`: 200 of 200 pass.
- Nothing signed in; no `auth.json` opened or printed (none found in any test profile).

### Mac (arm64)
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- App `CFBundleShortVersionString`: 0.4.2. `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID (HYCS447GF3), also on the quarantined copy out of the mounted .dmg.
- `stapler validate`: app worked; .dmg "does not have a ticket stapled" (expected, as in earlier builds).
- App, temporal, node, opencode, codex: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`. `codex --version`: codex-cli 0.177.0. No `@openai` folder.
- Quarantined copy opened 8 times with an empty `--user-data-dir` (waits 65, 25 x5, 8, 45 s): each time 7 app processes, temporal, worker and opencode running, no `auth.json`; one window on screen (980x780); quit with a normal terminate, exited in 2 s each time, nothing left running, no dialog.
- .dmg: `builds/out/sleep-on-it-0.4.2-arm64.dmg`, 407282534 bytes, sha256 c10271f6d00b8efde5a3e824b61573e63b365a57c2c36ad725a5d239a7154833 (matches on the DGX).

### Windows (x64)
- `npm run package:win`: exit 0 (release/win-unpacked, `Sleep On It.exe`, `build/icon.ico`).
- Windows helper: PASS. Setup signature valid and timestamped; install OK (version 0.4.2, signed app and uninstaller, both shortcuts, Settings entry); upgrade simulation OK; main process running after 30 s under a standard account; uninstall preserved the sample download; test account and profile cleaned; VM deallocated.
- First helper try failed at "Uploading signed package to private storage" with an Azure CLI token-cache lock (`portalocker AlreadyLocked`), before the VM started, as in the twenty-first build. Retried once with no file changed; it passed.
- Installer: `builds/out/sleep-on-it-0.4.2-Setup.exe`, 360448240 bytes, sha256 02c620b282b2a0ed1b53ae1a2cae6c407611e05670918fa51f2b6d31174a6240 (Mac and DGX match).

### GitHub release
- https://github.com/rbriski/sleep-on-it/releases/tag/v0.4.2 (repo is public, so the release is public). Both files attached, sizes match the files. Marked latest.
- Earlier attempt in the same session to upload older builds was stopped on Bob's say-so; nothing but 0.4.2 is published for this repo.

### Not checked
- Windows process listing (temporal, node, opencode, codex running, and none left after close or uninstall): the helper reports only the main process.
- The clerks section on screen, the ten-minute report rewrite, the plan check and the larger Comparer on a real run (need a sign-in).
- All "For Bob to check by hand" items for Windows. SmartScreen, Windows 11 and Intel Macs.
