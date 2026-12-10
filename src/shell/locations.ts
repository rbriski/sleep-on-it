import { join } from "node:path";

export interface Locations {
  temporalBinary: string;
  /** Real Node for the worker; Temporal does not support Electron's own. */
  nodeBinary: string;
  workerArgs: string[];
  openCode: string;
}

/**
 * Where the app's pieces are. Installed, all of them are inside the app, so it needs
 * nothing from the computer. From source they come from the repo and the Node running npm.
 */
export function locations(where: {
  packaged: boolean;
  appPath: string;
  resourcesPath: string;
  env: Record<string, string | undefined>;
}): Locations {
  if (where.packaged) {
    const bin = join(where.resourcesPath, "bin");
    return {
      temporalBinary: join(bin, "temporal"),
      nodeBinary: join(bin, "node"),
      workerArgs: [join(where.appPath, "dist", "worker.mjs")],
      openCode: join(bin, "opencode"),
    };
  }
  return {
    temporalBinary: join(where.appPath, "vendor", "temporal"),
    nodeBinary: where.env.SLEEP_ON_IT_NODE ?? where.env.npm_node_execpath ?? "node",
    workerArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      join(where.appPath, "src", "research", "worker.ts"),
    ],
    openCode: join(where.appPath, "node_modules", "opencode-ai", "bin", "opencode.exe"),
  };
}
