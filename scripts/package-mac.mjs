// Builds the installable Mac app into release/. Run on an Apple-silicon Mac.
//
//   npm run package:mac               signed without a certificate: opens on this Mac only
//   npm run package:mac -- --release  signed with the Developer ID certificate in the
//                                     keychain and notarized by Apple, for anyone to open
//
// --release needs a "Developer ID Application" certificate and notarization credentials
// saved as the keychain profile `notary`:
//   xcrun notarytool store-credentials notary --apple-id <id> --team-id <team>
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "electron-builder";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const deck = process.argv.includes("--bid-deck");
const product = deck ? "Bid Deck" : "Sleep On It";
const output = deck ? "release/bid-deck" : "release";
const config = deck
  ? {
      appId: "com.signalandengine.bid-deck",
      productName: product,
      directories: { output },
      extraMetadata: (await import("../apps/bid-desk/package.json", { with: { type: "json" } }))
        .default,
    }
  : {};
const flags = deck ? ["--bid-deck"] : [];
const release = process.argv.includes("--release");
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("Packaging runs on an Apple-silicon Mac.");
}
const run = (command, args) => execFileSync(command, args, { encoding: "utf8", stdio: "pipe" });
const step = (command, args) => execFileSync(command, args, { stdio: "inherit" });

let identity = "-";
if (release) {
  const found = /"Developer ID Application: ([^"]+)"/.exec(
    run("security", ["find-identity", "-v", "-p", "codesigning"]),
  );
  if (!found) throw new Error('No "Developer ID Application" certificate in the keychain.');
  // The name only: electron-builder refuses the certificate-type prefix.
  identity = found[1];
  // Fails here, before the long build, if the credentials are missing or refused.
  run("xcrun", ["notarytool", "history", "--keychain-profile", "notary"]);
  process.env.APPLE_KEYCHAIN_PROFILE = "notary";
}

step(process.execPath, ["scripts/fetch-temporal.mjs"]);
step(process.execPath, ["scripts/fetch-node.mjs"]);
step(process.execPath, ["scripts/build.mjs", "--packaged", ...flags]);
await build({
  mac: ["dmg"],
  arm64: true,
  publish: "never",
  config: {
    extends: "electron-builder.yml",
    ...config,
    dmg: { title: product },
    mac: { identity, notarize: release, ...(deck ? { icon: "build/bid-deck.icns" } : {}) },
  },
});

// Check the result here, so a build that cannot open never looks like a success.
const out = join(root, output, "mac-arm64");
const app = join(out, `${product}.app`);
const bin = join(app, "Contents", "Resources", "bin");
step("codesign", ["--verify", "--deep", "--strict", app]);
for (const name of ["temporal", "node", "opencode", "codex"])
  step("codesign", ["--verify", "--strict", join(bin, name)]);
console.log(`Bundled Node: ${run(join(bin, "node"), ["--version"]).trim()}`);
if (release) {
  step("xcrun", ["stapler", "validate", app]);
  step("spctl", ["--assess", "--type", "execute", "-vv", app]);
}
const dmg = readdirSync(join(root, output)).find((name) => name.endsWith(".dmg"));
if (!dmg) throw new Error("No .dmg was produced.");
const path = join(root, output, dmg);
console.log(
  `\n${release ? "Signed and notarized" : "Signed without a certificate (this Mac only)"}:`,
);
console.log(`  ${path}`);
console.log(
  `  ${(statSync(path).size / 1e6).toFixed(0)} MB, sha256 ${run("shasum", ["-a", "256", path]).split(" ")[0]}`,
);
