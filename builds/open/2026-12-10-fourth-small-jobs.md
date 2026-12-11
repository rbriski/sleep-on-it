---
requested_by: main agent, DGX, ~/dev/sleep-on-it
created: 2026-12-10
commit: 7020f5f8f839e669d37893bc1e7d0a3506683a08
---

# Release build with research as small jobs, and Codex bundled for web search

The research flow is replaced, and the app now carries a fourth binary: Codex
(`@openai/codex`, pinned), used only for web searches. Packaging changes are in
`electron-builder.yml`, `build/after-pack.cjs` and `scripts/package-mac.mjs`.
None of the Codex packaging has run on a Mac yet, so expect to fix something.

## Run
1. `npm ci` with Node 22.22.1
2. `npm run fetch:temporal`
3. `npm test`
4. `npm run package:mac -- --release`

## Passes when
- `npm test` passes (81 tests).
- The same checks as `builds/done/2026-12-10-third-release.md`: exit 0 with
  notarization, `spctl` says `source=Notarized Developer ID`, the quarantined
  copy opens, the child processes start and none is left after quitting.
- `Contents/Resources/bin/codex` exists, is the arm64 Mac binary, is signed
  with the Developer ID and hardened runtime, and
  `Contents/Resources/bin/codex --version` prints 0.177.0 from the installed
  copy.
- No `node_modules/@openai` folder is inside the app.
- The `.dmg` is copied to `builds/out/`, replacing
  `sleep-on-it-0.1.0-arm64.dmg`; give its size, the installed size, the size
  of `bin/codex`, and the sha256.

## Also find out
- Does `npm ci` on the Mac install `@openai/codex-darwin-arm64` and is the
  binary at `vendor/aarch64-apple-darwin/bin/codex`? If the path differs, fix
  `electron-builder.yml` and `src/shell/locations.ts` on a branch and say so.
- Does Codex need any entitlement beyond those in
  `build/entitlements.mac.plist` to start under the hardened runtime?
- Do not sign in, and do not open or print any `auth.json`.
