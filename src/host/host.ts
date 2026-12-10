import { join } from "node:path";
import { type Engine, type EngineOptions, startEngine } from "../engine/engine.ts";
import { ModelError } from "../providers/model.ts";
import { keyInfo } from "../providers/openrouter.ts";
import { signIn } from "../providers/sign-in.ts";
import { TASK_QUEUE } from "../research/types.ts";
import { Store } from "../store/store.ts";
import { type AppState, type Command, commandSchema, type RunView } from "./protocol.ts";
import { schedule } from "./schedule.ts";

/** Suggested lifetime spend limit for the key OpenRouter creates at sign-in. */
const KEY_LIMIT_USD = 10;

export interface HostDeps {
  dataDir: string;
  engine: Pick<EngineOptions, "temporalBinary" | "nodeBinary" | "workerArgs">;
  /** Where the OpenRouter key is kept between launches. */
  secrets: { load(): string | undefined; save(key: string): void; clear(): void };
  openExternal(address: string): void | Promise<void>;
  /** Offers the owner a report to save. */
  exportReport(report: { name: string; markdown: string }): void | Promise<void>;
  publish(state: AppState): void;
  /** Extra settings for the worker and for OpenRouter calls, used by tests. */
  openRouterBaseUrl?: string;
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
  let key = deps.secrets.load();
  let selected: string | null = null;
  let signingIn = false;
  let notice: string | null = null;
  let keyRemainingUsd: number | null = null;
  let published = "";

  const workerEnv = () => {
    const env: Record<string, string> = { SLEEP_ON_IT_DATA: deps.dataDir };
    if (key) env.OPENROUTER_API_KEY = key;
    if (deps.model) env.SLEEP_ON_IT_MODEL = deps.model;
    if (deps.openRouterBaseUrl) env.OPENROUTER_BASE_URL = deps.openRouterBaseUrl;
    return env;
  };
  const engine: Engine = await startEngine({
    ...deps.engine,
    dataDir: deps.dataDir,
    workerEnv: workerEnv(),
  });
  const store = new Store(join(deps.dataDir, "sleep-on-it.sqlite"));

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
      budgetUsd: run.budgetUsd,
      deadlineMs: run.deadlineMs,
      steps: store
        .steps(id)
        .map(({ id, kind, label, status, attempts }) => ({ id, kind, label, status, attempts })),
      parked: store.parked(id),
      report: final ?? store.report(id, "draft") ?? null,
      reportIsFinal: final !== undefined,
      receipt,
    };
  };

  const state = (): AppState => ({
    connected: key !== undefined,
    signingIn,
    keyRemainingUsd,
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

  const readKey = async () => {
    if (!key) {
      keyRemainingUsd = null;
      return;
    }
    try {
      keyRemainingUsd = (await keyInfo({ apiKey: key, baseUrl: deps.openRouterBaseUrl }))
        .remainingUsd;
    } catch (error) {
      if (error instanceof ModelError && error.failure === "not-signed-in") {
        notice = "OpenRouter no longer accepts the saved key. Connect again.";
      }
    }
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
        key = await signIn({
          open: deps.openExternal,
          limitUsd: KEY_LIMIT_USD,
          baseUrl: deps.openRouterBaseUrl,
        });
        deps.secrets.save(key);
        await engine.restartWorker(workerEnv());
        await readKey();
      } catch (error) {
        notice = (error as Error).message;
      } finally {
        signingIn = false;
      }
    },
    async disconnect() {
      key = undefined;
      keyRemainingUsd = null;
      deps.secrets.clear();
      await engine.restartWorker(workerEnv());
    },
    async start({ question, mode, budgetUsd }) {
      if (!key) {
        notice = "Connect OpenRouter first.";
        return;
      }
      const createdMs = now();
      const runId = `run-${createdMs.toString(36)}`;
      const { deadlineMs, reportMarginMs } = schedule(mode, createdMs);
      store.createRun({ id: runId, question, budgetUsd, deadlineMs, createdMs });
      await engine.client.workflow.start("researchRun", {
        taskQueue: TASK_QUEUE,
        workflowId: runId,
        args: [{ runId, budgetUsd, deadlineMs, reportMarginMs }],
      });
      selected = runId;
    },
    async show({ runId }) {
      selected = runId;
    },
    async stop({ runId }) {
      await signal(runId, "stop");
    },
    async answer({ runId, parkedId, answer }) {
      if (store.run(runId)?.status !== "waiting") {
        notice = "That run is not waiting for a decision.";
        return;
      }
      store.answerParked(parkedId, answer);
      await signal(runId, "answer", { id: parkedId, answer });
    },
    async finish({ runId }) {
      await signal(runId, "finish");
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
  void readKey().then(refresh);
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
