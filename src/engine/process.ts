import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { dirname } from "node:path";

export interface RunningProcess {
  child: ChildProcess;
  /** Resolves when the process has gone, however it went. */
  exited: Promise<void>;
  /** The last few lines the process wrote to its error stream. */
  lastErrors(): string;
  stop(): Promise<void>;
}

/**
 * Children get an allowlist, never a copy of this process's environment: no stray API
 * keys, proxy settings or NODE_OPTIONS reach them unless the caller passes them.
 */
export function childEnvironment(
  command: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  const env: Record<string, string> = { PATH: `${dirname(command)}:/usr/bin:/bin` };
  for (const name of ["HOME", "TMPDIR", "LANG"]) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  return { ...env, ...extra };
}

export function startProcess(
  command: string,
  args: string[],
  env: Record<string, string>,
  cwd?: string,
): RunningProcess {
  const child = spawn(command, args, { env, cwd, stdio: ["ignore", "ignore", "pipe"] });
  let tail = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    tail = (tail + chunk.toString()).slice(-4000);
  });
  let failed = false;
  const exited = Promise.race([once(child, "exit"), once(child, "error")]).then(
    () => undefined,
    () => undefined,
  );
  child.on("error", (error) => {
    failed = true;
    tail += `\n${error.message}`;
  });
  return {
    child,
    exited,
    lastErrors: () => tail.trim(),
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null || failed) return;
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 2000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
