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
  /** Extra environment for the worker, such as an API key. */
  workerEnv?: Record<string, string>;
  namespace?: string;
}

export interface Engine {
  address: string;
  namespace: string;
  client: Client;
  pids(): { server: number; worker: number };
  /** Restart the worker with different extra environment, for example after sign-in. */
  restartWorker(env: Record<string, string>): Promise<void>;
  stop(): Promise<void>;
}

interface Supervised {
  pid(): number;
  stop(): Promise<void>;
}

/** Keeps one process running: starts it again, after a growing pause, whenever it exits. */
function supervise(start: () => RunningProcess, started: () => void): Supervised {
  let stopping = false;
  let pause = 250;
  let current = start();
  const watch = (running: RunningProcess, since: number) => {
    void running.exited.then(async () => {
      if (stopping) return;
      pause = Date.now() - since > 30_000 ? 250 : Math.min(pause * 2, 5000);
      await delay(pause);
      if (stopping) return;
      current = start();
      started();
      watch(current, Date.now());
    });
  };
  watch(current, Date.now());
  return {
    pid: () => current.child.pid ?? 0,
    async stop() {
      stopping = true;
      await current.stop();
    },
  };
}

const record = (dataDir: string) => join(dataDir, "engine.json");

/**
 * If the app was killed, its server and worker are still running and still hold the state
 * file. End them before starting new ones. A recorded process is only ended when its
 * command line names this data folder, so a reused process ID is never touched.
 */
async function clearLeftovers(dataDir: string): Promise<void> {
  const text = await readFile(record(dataDir), "utf8").catch(() => undefined);
  if (!text) return;
  const pids = Object.values(JSON.parse(text) as Record<string, number>);
  for (const pid of pids) {
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const ours = await promisify(execFile)("ps", ["-p", String(pid), "-o", "command="]).then(
      ({ stdout }) => stdout.includes(dataDir),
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
  const save = () =>
    writeFile(record(dataDir), JSON.stringify({ server: server?.pid(), worker: worker?.pid() }), {
      mode: 0o600,
    }).catch(() => undefined);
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

    const startWorker = (extra: Record<string, string>) =>
      supervise(
        () =>
          // The trailing argument is ignored by the worker; it marks the process as ours.
          startProcess(
            nodeBinary,
            [...workerArgs, `--engine-data=${dataDir}`],
            childEnvironment(nodeBinary, {
              ...extra,
              TEMPORAL_ADDRESS: address,
              TEMPORAL_NAMESPACE: namespace,
            }),
          ),
        save,
      );
    worker = startWorker(options.workerEnv ?? {});
    await save();

    const open = connection;
    return {
      address,
      namespace,
      client: new Client({ connection: open, namespace }),
      pids: () => ({ server: server?.pid() ?? 0, worker: worker?.pid() ?? 0 }),
      async restartWorker(env) {
        await worker?.stop();
        worker = startWorker(env);
        await save();
      },
      async stop() {
        await worker?.stop();
        await open.close().catch(() => undefined);
        await server?.stop();
        await rm(record(dataDir), { force: true });
        lease.release();
      },
    };
  } catch (error) {
    await worker?.stop();
    await connection?.close().catch(() => undefined);
    await server?.stop();
    lease.release();
    throw error;
  }
}
