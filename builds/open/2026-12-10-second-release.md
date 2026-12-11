---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-10
commit: e325b54d2848856a348ae3e9dc333ac01e65d27c or later on main (it fixes a first-run failure after sign-in), plus the fix branch from the first build if it needed one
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
