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
