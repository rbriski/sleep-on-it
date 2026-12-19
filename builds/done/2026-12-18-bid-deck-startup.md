---
requested_by: bid-deck, DGX, sleep-on-it
created: 2026-12-18
commit: 05cdec8f63038a8f139bb3de090ec06d99d19c3c
platform: both
version: 1.2.1
release: github
notify: bid-deck
---

# Release Bid Deck 1.2.1 for Mac and Windows

Follow the Bid Deck rules in builds/README.md. On build/bid-deck-startup,
change only the version in apps/bid-desk/package.json from 1.2.0 to 1.2.1.
Build both platforms from that version commit. Bid Deck has no separate
lockfile. Keep the root package and lockfile at Sleep On It 0.5.0.

## Run

1. Use Node 22.22.1 and run `npm ci`. A private writable npm cache worked
   around a shared-cache permission issue on the last Mac build.
2. Run `npm run fetch:temporal`.
3. Run `npm run check`, `npm run typecheck` and `npm test`.
4. Build Mac with `npm run deck:mac -- --release`.
5. Build Windows with `npm run deck:win`.

Windows folder: release/bid-deck/win-unpacked
Windows launcher: Bid Deck.exe
Windows icon: build/bid-deck.ico

## Passes when

- All checks and tests pass with fake models. Keep the build account signed out.
- Verify the signed and notarized Apple silicon app in the DMG. Check version
  1.2.1, bundle ID com.signalandengine.bid-deck, signatures, Gatekeeper,
  stapling, quarantined launch, Temporal, Node worker, OpenCode, quit and
  relaunch. Use a fresh temporary user data directory.
- Check both packaged renderers contain the new startup screen for Northline
  Stage Works with “Try a sample bid” and no “Load business profile” prompt.
  If window access is available, open the sample without a profile or sign-in.
  Check the three decisions on Auditorium modernization, answer the wiring
  question, then exit and reopen the sample. Confirm the answer sticks.
  Report which checks were visual and which used the packaged files.
- On Windows require the helper to exit zero with PASS. Check signatures
  and timestamps, per-user install of Bid Deck 1.2.1 under a standard account,
  both shortcuts, the Settings entry, simulated upgrade, the main process
  running for 30 seconds and uninstall preserving the sample download.
- Compare size and SHA-256 on the Mac and DGX for both installers. Publish the
  verified pair as Bid Deck 1.2.1 on GitHub under `bid-deck-v1.2.1` at the
  requested commit with `--latest=false`. Keep Sleep On It v0.5.0 latest.
  Report the URL, checks, sizes, hashes, version branch and any gaps.

## For Bob to check by hand

Flag any unverified installed-window behavior, Windows SmartScreen, real
upgrade, account sign-in, live PDF checks, notifications and resume.

## Notes

Bid Deck now opens with Northline Stage Works, a fictional California stage
subcontractor. The sample works while live search starts. A saved business
takes precedence. Real bids can use Northline after sign-in, and exports
identify the fictional profile. The sample needs no file or account.

## Build 2026-12-18

**Passed** (Bid Deck 1.2.1, platform both)
Version: 1.2.1
Commit built: requested 05cdec8f63038a8f139bb3de090ec06d99d19c3c; version commit 9c1a5e7 on branch `build/bid-deck-startup` (pushed to the DGX; changes only apps/bid-desk/package.json 1.2.0 -> 1.2.1). `main` keeps 1.2.0 until the requesting agent merges the branch. Root Sleep On It stays 0.5.0.

Checks: `npm ci`, `fetch:temporal`, `check`, `typecheck`, `npm test` 322/322 pass (Node 22.22.1, fake models, no sign-in; private npm cache folder because the shared one has a root-owned file).

Mac (`deck:mac -- --release`, exit 0):
- CFBundleShortVersionString 1.2.1, bundle id com.signalandengine.bid-deck
- codesign --verify --deep --strict: valid on disk, satisfies Designated Requirement
- spctl: accepted, source=Notarized Developer ID (HYCS447GF3)
- stapler validate: app worked; .dmg "does not have a ticket stapled" (as in earlier builds)
- hardened runtime + TeamIdentifier HYCS447GF3 on temporal, node, opencode, codex; no @openai folder
- 8 launches from an approved-quarantine copy with a fresh profile: each had 7 processes, Temporal, worker and OpenCode running, no auth.json, quit in 2 s, nothing left of the test copy (one `temporal` seen throughout belonged to the installed /Applications/Bid Deck.app, left alone)
- File: bid-deck-1.2.1-arm64.dmg, 407584475 bytes, sha256 229f0b51451664ff9c80cca8bd43bf93c995d5cf99cc8c1f95e9a0a8cc30f272

Startup and sample (read from the running Mac app through its debug port; no screenshot, no sign-in, no profile):
- Startup page shows Northline Stage Works, "Try a sample bid" and "Connect ChatGPT"; no "Load business profile" prompt.
- Try a sample bid opened a fictional search with 4 listings. "Review 3 decisions" on Auditorium modernization opened three decisions (Electrical scope, Crew availability, Site walk). I answered "The electrical subcontractor covers it": open decisions went 3 -> 2 and the next question (crew rates) appeared.
- Exit sample, then Try a sample bid again: the Auditorium card said "Review 2 decisions", so the answer stuck. I did not quit the app between; no real restart test.
- Packaged files: both the Mac app (Resources/app/dist/ui/app.js, main.cjs) and the Windows win-unpacked files contain "Northline Stage Works"; "Try a sample bid" is in the renderer; "Load business profile" is in neither.

Windows (`deck:win` exit 0; helper PASS on the second try, the first failed before the VM started on an Azure CLI token-cache lock, no file changed):
- Setup signature valid and timestamped; install OK 1.2.1 with both shortcuts and Settings entry; upgrade simulation OK; running after 30 s under a standard account; uninstall kept the download; VM deallocated
- File: bid-deck-1.2.1-Setup.exe, 360593928 bytes, sha256 4adc0ff24357dda582b9008e4a591ff4027ef75bb529c0a9cbd9810d3fdcf11e

Both files are in builds/out/ on the DGX; sizes and hashes match the Mac copies.

Release: https://github.com/rbriski/sleep-on-it/releases/tag/bid-deck-v1.2.1 (public repo, tag on 05cdec8, --latest=false, v0.5.0 stays Latest, both assets verified).

Gaps: the sample check used page text, not a visual look at the window, and ran only in the Mac app (the Windows app was checked by packaged files and the helper only). Not checked: window size, sign-in, real business profile, live PDF, notifications, resume after a real restart, Windows window/SmartScreen, real upgrade, Intel Macs.
