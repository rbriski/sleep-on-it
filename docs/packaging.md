# Packaging the Mac app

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

## Not done yet

Intel Macs, Windows, and automatic updates.
