---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-16
commit: af31e1bc54a7b593ce74f4708f51635ba7d36bd7
platform: windows
---

# First Windows build of Sleep On It

Sleep On It only. Bid Desk (`apps/bid-desk/`) is not packaged and nothing in
this build should show it. Bob said go on 2026-12-16.

The code is the twentieth build's (0.4.0) plus two changes to the research
(the plan is checked against the question's matters; the Comparer uses the
larger model) and the Windows work: `npm run package:win`, the Windows tools,
and process handling for Windows. An ordinary patch bump is right.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:win` on the Mac

Windows folder: release/win-unpacked
Windows launcher: Sleep On It.exe
Windows icon: build/icon.ico

## Passes when
- `npm test` passes (200 tests; about five minutes).
- `npm run package:win` ends with "Windows folder:" and "Windows launcher:"
  lines. It checks its own output and fails if a tool, the launcher or
  Temporal's Windows native module is missing.
- Windows validates the signatures and timestamps, installs under a standard
  account, checks both shortcuts and the Settings entry, simulates an upgrade,
  runs the main process for 30 seconds and uninstalls without deleting the
  sample download. Record the installer size and SHA-256.
- Do not sign in, and do not open or print any `auth.json`.

If they cost nothing extra during the 30-second run, please also say:
- whether `temporal.exe`, `node.exe` (running `dist\worker.mjs`) and
  `opencode.exe` were running beside the main process;
- whether any of them, or `codex.exe`, was still running after the app was
  closed or uninstalled.
If either is awkward, skip it and say so. Do not keep the machine up for it.

## For Bob to check by hand
The automatic test shows no window. Still unknown on Windows:
- the window opens, with no menu bar, and "Sign in with ChatGPT" hands off to
  the browser and comes back signed in;
- a nap-length question runs to a report (OpenCode keeping its files in the
  app's own folder; Codex web search);
- quitting leaves no `temporal`, `node`, `opencode` or `codex` in Task Manager;
- opening the app again after it was ended from Task Manager works (the
  leftover-process check uses PowerShell).

## Notes
- Nothing in this repo has run on Windows. The folder was built and inspected
  on the DGX (Linux) only: five x64 programs, the icon embedded in the
  launcher, only `x86_64-pc-windows-msvc` of Temporal's native module.
- Nothing needs compiling on Windows: Temporal, Node, OpenCode, Codex and
  Temporal's native module are all published prebuilt for win32-x64.
  `scripts/fetch-win.mjs` downloads the four tools and checks each against a
  published checksum (Temporal's and Node's lists; `package-lock.json` for the
  two npm packages).
- The folder is about 1.4 GB unpacked; Codex's own folder is 470 MB and is
  kept whole because Codex looks for helper programs beside its `bin`. It
  holds six `.exe` files that are OpenAI's, not ours.
- Stopping a child on Windows is `taskkill /pid <pid> /T /F`.
- Closing the window quits the app on Windows.

## Build 2026-12-16

**Passed (Windows).** The installer passed every automatic check on the Azure VM.

- Platform: windows. Version: 0.4.1 (no version guidance in the request, so patch + 1 from 0.4.0). No Mac artifact was requested or built.
- Commit built: 9cb4110 = af31e1bc54a7b593ce74f4708f51635ba7d36bd7 + "Set version to 0.4.1" (only `package.json` and `package-lock.json`). Branch `build/twenty-first-windows-first`, pushed to the DGX. Main is not changed; it still says 0.4.0 until the requesting agent merges that branch.
- Tests: `npm test` 200/200 passed.
- `npm run package:win` on the Mac: exit 0, ended with `Windows folder: .../release/win-unpacked` and `Windows launcher: Sleep On It.exe (not signed)` (the helper signs it). Folder 1.4 GB. electron-builder said it skipped signing for the Codex `.exe` files and the launcher, as intended: they keep their own signatures or are signed by the helper.
- Windows helper: `~/dev/builds/windows package --folder release/win-unpacked --exe 'Sleep On It.exe' --version 0.4.1 --icon build/icon.ico --setup release/sleep-on-it-0.4.1-Setup.exe`, exit 0.
  - Setup signature valid and timestamped (SHA256 matches the file below).
  - Install OK as a standard user: version 0.4.1, signed app and uninstaller, both shortcuts, Settings entry.
  - Upgrade simulation OK (same checks).
  - Main process running after 30 seconds under a standard account.
  - Uninstalled; the sample download was preserved.
  - Temporary account and profile cleaned up; final line `PASS`.
- First try failed before the VM started: the Azure CLI hit a token-cache lock (`portalocker AlreadyLocked`) while uploading. Nothing had started and no VM was running. The second try, with no change to any file, passed.
- VM: started for the test, restarted once by the helper to release the test profile, and deallocated at the end (`windows status`: "VM deallocated").
- Installer: `builds/out/sleep-on-it-0.4.1-Setup.exe`, 360523144 bytes, sha256 425aa6a82f160c415a5a178f6f4f36210e21bdaeab77390992ac7ed8e02812a5 (Mac and DGX match).

### Optional extra checks you asked for
- Whether `temporal.exe`, `node.exe` (running `dist\worker.mjs`) and `opencode.exe` were running beside the main process, and whether any of them or `codex.exe` survived closing or uninstalling: **not checked.** The helper only reports that the main process stayed up; it does not list child processes, and I did not change the helper or keep the VM up for it. It also did not show whether a window opened.

### Not tested
- Everything in "For Bob to check by hand" in the request: the window and its missing menu bar, "Sign in with ChatGPT" and the return from the browser, a nap-length run, no leftover `temporal`/`node`/`opencode`/`codex` in Task Manager after quitting, and reopening after the app was ended from Task Manager.
- A real upgrade from an earlier release (the upgrade was simulated); SmartScreen; Windows 11 (the VM is Windows Server 2022). I did not sign in and did not open or print any `auth.json`.
