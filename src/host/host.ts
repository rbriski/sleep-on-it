import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { type Engine, type EngineOptions, startEngine } from "../engine/engine.ts";
import { availablePort } from "../engine/ports.ts";
import {
  isConnected,
  openCodeService,
  signIn,
  signOut,
  waitForOpenCode,
} from "../providers/opencode.ts";
import { TASK_QUEUE } from "../research/types.ts";
import { Store } from "../store/store.ts";
import { type AppState, type Command, commandSchema, type RunView } from "./protocol.ts";
import { schedule } from "./schedule.ts";

/** How long a run waits before trying again after ChatGPT's usage limit is reached. */
const REST_MS = 20 * 60_000;

export interface HostDeps {
  dataDir: string;
  engine: Pick<EngineOptions, "temporalBinary" | "nodeBinary" | "workerArgs">;
  /** How to start OpenCode, which signs in to ChatGPT and talks to the model. */
  openCode: { command: string; leadingArgs?: string[] };
  openExternal(address: string): void | Promise<void>;
  /** Offers the owner a report to save. */
  exportReport(report: { name: string; markdown: string }): void | Promise<void>;
  publish(state: AppState): void;
  /** A model other than the default, as OpenCode names it. */
  model?: string;
  now?: () => number;
}

export interface Host {
  handle(command: unknown): Promise<void>;
  state(): AppState;
  /** True while a run is researching, so the computer should be kept awake. */
  active(): boolean;
  /** The computer woke from sleep. */
  woke(): void;
  close(): Promise<void>;
}

export async function startHost(deps: HostDeps): Promise<Host> {
  const now = deps.now ?? Date.now;
  let selected: string | null = null;
  let signingIn = false;
  let notice: string | null = null;
  let published = "";

  const { server, service } = openCodeService({
    ...deps.openCode,
    root: join(deps.dataDir, "opencode"),
    port: await availablePort(),
    password: randomBytes(24).toString("hex"),
  });
  const workerEnv: Record<string, string> = {
    SLEEP_ON_IT_DATA: deps.dataDir,
    OPENCODE_URL: server.url,
    OPENCODE_PASSWORD: server.password,
    OPENCODE_DIRECTORY: server.directory,
  };
  if (deps.model) workerEnv.SLEEP_ON_IT_MODEL = deps.model;
  const engine: Engine = await startEngine({
    ...deps.engine,
    dataDir: deps.dataDir,
    services: [service],
    workerEnv,
  });
  const store = new Store(join(deps.dataDir, "sleep-on-it.sqlite"));
  let connected = false;
  try {
    await waitForOpenCode(server);
    connected = await isConnected(server);
  } catch (error) {
    store.close();
    await engine.stop();
    throw error;
  }

  // OpenCode reads the sign-in only as it starts, so it is started afresh after a change.
  const restartOpenCode = async () => {
    await engine.restart(service.name);
    await waitForOpenCode(server);
  };

  const view = (id: string): RunView | null => {
    const run = store.run(id);
    const receipt = store.receipt(id, now());
    if (!run || !receipt) return null;
    const final = store.report(id, "final");
    return {
      id,
      question: run.question,
      status: run.status,
      createdMs: run.createdMs,
      failure: run.failure,
      deadlineMs: run.deadlineMs,
      steps: store.steps(id).map(({ id, kind, label, status, attempts, error }) => ({
        id,
        kind,
        label,
        status,
        attempts,
        error,
      })),
      parked: store.parked(id),
      report: final ?? store.report(id, "draft") ?? null,
      reportIsFinal: final !== undefined,
      receipt,
    };
  };

  const state = (): AppState => ({
    connected,
    signingIn,
    notice,
    runs: store
      .runs()
      .map(({ id, question, status, createdMs }) => ({ id, question, status, createdMs })),
    run: selected ? view(selected) : null,
  });

  const refresh = () => {
    const next = state();
    const text = JSON.stringify(next);
    if (text === published) return;
    published = text;
    deps.publish(next);
  };

  /**
   * A run the database calls unfinished must still exist in Temporal. If it does not
   * (Temporal's state was discarded), close it: with its draft if it has one.
   */
  const reconcile = async () => {
    for (const run of store.runs()) {
      if (run.status !== "running" && run.status !== "waiting") continue;
      const alive = await engine.client.workflow
        .getHandle(run.id)
        .describe()
        .then(
          (described) => described.status.name === "RUNNING",
          () => false,
        );
      if (alive) continue;
      const draft = store.report(run.id, "draft");
      if (draft === undefined) {
        store.setRunStatus(run.id, "failed", now(), "interrupted");
      } else {
        if (store.report(run.id, "final") === undefined) {
          store.saveReport(run.id, "final", draft, now());
        }
        store.setRunStatus(run.id, "done", now());
      }
    }
  };

  const signal = (runId: string, name: string, ...args: unknown[]) =>
    engine.client.workflow
      .getHandle(runId)
      .signal(name, ...args)
      .catch(() => {
        notice = "That run has already finished.";
      });

  const commands: {
    [K in Command["type"]]: (command: Extract<Command, { type: K }>) => Promise<void>;
  } = {
    async connect() {
      if (signingIn) return;
      signingIn = true;
      refresh();
      try {
        await signIn(server, deps.openExternal);
        await restartOpenCode();
        connected = await isConnected(server);
      } catch (error) {
        notice = (error as Error).message;
      } finally {
        signingIn = false;
      }
    },
    async disconnect() {
      await signOut(server);
      connected = false;
      await restartOpenCode();
    },
    async start({ question, mode }) {
      if (!connected) {
        notice = "Sign in with ChatGPT first.";
        return;
      }
      const createdMs = now();
      const runId = `run-${createdMs.toString(36)}`;
      const { deadlineMs, reportMarginMs, checks } = schedule(mode, createdMs);
      store.createRun({ id: runId, question, deadlineMs, createdMs });
      await engine.client.workflow.start("researchRun", {
        taskQueue: TASK_QUEUE,
        workflowId: runId,
        args: [{ runId, deadlineMs, reportMarginMs, restMs: REST_MS, checks }],
      });
      selected = runId;
    },
    async show({ runId }) {
      selected = runId;
    },
    async stop({ runId }) {
      await signal(runId, "stop");
    },
    async decide({ runId, answers }) {
      if (store.run(runId)?.status !== "waiting") {
        notice = "That run is not waiting for a decision.";
        return;
      }
      const given = new Map(answers.map(({ parkedId, answer }) => [parkedId, answer]));
      for (const parked of store.parked(runId)) {
        if (parked.answer !== null) continue;
        const chosen = given.get(parked.id);
        // Only an option that was offered counts; anything else goes ahead as assumed.
        const answer = chosen && parked.options.includes(chosen) ? chosen : parked.assumption;
        store.answerParked(parked.id, answer);
        await signal(runId, "answer", { id: parked.id, answer });
      }
    },
    async export({ runId }) {
      const run = view(runId);
      if (!run?.report) return;
      const name = run.question
        .replace(/[^\w]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60);
      await deps.exportReport({
        name: `${name || "report"}.md`,
        markdown: `# ${run.question}\n\n${run.report}\n`,
      });
    },
  };

  await reconcile();
  const timer = setInterval(refresh, 1000);
  timer.unref();

  return {
    async handle(input) {
      const command = commandSchema.parse(input);
      notice = null;
      try {
        await (commands[command.type] as (command: Command) => Promise<void>)(command);
      } finally {
        refresh();
      }
    },
    state,
    active: () => store.runs().some((run) => run.status === "running"),
    woke: () => store.recordWake(now()),
    async close() {
      clearInterval(timer);
      await engine.stop();
      store.close();
    },
  };
}
