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

## Build 2026-12-17

**Passed** (Bid Deck 1.1.0, platform both)
Version: 1.1.0
Commit built: requested 06e3e7ab855de5962e627c613ea4378085515fda; version commit d699db1 on branch `build/bid-deck-workflow` (pushed to the DGX; changes only apps/bid-desk/package.json 1.0.0 -> 1.1.0). `main` keeps 1.0.0 until the requesting agent merges the branch. Root Sleep On It stays 0.5.0.

Checks: `npm ci`, `fetch:temporal`, `check`, `typecheck`, `npm test` 226/226 pass (Node 22.22.1, fake models, no sign-in). Note: the shared npm cache had a root-owned file (EACCES), so this build used a separate cache folder; nothing in the repo changed.

Mac (`deck:mac -- --release`, exit 0):
- CFBundleShortVersionString 1.1.0, bundle id com.signalandengine.bid-deck
- codesign --verify --deep --strict: valid on disk, satisfies Designated Requirement
- spctl: accepted, source=Notarized Developer ID (HYCS447GF3)
- stapler validate: app worked; .dmg "does not have a ticket stapled" (as in earlier builds)
- hardened runtime + TeamIdentifier HYCS447GF3 on app, temporal, node, opencode, codex; no @openai folder
- 8 launches from an approved-quarantine copy with an empty profile: each had 7 processes, Temporal, worker and OpenCode running, no auth.json, quit in 2 s, nothing left
- File: bid-deck-1.1.0-arm64.dmg, 407425066 bytes, sha256 2d74098c118165d4c7728f96c6d04c109dc6f54789d350983ee744802ad54d85

Windows (`deck:win` exit 0; helper PASS on the second try, the first failed before the VM started on an Azure CLI token-cache lock, no file changed):
- Setup signature valid and timestamped; install OK 1.1.0 with both shortcuts and Settings entry; upgrade simulation OK; running after 30 s under a standard account; uninstall kept the download; VM deallocated
- File: bid-deck-1.1.0-Setup.exe, 360570944 bytes, sha256 e41ea2933a1882860db71a47bfd32ce79e3925f5743a69360c09cc598cae00ce

Both files are in builds/out/ on the DGX; sizes and hashes match.

Release: https://github.com/rbriski/sleep-on-it/releases/tag/bid-deck-v1.1.0 (public repo, tag bid-deck-v1.1.0 on 06e3e7a, --latest=false, v0.5.0 stays Latest, both assets verified).

Not checked: window size and page contents this time, the sample bid on Decisions, ChatGPT connect, real PDF, cited pages, notifications, resume on relaunch, Windows window/SmartScreen, Intel Macs.
