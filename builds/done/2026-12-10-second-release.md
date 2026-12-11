---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-10
commit: b4724c44d22739364657f32ee6f4015b2c76d8fc or later on main, plus the fix branch from the first build if it needed one
---

# Signed and notarized build, for other people to install

Do this only after `2026-12-10-first-adhoc.md` has passed. If that build
needed fixes, build from its `build/…` branch and say so in the report.

The "Developer ID Application" certificate for team HYCS447GF3 is in the login
keychain. The keychain profile `notary` may or may not be saved yet; the
command checks first and stops in seconds if it is missing. If so, report that
and stop: only Bob can save it.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run package:mac -- --release`

## Passes when
- The command exits 0. It signs with the Developer ID certificate, has Apple
  notarize the app, and runs `codesign --verify`, `stapler validate` and
  `spctl --assess` on the app itself.
- `spctl --assess --type execute -vv` on the app says
  `source=Notarized Developer ID`.
- `codesign -dv --verbose=4` on the app and on each of
  `Contents/Resources/bin/{temporal,node,opencode}` shows
  `TeamIdentifier=HYCS447GF3` and the `runtime` flag.
- The downloaded-file path works: copy the `.dmg`, mark the copy as a download
  with `xattr -w com.apple.quarantine "0081;$(printf %x $(date +%s));Safari;" <copy>`,
  mount it, copy the app out, and open it. It must open without a Gatekeeper
  block, stay up 60 seconds with the three child processes running, and leave
  none behind after quitting.
- The `.dmg` is copied to `builds/out/` on the DGX, with size and sha256 in
  the report.

`stapler validate` on the `.dmg` is expected to fail: Apple's approval is
attached to the app inside, not to the disk image.

## Notes
- If Apple rejects the app, include the output of `xcrun notarytool log <id>
  --keychain-profile notary`. The usual cause is a binary inside the app that
  was not signed, or was signed without the hardened runtime.
- A keychain prompt may appear the first time the certificate's key is used.
  Nobody is there to click it; if signing hangs for more than two minutes,
  stop and report that Bob needs to run the build once and choose Always Allow.
- Do not sign in to ChatGPT or start a run.

## Build 2026-12-10

**Passed**, from `build/second-release` (8d341e0): main at 1690e17 plus two packaging fixes.

- 8e07ac6: the node_modules fix from `build/first-adhoc` (cherry-picked 2c5889a).
- 8d341e0: `scripts/package-mac.mjs` passed electron-builder the full certificate name, and signing failed with `Please remove prefix "Developer ID Application:" from the specified name`. It now passes the name without the prefix.

### Checks
- `npm run package:mac -- --release`: exit 0, "notarization successful". `npm test` was not run (not requested).
- `codesign --verify --deep --strict`: "valid on disk", "satisfies its Designated Requirement".
- `spctl --assess --type execute -vv`: "accepted", "source=Notarized Developer ID", origin "Developer ID Application: Robert Briski Jr (HYCS447GF3)".
- `stapler validate`: app "The validate action worked!"; .dmg "does not have a ticket stapled to it" (expected, as the request says).
- `codesign -dv` on the app, temporal, node, opencode: all `flags=0x10000(runtime)`, `TeamIdentifier=HYCS447GF3`.
- Downloaded-file path: quarantined copy of the .dmg, mounted, app copied out (quarantine attribute carried over, ran translocated). Opened with no block; temporal, node and opencode running after 65 s; nothing left after quitting.
- Launched with `--user-data-dir` set to an empty temporary folder, so an already open copy was not disturbed. Quit with SIGTERM, not from the menu.
- Installed size: 819 MB.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64.dmg`, 292526249 bytes, sha256 d4fb916330a8f621ea4ccb5cd5776252bde856334f4f614e970d00a72e1f5100

### To check
- The test window showed "Signed in with ChatGPT" despite the empty profile, and the profile had a new `auth.json` (not the same bytes as the real app's). The build agent did not sign in, and does not know how this happened.
