// electron-builder rearranges dependencies, and can leave the wrong version of one where
// another package looks for it (protobufjs 7 where Temporal needs 8), so the installed app
// cannot start. Replace its node_modules with npm's own production layout, before signing.
const { execFileSync } = require("node:child_process");
const { cpSync, rmSync } = require("node:fs");
const { join, relative, sep } = require("node:path");

exports.default = async function afterPack({ appOutDir, packager, electronPlatformName }) {
  const root = packager.projectDir;
  const windows = electronPlatformName === "win32";
  const app = windows
    ? join(appOutDir, "resources", "app")
    : join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources", "app");
  // Temporal ships its native module for every platform; keep the one this app runs on.
  const bridge = windows ? "x86_64-pc-windows-msvc" : "aarch64-apple-darwin";
  const listed = execFileSync("npm", ["ls", "--omit=dev", "--all", "--parseable"], {
    cwd: root,
    encoding: "utf8",
  });
  rmSync(join(app, "node_modules"), { recursive: true, force: true });
  for (const from of listed.trim().split("\n")) {
    const path = relative(root, from);
    // The first line is the project itself. OpenCode and Codex are copied into
    // Resources/bin instead.
    if (!path || path.startsWith(`node_modules${sep}opencode-`)) continue;
    if (path.startsWith(`node_modules${sep}@openai${sep}`)) continue;
    cpSync(from, join(app, path), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (source) => {
        const inside = relative(from, source).split(sep);
        // Nested packages are listed on their own.
        if (inside[0] === "node_modules") return false;
        const releases = path.endsWith(join("@temporalio", "core-bridge"));
        if (releases && inside[0] === "releases" && inside[1]) {
          return inside[1] === bridge;
        }
        return true;
      },
    });
  }
};
