import { fileURLToPath } from "node:url";
import type { EngineOptions } from "../../src/engine/engine.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export function engineOptions(dataDir: string): EngineOptions {
  return {
    dataDir,
    temporalBinary: here("../../vendor/temporal"),
    nodeBinary: process.execPath,
    workerArgs: [
      "--experimental-strip-types",
      "--disable-warning=ExperimentalWarning",
      here("./toy-worker.ts"),
    ],
  };
}
