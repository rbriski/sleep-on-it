import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { posix, win32 } from "node:path";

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
  platform: string = process.platform,
  from: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const env = systemEnvironment(command, platform, from);
  const personal =
    platform === "win32"
      ? ["USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]
      : ["HOME", "TMPDIR", "LANG"];
  for (const name of personal) {
    const value = from[name];
    if (value) env[name] = value;
  }
  return { ...env, ...extra };
}

/** What Windows itself needs set for any program to start: no network or DLL loads without. */
const WINDOWS_SYSTEM = [
  "SystemRoot",
  "SystemDrive",
  "windir",
  "ComSpec",
  "PATHEXT",
  "ProgramData",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
];

/**
 * The part of a child's environment that belongs to the computer and not to the person: a
 * short path, and on Windows the system's own settings. No home folder, so a tool that is
 * shut in a folder of its own can be given that folder as its home.
 */
export function systemEnvironment(
  command: string,
  platform: string = process.platform,
  from: Record<string, string | undefined> = process.env,
): Record<string, string> {
  if (platform !== "win32") return { PATH: `${posix.dirname(command)}:/usr/bin:/bin` };
  const root = from.SystemRoot ?? "C:\\Windows";
  const env: Record<string, string> = {
    PATH: `${win32.dirname(command)};${root}\\System32;${root}`,
  };
  for (const name of WINDOWS_SYSTEM) {
    const value = from[name];
    if (value) env[name] = value;
  }
  return env;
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
      if (process.platform === "win32" && child.pid) {
        // Windows has no signal that asks a program to stop. End it, and anything it
        // started, outright; what it was doing is picked up again from what was saved.
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" }).on(
          "error",
          () => child.kill(),
        );
      } else {
        child.kill("SIGTERM");
      }
      const timer = setTimeout(() => child.kill("SIGKILL"), 2000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
