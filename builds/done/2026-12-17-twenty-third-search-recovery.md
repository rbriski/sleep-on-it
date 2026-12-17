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

## Build 2026-12-17

**Passed** (Mac and Windows). Version: **0.5.0** (request said `bump: minor`; last build was 0.4.2).

- Commit built: a9da795 = 4251de90a6ce0a11a1c245045067f41a14cda8c4 + "Set version to 0.5.0" (only `package.json` and `package-lock.json`). Branch `build/twenty-third-search-recovery`, pushed to the DGX. Main is not changed and still says 0.4.2 until you merge that branch. The version commit is not on GitHub; the release tag points at the requested commit 4251de9, which is.
- Platform: both, one version commit. Node 22.22.1. `npm ci`, `npm run fetch:temporal`: exit 0. `npm test`: 203 of 203 pass.
- No sign-in; no `auth.json` opened or printed (none found in any test profile).

### Mac (arm64)
- `npm run package:mac -- --release`: exit 0, signed and notarized.
- App `CFBundleShortVersionString`: 0.5.0. `codesign --verify --deep --strict`: valid on disk, satisfies its Designated Requirement.
- `spctl --assess --type execute -vv`: accepted, source=Notarized Developer ID, also on the quarantined copy out of the mounted .dmg.
- `stapler validate`: app worked; .dmg "does not have a ticket stapled" (expected).
- App, temporal, node, opencode, codex: `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`. `codex --version`: codex-cli 0.177.0. No `@openai` folder.
- Quarantined copy opened 8 times with an empty `--user-data-dir` (waits 65, 25 x5, 8, 45 s): each time 7 app processes, temporal, worker and opencode running, no `auth.json`; one window on screen (980x780); quit with a normal terminate, exited in 2 s each time, no dialog, none of the test copy's processes left. One `temporal` seen after each run was Bob's installed app in /Applications, left alone.
- .dmg: `builds/out/sleep-on-it-0.5.0-arm64.dmg`, 407266971 bytes, sha256 60c203c916b0d020ffc9456d4444b278ff5d79dd531cbb903ed7d4456d003a62 (matches on the DGX).

### Windows (x64)
- `npm run package:win`: exit 0.
- Windows helper: PASS, exit 0. Setup signature valid and timestamped; install OK (version 0.5.0, signed app and uninstaller, both shortcuts, Settings entry); upgrade simulation OK; main process running after 30 s under a standard account; uninstall preserved the sample download; test account and profile cleaned; VM deallocated.
- The first helper try failed at "Uploading signed package to private storage" with an Azure CLI token-cache lock (`portalocker AlreadyLocked`) before the VM started; the same happened on the first try of the twenty-first and twenty-second builds. Retried once with no file changed; it passed.
- Installer: `builds/out/sleep-on-it-0.5.0-Setup.exe`, 360520864 bytes, sha256 baf5860861757a4905758c3447680db619392c8d35b374a679ab34f4c145f4f2 (Mac and DGX match).

### GitHub release
- https://github.com/rbriski/sleep-on-it/releases/tag/v0.5.0 (repo is public, so the release is public). Both files attached, sizes match the files. Marked latest.

### Not checked
- `docs/mac-run.md` overnight market analysis, the live Codex response and overnight research quality (need a sign-in). Workflow 13 closing older in-flight runs on upgrade.
- Windows process listing (temporal, node, opencode, codex running, and none left after close or uninstall): the helper reports only the main process. All Windows by-hand items, SmartScreen, Windows 11, Intel Macs.
