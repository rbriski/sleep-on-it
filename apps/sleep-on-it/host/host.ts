import { join } from "node:path";
import { isConnected, planOf, signIn, signOut } from "../../../kit/model/opencode.ts";
import { allowance } from "../../../kit/model/usage.ts";
import { type StackDeps, startStack } from "../../../kit/stack/stack.ts";
import { TASK_QUEUE, WORKFLOW_VERSION } from "../research/types.ts";
import { type RunStatus, Store } from "../store/store.ts";
import { announcement, progressOf, type Work, workOf } from "./activity.ts";
import { type AppState, type Command, commandSchema, type RunView } from "./protocol.ts";
import { roster } from "./roster.ts";
import { schedule } from "./schedule.ts";
import { latest, stages } from "./stages.ts";

/** How long a run waits before trying again after ChatGPT's usage limit is reached. */
/** The most finished steps sent to the screen's step list. */
const MOST_LISTED = 80;
const REST_MS = 20 * 60_000;
/** How often ChatGPT is asked where the account's allowance stands. */
const ALLOWANCE_EVERY_MS = 5 * 60_000;
/** With this much of the allowance used, a new question is not started. */
const ALLOWANCE_CEILING = 90;

export interface HostDeps extends StackDeps {
  openExternal(address: string): void | Promise<void>;
  /** Offers the owner a report to save. */
  exportReport(report: { name: string; markdown: string }): void | Promise<void>;
  publish(state: AppState): void;
  /** Tells the owner something happened while they were not looking. */
  notify(message: { title: string; body: string; runId: string }): void;
  now?: () => number;
}

export interface Host {
  handle(command: unknown): Promise<void>;
  state(): AppState;
  /** True while a run is at work, so the computer should be kept awake. */
  active(): boolean;
  /** For the Dock: how far along the work is (null when idle), and how many runs need the owner. */
  activity(): { progress: number | null; needsYou: number };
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

  const stack = await startStack(deps);
  const { engine, server } = stack;
  const store = new Store(join(deps.dataDir, "sleep-on-it.sqlite"));
  let connected = false;
  try {
    connected = await isConnected(server);
  } catch (error) {
    store.close();
    await stack.close();
    throw error;
  }
  const restartOpenCode = stack.restartModel;

  const view = (id: string): RunView | null => {
    const run = store.run(id);
    const receipt = store.receipt(id, now());
    if (!run || !receipt) return null;
    const final = store.report(id, "final");
    const steps = store.steps(id);
    const parked = store.parked(id);
    const busy = { ...run, steps, parked };
    const all = steps.map(({ id, kind, label, status, attempts, error }) => ({
      id,
      kind,
      label,
      status,
      attempts,
      error,
    }));
    const { listed, earlier } = latest(all, MOST_LISTED);
    return {
      work: workOf(busy),
      progress: progressOf(busy, now()),
      doing: steps.filter((step) => step.status === "running").map((step) => step.label),
      id,
      question: run.question,
      status: run.status,
      createdMs: run.createdMs,
      failure: run.failure,
      stoppedEarly: run.stoppedEarly,
      deadlineMs: run.deadlineMs,
      steps: listed,
      earlierSteps: earlier,
      stages: stages({
        steps: all,
        parts: store.parts(id),
        parked,
        over: run.status === "done" || run.status === "failed",
      }),
      parked,
      matters: store.matters(id).map(({ text, coverage }) => ({ text, coverage })),
      askedFor: run.askedFor,
      askingUntilMs: run.askingUntilMs,
      report: final ?? store.report(id, "draft") ?? null,
      reportIsFinal: final !== undefined,
      receipt,
      clerks: roster({ kinds: steps.map((step) => step.kind), receipt }),
    };
  };

  // Where the account's allowance stands, asked of ChatGPT now and then, never every second.
  let standing: AppState["allowance"] = null;
  let askedMs = 0;
  const readAllowance = async () => {
    askedMs = now();
    standing =
      connected && deps.usageUrl
        ? ((await allowance(deps.usageUrl, stack.signInFile)) ?? null)
        : null;
    return standing;
  };

  const state = (): AppState => ({
    connected,
    allowance: standing,
    freeAccount: connected && planOf(stack.signInFile) === "free",
    signingIn,
    notice,
    runs: store
      .runs()
      .map(({ id, question, status, createdMs }) => ({ id, question, status, createdMs })),
    run: selected ? view(selected) : null,
    clerks: roster(),
  });

  // Each run as last looked at, to notice the moment one finishes or needs the owner.
  const seen = new Map<string, { status: RunStatus; work: Work | null }>();
  const watch = (announce: boolean) => {
    for (const run of store.runs()) {
      const parked = store.parked(run.id);
      const after = { status: run.status, work: workOf({ status: run.status, parked }) };
      const open = parked.filter((p) => p.answer === null).length;
      const message = announcement(seen.get(run.id), after, run.question, open, run.stoppedEarly);
      seen.set(run.id, after);
      if (announce && message) deps.notify({ ...message, runId: run.id });
    }
  };

  const refresh = () => {
    if (now() - askedMs > ALLOWANCE_EVERY_MS) void readAllowance();
    watch(true);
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
      if (run.status === "done" || run.status === "failed") continue;
      // A run begun by an older version of the app cannot be carried on by this one.
      if (run.version < WORKFLOW_VERSION) {
        await engine.client.workflow
          .getHandle(run.id)
          .terminate("The app was updated.")
          .catch(() => undefined);
      }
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
        const reason = run.version < WORKFLOW_VERSION ? "updated" : "interrupted";
        store.setRunStatus(run.id, "failed", now(), reason);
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
      const left = await readAllowance();
      if (left && left.usedPercent >= ALLOWANCE_CEILING) {
        notice = `Your ChatGPT allowance is ${Math.round(left.usedPercent)}% used, so I have not started. It resets on ${new Date(left.resetAtMs).toLocaleDateString(undefined, { month: "long", day: "numeric" })}.`;
        return;
      }
      const runId = `run-${createdMs.toString(36)}`;
      const { deadlineMs, reportMarginMs, rounds, cycles, briefMs } = schedule(mode, createdMs);
      store.createRun({ id: runId, question, deadlineMs, createdMs, version: WORKFLOW_VERSION });
      await engine.client.workflow.start("researchRun", {
        taskQueue: TASK_QUEUE,
        workflowId: runId,
        args: [{ runId, deadlineMs, reportMarginMs, restMs: REST_MS, rounds, cycles, briefMs }],
      });
      selected = runId;
    },
    async show({ runId }) {
      selected = runId;
    },
    async stop({ runId }) {
      await signal(runId, "stop");
    },
    async begin({ runId, answers, matters }) {
      if (store.run(runId)?.status !== "asking") {
        notice = "That run has already started.";
        return;
      }
      store.setMatters(runId, matters);
      const given = new Map(answers.map(({ parkedId, answer }) => [parkedId, answer]));
      const answered: { id: string; answer: string }[] = [];
      for (const parked of store.parked(runId)) {
        const answer = given.get(parked.id);
        // An option that was offered or the owner's own words; no answer waits for the morning.
        if (parked.answer !== null || !answer) continue;
        store.answerParked(parked.id, answer);
        answered.push({ id: parked.id, answer });
      }
      // Shown as started at once; the run itself follows within a moment.
      store.setRunStatus(runId, "running", now());
      await signal(runId, "begin", { answers: answered });
    },
    async decide({ runId, answers }) {
      if (store.run(runId)?.status !== "waiting") {
        notice = "That run is not waiting for a decision.";
        return;
      }
      const given = new Map(answers.map(({ parkedId, answer }) => [parkedId, answer]));
      for (const parked of store.parked(runId)) {
        if (parked.answer !== null) continue;
        // An option that was offered or the owner's own words; no answer goes ahead as assumed.
        const answer = given.get(parked.id) || parked.assumption;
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

  let closed = false;
  await reconcile();
  watch(false);
  const timer = setInterval(refresh, 1000);
  timer.unref();

  return {
    async handle(input) {
      // A click can arrive while the app is quitting; the record is already closed.
      if (closed) return;
      const command = commandSchema.parse(input);
      notice = null;
      try {
        await (commands[command.type] as (command: Command) => Promise<void>)(command);
      } finally {
        refresh();
      }
    },
    state,
    active() {
      // The window's timer can ask once more after the record has been closed on quit.
      if (closed) return false;
      watch(true);
      return [...seen.values()].some((run) => run.work !== null);
    },
    activity() {
      if (closed) return { progress: null, needsYou: 0 };
      watch(true);
      const runs = store.runs();
      const working = runs.find((run) => seen.get(run.id)?.work);
      return {
        progress: working ? (view(working.id)?.progress ?? null) : null,
        needsYou: runs.filter((run) => run.status === "waiting" && !seen.get(run.id)?.work).length,
      };
    },
    woke: () => {
      if (!closed) store.recordWake(now());
    },
    async close() {
      closed = true;
      clearInterval(timer);
      await stack.close();
      store.close();
    },
  };
}
