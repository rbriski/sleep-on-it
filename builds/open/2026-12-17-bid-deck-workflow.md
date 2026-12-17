---
requested_by: sleep-on-it, DGX, sleep-on-it
created: 2026-12-17
commit: 06e3e7ab855de5962e627c613ea4378085515fda
platform: both
version: 1.1.0
release: github
notify: sleep-on-it
---

# Bid Deck 1.1.0 for Mac and Windows

Follow the per-app version instructions in builds/README.md as for bid-deck-v1.
On build/bid-deck-workflow set only apps/bid-desk/package.json from 1.0.0
to 1.1.0. No scoped lockfile. Keep the root Sleep On It version and lockfile
at 0.5.0.

## Run

1. With Node 22.22.1 run `npm ci` then `npm run fetch:temporal`.
2. Run `npm run check`, `npm run typecheck` and `npm test`.
3. On Mac run `npm run deck:mac -- --release`.
4. For Windows run `npm run deck:win`.

Windows folder: release/bid-deck/win-unpacked
Windows launcher: Bid Deck.exe
Windows icon: build/bid-deck.ico

## Passes when

- Checks and tests pass with fake models. Do not sign in.
- Signed and notarized Apple silicon DMG under release/bid-deck contains
  Bid Deck.app, version 1.1.0, com.signalandengine.bid-deck. Verify
  Gatekeeper, app staple, quarantined launch with an empty temporary profile,
  window, Temporal, Node worker, OpenCode and quit/relaunch. If practical,
  try the sample bid and confirm the recommendation appears on Decisions.
- Windows app metadata matches Bid Deck 1.1.0. Verify signatures and
  timestamps, per-user install, shortcuts and Settings entry, simulated
  upgrade, main process running 30 seconds and uninstall preserving the
  sample download. Require PASS and exit zero.
- Verify DGX sizes and SHA-256. Publish both files together as Bid Deck 1.1.0
  with tag bid-deck-v1.1.0 on the requested GitHub commit and --latest=false.
  Leave Sleep On It v0.5.0 latest. Report URL, sizes, hashes and version branch.

## For Bob to check by hand

Connect ChatGPT, check a real PDF, verify cited pages and try both outcomes in
the sample. Check notifications and resume on relaunch.

## Notes

This release leads with a recommendation, shows how confirmed answers change
the next step and lets a manager approve recurring internal review assignments.
Users still decide whether to pursue, watch or pass. Nothing is submitted.
