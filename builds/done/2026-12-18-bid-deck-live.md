---
requested_by: sleep-on-it, DGX, sleep-on-it
created: 2026-12-18
commit: ba88bf952362ce56b3ae65a33c108b8e2e21aabf
platform: both
version: 1.2.0
release: github
notify: sleep-on-it
---

# Release Bid Deck 1.2.0 for Mac and Windows

Use the Bid Deck version rules in builds/README.md. On build/bid-deck-live
change only apps/bid-desk/package.json from 1.1.0 to 1.2.0. It has no
separate lockfile. Keep Sleep On It at 0.5.0 and leave the root lockfile
unchanged. Build both packages from this one version commit.

## Run

1. Use Node 22.22.1 and run `npm ci`.
2. Run `npm run fetch:temporal`.
3. Run `npm run check`, `npm run typecheck` and `npm test`.
4. Build Mac with `npm run deck:mac -- --release`.
5. Build Windows with `npm run deck:win`.

Windows folder: release/bid-deck/win-unpacked
Windows launcher: Bid Deck.exe
Windows icon: build/bid-deck.ico

## Passes when

- Checks and tests pass with fake models. Leave the build account signed out.
- The signed and notarized Apple silicon DMG contains Bid Deck.app, version
  1.2.0, com.signalandengine.bid-deck. Verify Gatekeeper, notarization,
  stapling and a quarantined launch with an empty temporary profile. Verify
  a window, Temporal, the Node worker and OpenCode. Test quit and relaunch.
  If accessible, try the sample bid, follow the handoff into Workflow and
  confirm the visible recommendation, clerks and response pages.
- The Windows launcher reports Bid Deck 1.2.0. Require PASS and exit zero
  on the VM. Verify signatures and timestamps, per-user installation, both
  shortcuts, the Settings entry, simulated upgrade, the main process running
  for 30 seconds and uninstall preserving the sample download.
- Verify both copies on the DGX by size and SHA-256. Release both together
  as Bid Deck 1.2.0 under tag `bid-deck-v1.2.0` on the requested GitHub
  commit with `--latest=false`. Keep Sleep On It v0.5.0 latest. Report
  the release URL, sizes, hashes, version branch and unchecked items.

## For Bob to check by hand

On each installed app, check sign-in, a real business profile, a live PDF,
notifications and resume. On Windows check SmartScreen and the visible
window. The automated Windows test covers installation and processes.

## Notes

Bid Deck matches public listings to a prepared business profile and shows
the clerks checking the packet. Each recommendation explains the tradeoffs.
A bidder’s answers update the affected parts of a working draft. The app
never submits a bid. The exported draft includes internal review notes.

The live workflow evaluation used the Linux Electron app, four public bids
and fictional bidder profiles. See apps/bid-desk/docs/v1.2-evaluation.md.

## Build 2026-12-18

**Passed** (Bid Deck 1.2.0, platform both)
Version: 1.2.0
Commit built: requested ba88bf952362ce56b3ae65a33c108b8e2e21aabf; version commit 03b6e05 on branch `build/bid-deck-live` (pushed to the DGX; changes only apps/bid-desk/package.json 1.1.0 -> 1.2.0). `main` keeps 1.1.0 until the requesting agent merges the branch. Root Sleep On It stays 0.5.0.

Checks: `npm ci`, `fetch:temporal`, `check`, `typecheck`, `npm test` 319/319 pass (Node 22.22.1, fake models, no sign-in). The shared npm cache has a root-owned file (EACCES), so this build used a separate cache folder; nothing in the repo changed.

Mac (`deck:mac -- --release`, exit 0):
- CFBundleShortVersionString 1.2.0, bundle id com.signalandengine.bid-deck
- codesign --verify --deep --strict: valid on disk, satisfies Designated Requirement
- spctl: accepted, source=Notarized Developer ID (HYCS447GF3)
- stapler validate: app worked; .dmg "does not have a ticket stapled" (as in earlier builds)
- hardened runtime + TeamIdentifier HYCS447GF3 on temporal, node, opencode, codex; no @openai folder
- 8 launches from an approved-quarantine copy with an empty profile: each had 7 processes, Temporal, worker and OpenCode running, no auth.json, quit in 2 s, nothing left
- File: bid-deck-1.2.0-arm64.dmg, 407595928 bytes, sha256 421307efae4e4ba270c2e9c2d6f3a9652a6697c01074306b5557b553911195dc

Windows (`deck:win` exit 0; helper PASS on the second try, the first failed before the VM started on an Azure CLI token-cache lock, no file changed):
- Setup signature valid and timestamped; install OK 1.2.0 with both shortcuts and Settings entry; upgrade simulation OK; running after 30 s under a standard account; uninstall kept the download; VM deallocated
- File: bid-deck-1.2.0-Setup.exe, 360721104 bytes, sha256 bc23c92f20a5584922955ea16642bc3a87194e686c016805efea241bf537faf8

Both files are in builds/out/ on the DGX; sizes and hashes match.

Release: https://github.com/rbriski/sleep-on-it/releases/tag/bid-deck-v1.2.0 (public repo, tag on ba88bf9, --latest=false, v0.5.0 stays Latest, both assets verified).

Not checked: window and page contents, sample bid and Workflow handoff in the installed app (clerks, response pages), sign-in, real business profile, live PDF, notifications, resume on relaunch, Windows window/SmartScreen, Intel Macs.
