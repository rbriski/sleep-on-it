// Starts OpenCode on the sign-in kept in .data/app (make one with `npm run live-check`),
// hands the caller its address, and stops it afterwards.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { availablePort } from "../src/engine/ports.ts";
import { childEnvironment, startProcess } from "../src/engine/process.ts";
import {
  isConnected,
  type OpenCodeServer,
  openCodeService,
  waitForOpenCode,
} from "../src/providers/opencode.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export async function signedIn<T>(work: (server: OpenCodeServer) => Promise<T>): Promise<T> {
  const { server, service } = openCodeService({
    command: here("../node_modules/opencode-ai/bin/opencode.exe"),
    root: here("../.data/app/opencode"),
    port: await availablePort(),
    password: randomBytes(24).toString("hex"),
  });
  const running = startProcess(
    service.command,
    service.args,
    childEnvironment(service.command, service.env),
    service.cwd,
  );
  // Interrupting must not leave OpenCode running.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => void running.stop().then(() => process.exit(1)));
  }
  try {
    await waitForOpenCode(server);
    if (!(await isConnected(server))) {
      throw new Error("Not signed in. Run `npm run live-check` once to sign in.");
    }
    return await work(server);
  } finally {
    await running.stop();
  }
}
