import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { Client, Connection } from "@temporalio/client";
import { acquireLease } from "./lease.ts";
import { availablePort } from "./ports.ts";
import { childEnvironment, type RunningProcess, startProcess } from "./process.ts";

export { EngineBusyError } from "./lease.ts";

export interface EngineOptions {
  /** Where the engine keeps Temporal's state. Created if missing. */
  dataDir: string;
  /** The pinned `temporal` binary. */
  temporalBinary: string;
  /** A real Node binary for the worker. Temporal does not support Electron's. */
  nodeBinary: string;
  /** Node arguments that start the worker, ending with its script. */
  workerArgs: string[];
  /** Extra environment for the worker. */
  workerEnv?: Record<string, string>;
  /** Other processes the app needs kept running, started before the worker. */
  services?: Service[];
  namespace?: string;
}

export interface Service {
  name: string;
  command: string;
  args: string[];
  /** Added to the allowlisted environment every child gets. */
  env?: Record<string, string>;
  cwd?: string;
}

export interface Engine {
  address: string;
  namespace: string;
  client: Client;
  pids(): { server: number; worker: number; services: Record<string, number> };
  /** Starts one of the extra services afresh, for one that only reads its settings at start. */
  restart(service: string): Promise<void>;
  stop(): Promise<void>;
}

interface Supervised {
  pid(): number;
  /** Ends the running process and waits for its replacement to be started. */
  restart(): Promise<void>;
  stop(): Promise<void>;
}

/** Keeps one process running: starts it again, after a growing pause, whenever it exits. */
function supervise(start: () => RunningProcess, started: () => void): Supervised {
  let stopping = false;
  let pause = 250;
  let current = start();
  let restarting: (() => void) | undefined;
  const watch = (running: RunningProcess, since: number) => {
    void running.exited.then(async () => {
      if (stopping) return;
      if (restarting) {
        pause = 250;
      } else {
        pause = Date.now() - since > 30_000 ? 250 : Math.min(pause * 2, 5000);
        await delay(pause);
        if (stopping) return;
      }
      current = start();
      started();
      watch(current, Date.now());
      restarting?.();
      restarting = undefined;
    });
  };
  watch(current, Date.now());
  return {
    pid: () => current.child.pid ?? 0,
    async restart() {
      const replaced = new Promise<void>((resolve) => {
        restarting = resolve;
      });
      await current.stop();
      await replaced;
    },
    async stop() {
      stopping = true;
      await current.stop();
    },
  };
}

const record = (dataDir: string) => join(dataDir, "engine.json");

interface Recorded {
  pid: number;
  /** Text that must appear in the process's command line for it to be ours. */
  marker: string;
}

/**
 * If the app was killed, its child processes are still running and still hold the state
 * file. End them before starting new ones. A recorded process is only ended when its
 * command line still carries its marker, so a reused process ID is never touched.
 */
/** The command line a running process was started with. */
async function commandLineOf(pid: number): Promise<string> {
  const run = promisify(execFile);
  if (process.platform === "win32") {
    const ask = `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`;
    return (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ask])).stdout;
  }
  return (await run("ps", ["-p", String(pid), "-o", "command="])).stdout;
}

async function clearLeftovers(dataDir: string): Promise<void> {
  const text = await readFile(record(dataDir), "utf8").catch(() => undefined);
  if (!text) return;
  for (const { pid, marker } of JSON.parse(text) as Recorded[]) {
    if (!Number.isInteger(pid) || pid <= 0 || !marker) continue;
    const ours = await commandLineOf(pid).then(
      (line) => line.includes(marker),
      () => false,
    );
    if (!ours) continue;
    process.kill(pid, "SIGKILL");
    for (let tries = 0; tries < 50; tries++) {
      try {
        process.kill(pid, 0);
      } catch {
        break;
      }
      await delay(100);
    }
  }
}

async function connectWhenReady(
  address: string,
  namespace: string,
  server: Supervised,
  lastErrors: () => string,
): Promise<Connection> {
  const deadline = Date.now() + 30_000;
  let failure: unknown;
  while (Date.now() < deadline) {
    if (!server.pid()) break;
    try {
      const connection = await Connection.connect({ address, connectTimeout: 2000 });
      try {
        await connection.workflowService.describeNamespace({ namespace });
        return connection;
      } catch (error) {
        failure = error;
        await connection.close();
      }
    } catch (error) {
      failure = error;
    }
    await delay(200);
  }
  throw new Error(
    `The Temporal server did not start. ${lastErrors() || (failure as Error | undefined)?.message || ""}`.trim(),
  );
}

export async function startEngine(options: EngineOptions): Promise<Engine> {
  const { dataDir, temporalBinary, nodeBinary, workerArgs } = options;
  const namespace = options.namespace ?? "default";
  if (!existsSync(temporalBinary)) {
    throw new Error(`No Temporal binary at ${temporalBinary}. Run: npm run fetch:temporal`);
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const lease = acquireLease(dataDir);
  let server: Supervised | undefined;
  let worker: Supervised | undefined;
  let connection: Connection | undefined;
  const services: { service: Service; running: Supervised }[] = [];
  const save = () => {
    const recorded: Recorded[] = [
      { pid: server?.pid() ?? 0, marker: dataDir },
      { pid: worker?.pid() ?? 0, marker: dataDir },
      ...services.map(({ service, running }) => ({
        pid: running.pid(),
        marker: [service.command, ...service.args].join(" "),
      })),
    ];
    return writeFile(record(dataDir), JSON.stringify(recorded), { mode: 0o600 }).catch(
      () => undefined,
    );
  };
  const stopAll = async () => {
    await worker?.stop();
    await connection?.close().catch(() => undefined);
    await Promise.all(services.map(({ running }) => running.stop()));
    await server?.stop();
  };
  try {
    await clearLeftovers(dataDir);
    const port = await availablePort();
    const address = `127.0.0.1:${port}`;

    let serverProcess: RunningProcess | undefined;
    server = supervise(() => {
      serverProcess = startProcess(
        temporalBinary,
        [
          "server",
          "start-dev",
          "--headless",
          "--ip",
          "127.0.0.1",
          "--port",
          String(port),
          "--db-filename",
          join(dataDir, "temporal.db"),
          "--log-level",
          "error",
        ],
        childEnvironment(temporalBinary),
      );
      return serverProcess;
    }, save);
    await save();
    connection = await connectWhenReady(
      address,
      namespace,
      server,
      () => serverProcess?.lastErrors() ?? "",
    );

    for (const service of options.services ?? []) {
      const start = () =>
        startProcess(
          service.command,
          service.args,
          childEnvironment(service.command, service.env),
          service.cwd,
        );
      services.push({ service, running: supervise(start, save) });
    }
    worker = supervise(
      () =>
        // The trailing argument is ignored by the worker; it marks the process as ours.
        startProcess(
          nodeBinary,
          [...workerArgs, `--engine-data=${dataDir}`],
          childEnvironment(nodeBinary, {
            ...options.workerEnv,
            TEMPORAL_ADDRESS: address,
            TEMPORAL_NAMESPACE: namespace,
          }),
        ),
      save,
    );
    await save();

    return {
      address,
      namespace,
      client: new Client({ connection, namespace }),
      pids: () => ({
        server: server?.pid() ?? 0,
        worker: worker?.pid() ?? 0,
        services: Object.fromEntries(services.map((s) => [s.service.name, s.running.pid()])),
      }),
      async restart(name) {
        const found = services.find(({ service }) => service.name === name);
        if (!found) throw new Error(`No service named ${name}`);
        await found.running.restart();
      },
      async stop() {
        await stopAll();
        await rm(record(dataDir), { force: true });
        lease.release();
      },
    };
  } catch (error) {
    await stopAll();
    lease.release();
    throw error;
  }
}
