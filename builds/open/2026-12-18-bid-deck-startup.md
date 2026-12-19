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
