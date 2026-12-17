import { posix, win32 } from "node:path";

export interface Locations {
  temporalBinary: string;
  /** Real Node for the worker; Temporal does not support Electron's own. */
  nodeBinary: string;
  workerArgs: string[];
  openCode: string;
  /** Codex, used for web search only. */
  codex: string;
}

/** The folder Codex's npm package keeps each platform's binary in. */
const codexBuilds: Record<string, string> = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-arm64": "aarch64-unknown-linux-musl",
  "linux-x64": "x86_64-unknown-linux-musl",
};

/**
 * Where the app's pieces are. Installed, all of them are inside the app, so it needs
 * nothing from the computer. From source they come from the repo and the Node running npm.
 */
export function locations(where: {
  packaged: boolean;
  appPath: string;
  resourcesPath: string;
  env: Record<string, string | undefined>;
  /** As Node names them, for example "darwin" and "arm64". */
  platform: string;
  arch: string;
}): Locations {
  const windows = where.platform === "win32";
  const { join } = windows ? win32 : posix;
  if (where.packaged) {
    const bin = join(where.resourcesPath, "bin");
    const exe = windows ? ".exe" : "";
    return {
      temporalBinary: join(bin, `temporal${exe}`),
      nodeBinary: join(bin, `node${exe}`),
      workerArgs: [join(where.appPath, "dist", "worker.mjs")],
      openCode: join(bin, `opencode${exe}`),
      // On Windows Codex looks for its helper programs beside its bin folder, so the
      // folder its package ships is kept whole.
      codex: windows ? join(bin, "codex", "bin", "codex.exe") : join(bin, "codex"),
    };
  }
  return {
    temporalBinary: join(where.appPath, "vendor", "temporal"),
    nodeBinary: where.env.SLEEP_ON_IT_NODE ?? where.env.npm_node_execpath ?? "node",
    workerArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      join(where.appPath, "apps", "sleep-on-it", "research", "worker.ts"),
    ],
    openCode: join(where.appPath, "node_modules", "opencode-ai", "bin", "opencode.exe"),
    codex: join(
      where.appPath,
      "node_modules",
      "@openai",
      `codex-${where.platform}-${where.arch}`,
      "vendor",
      codexBuilds[`${where.platform}-${where.arch}`] ?? "unsupported",
      "bin",
      "codex",
    ),
  };
}
