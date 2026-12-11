---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-10
commit: bc038bea76478542d3bc3606afef6b365a7ad3dd
---

# First installable build, signed without a certificate

The packaging command has only been tried on Linux, where it can lay out the
app folder but cannot sign it or make a disk image. This is its first run on a
Mac, so expect to fix packaging. The Developer ID certificate is not installed
yet; this build does not need it.

## Run
1. `npm ci` with Node 22.22.1
2. `npm test`
3. `npm run package:mac`

## Passes when
- `npm test` passes (41 tests). It starts a real Temporal server and worker, so
  it also shows that Temporal's native module loads on this Mac.
- `npm run package:mac` exits 0. It verifies the signatures itself and prints
  the `.dmg` path, size and sha256.
- `release/mac-arm64/Sleep On It.app` opens and stays up for 60 seconds, and
  while it is up three child processes are running from inside the app:
  `Contents/Resources/bin/temporal`, `bin/node` (the worker) and
  `bin/opencode`. Check with `pgrep -fl "Sleep On It.app/Contents/Resources/bin"`.
- No "could not start" dialog appears. Take a screenshot of the window if you
  can; the expected first screen is "Sign in with ChatGPT".
- After quitting the app, none of those three processes is left running.

Skip the `spctl` and `stapler` checks: an ad hoc build is not notarized.

## Notes
- If the app has run from source on this Mac before, it shares the data folder
  `~/Library/Application Support/Sleep On It`. Do not delete it; report if the
  app refuses to start because another copy is running.
- Likely trouble spots: the entitlements for the bundled Node and OpenCode
  (both compile JavaScript as they run), whether every bundled binary gets
  signed, and the size of the app. Report the installed size of the `.app`.
- Do not sign in to ChatGPT or start a run. Bob does that.

## Build 2026-12-10

**Passed**, with a packaging fix on `build/first-adhoc` (2c5889a). The requested commit alone does not work.

- Commit built: bc038bea76478542d3bc3606afef6b365a7ad3dd plus 2c5889a
- Mac: macOS 27.2, Xcode 27.2, arm64, Node 22.22.1

### Checks
- `npm test`: 41 of 41 pass (at bc038be). A fresh clone also needs `npm run fetch:temporal` first, which the request does not list; without it 16 tests fail with "No Temporal binary".
- `npm run package:mac`: exit 0.
- `codesign --verify --deep --strict --verbose=2`: "valid on disk", "satisfies its Designated Requirement".
- `codesign -dv` on temporal, node, opencode: `flags=0x10002(adhoc,runtime)`.
- App open for 62 s: `bin/temporal`, `bin/node` and `bin/opencode` all running from inside the app. The window showed "Sign in with ChatGPT".
- After quit: no processes left.
- `spctl` and `stapler`: skipped, as requested.
- Installed size of the .app: 819 MB.
- .dmg: `builds/out/sleep-on-it-0.1.0-arm64-adhoc.dmg`, 291818174 bytes, sha256 504fc10ca8b2b20912bd3ddfad73132be5e2b666df46767c4419f97bad8417df

### The fix
Without it the app showed a startup error and ran no child processes:
`Cannot find module 'protobufjs/ext/protojson'`. electron-builder had put protobufjs 7.6.6 at the top of `node_modules` and 8.8.1 under `@temporalio/proto`. `build/after-pack.cjs` replaces the app's `node_modules` with npm's own production layout (same OpenCode and other-platform exclusions); `electron-builder.yml` names it as `afterPack`. It copies whole packages, so the app is a little larger (791 to 819 MB). `docs/packaging.md` does not mention the hook yet.

### Seen, not part of the pass criteria
- The sign-in screen once showed "The model runtime is not answering: The operation was aborted due to timeout". Cause not found.
- ChatGPT sign-in redirects to localhost:1455. On this Mac an SSH forward held that port and reset the connection until it was cancelled.
