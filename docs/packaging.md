# Packaging the app

`npm run package:mac` builds `release/Sleep On It-<version>-arm64.dmg` on an
Apple-silicon Mac. The app inside needs nothing installed: it carries Electron,
its own Node (for the Temporal worker), the Temporal server, OpenCode and Codex.

| Command | Signing | Opens on |
| --- | --- | --- |
| `npm run package:mac` | Ad hoc, no certificate or Apple account | The Mac that built it |
| `npm run package:mac -- --release` | Developer ID, notarized by Apple | Any Apple-silicon Mac |

`--release` needs two things on the Mac, set up once:

1. A "Developer ID Application" certificate in the keychain (Xcode → Settings →
   Accounts → Manage Certificates).
2. Notarization credentials saved as the keychain profile `notary`:
   `xcrun notarytool store-credentials notary --apple-id <id> --team-id <team>`.

The command checks its own result: the signature of the app and of each bundled
binary, that the bundled Node runs, and for `--release` that Apple's approval is
attached and Gatekeeper accepts the app. Apple approves the app, not the disk
image, so `stapler validate` passes on the `.app` and not on the `.dmg`.

## What goes where

| In the app | From |
| --- | --- |
| `Contents/Resources/app/dist/` | `scripts/build.mjs --packaged`: main process, screens, worker, bundled workflow |
| `Contents/Resources/app/node_modules/` | Production dependencies, unpacked so the bundled Node can load them |
| `Contents/Resources/bin/temporal` | `scripts/fetch-temporal.mjs` |
| `Contents/Resources/bin/node` | `scripts/fetch-node.mjs` |
| `Contents/Resources/bin/opencode` | The `opencode-ai` package |
| `Contents/Resources/bin/codex` | The `@openai/codex` package (its one binary, for web search) |

`electron-builder.yml` holds the layout and `build/entitlements.mac.plist` the
permissions every binary is signed with. `build/icon.icns` is a placeholder.

## Builds run on the Mac

The DGX cannot sign Mac apps. A build agent on the Mac takes requests from
`builds/open/` and writes its result back; see [builds/README.md](../builds/README.md).

## The Windows app

`npm run package:win` builds the Windows app on a Mac (or Linux) as an unpacked
x64 folder, `release/win-unpacked`, with `Sleep On It.exe` at its root. It signs
nothing and makes no installer; the Mac build agent's Windows helper does both
(see `builds/README.md`). Nothing is compiled on Windows.

| Piece | Where it comes from | In the folder |
| --- | --- | --- |
| Temporal | Temporal's Windows x64 release, checked against its `checksums.txt` | `resources/bin/temporal.exe` |
| Node | Node's Windows x64 release, checked against `SHASUMS256.txt` | `resources/bin/node.exe` |
| OpenCode | npm package `opencode-windows-x64`, checked against `package-lock.json` | `resources/bin/opencode.exe` |
| Codex | npm package `@openai/codex` for win32-x64, checked against `package-lock.json` | `resources/bin/codex/` (whole: it looks for helper programs beside its `bin`) |
| Temporal's native module | already in `@temporalio/core-bridge`, prebuilt | `resources/app/node_modules/...` (`x86_64-pc-windows-msvc` only) |

`scripts/fetch-win.mjs` fetches the first four into `vendor/win32-x64/`.
`electron-builder.win.yml` is the Windows config; `build/after-pack.cjs` lays
out `node_modules` for either platform.

What differs in the code on Windows:

- Child processes are given the system settings Windows needs (`SystemRoot` and
  the like), still by allowlist.
- Windows has no signal that asks a program to stop, so stopping ends the
  process and everything it started with `taskkill /T /F`. Work under way is
  picked up from what was saved, as after a crash.
- Leftover processes from a killed app are recognised by their command line
  through PowerShell instead of `ps`.
- The window has no menu bar.
- Closing the window quits the app, as Windows apps do, and that stops a run
  under way. It carries on the next time the app is opened. (On a Mac the app
  stays in the Dock with its run going.)

None of this has run on Windows yet.

## Not done yet

Intel Macs, Windows, and automatic updates.
