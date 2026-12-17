import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { isConnected, signIn, signOut } from "../../../kit/model/opencode.ts";
import { type StackDeps, startStack } from "../../../kit/stack/stack.ts";
import { recommendationFor } from "../desk/decision.ts";
import { Ledger } from "../desk/ledger.ts";
import { Policy } from "../desk/policy.ts";
import type { Choice } from "../desk/portfolio.ts";
import {
  type Board,
  decide,
  dueReminders,
  type Job,
  keyFor,
  nextCheck,
  pacific,
  reconcile,
} from "../desk/portfolio.ts";
import { type DocumentRef, type PacketInput, TASK_QUEUE } from "../desk/types.ts";
import { seed } from "./demo.ts";
import { command, type Settings } from "./protocol.ts";
import { answerKey, initial, item, read, situations, snapshot, summary } from "./view.ts";

interface Shell {
  links(url: string): Promise<Board["links"]>;
  attach(): Promise<DocumentRef[]>;
  open(url: string): Promise<void>;
  local(hash: string, page: number): Promise<void>;
  save(text: string): Promise<void>;
  notify(title: string, message: string): void;
}
const reason = (e: unknown) => (e instanceof Error ? e.message : "Check failed");
export async function start(deps: StackDeps, shell: Shell) {
  const stack = await startStack(deps);
  const real = new Ledger(join(deps.dataDir, "bid-deck.sqlite"));
  const sample = new Ledger(":memory:");
  seed(sample, Date.now());
  let db = real,
    manager = false,
    busy = false,
    closed = false;
  let connected = await isConnected(stack.server);
  const active = new Set<string>();
  const state = () =>
    snapshot(db, db === sample, manager, connected, busy || active.size > 0, Date.now());
  const put = (job: Job) => real.put("job", job.id, job);
  const jobFor = (id: string) => {
    const j = db.get<Job>("job", id);
    if (!j) throw Error("Select a bid first.");
    return j;
  };
  async function run(j: Job) {
    if (!connected || !real.get("manager", "local"))
      throw Error("Set up your company and connect ChatGPT first.");
    if (active.has(j.id)) return;
    active.add(j.id);
    const runId = j.pending ?? randomUUID();
    const now = Date.now();
    const settings = real.get<Settings>("settings", "profile") ?? initial;
    const startMs = real.run(runId)?.createdMs ?? now;
    const deadlineMs = startMs + settings.budget * 60000;
    const input: PacketInput = {
      runId,
      solicitationId: j.id,
      documents: j.documents,
      asOf: pacific(startMs).slice(0, 10),
      restMs: 1200000,
    };
    if (!real.run(runId))
      real.createRun({ id: runId, question: j.title, deadlineMs, createdMs: startMs, version: 1 });
    put({ ...j, pending: runId, error: undefined });
    try {
      const handle = j.pending
        ? stack.engine.client.workflow.getHandle(runId)
        : await stack.engine.client.workflow.start("checkPacket", {
            args: [input],
            workflowId: runId,
            taskQueue: TASK_QUEUE,
            workflowExecutionTimeout: settings.budget * 60000,
          });
      await handle.result();
      if (closed) return;
      const brief = read(real, runId);
      if (!brief) throw Error("No brief was produced.");
      const prior = read(real, j.run);
      const change = reconcile(real, j.id, prior, brief, Date.now());
      const failed = brief.coverage === "source unavailable";
      const at = Date.now();
      put({
        ...j,
        pending: undefined,
        last: at,
        run: runId,
        prior: change.changed || failed ? j.run : j.prior,
        success: failed ? j.success : at,
        changed: j.changed || change.changed,
        next: nextCheck(at, j.frequency),
        error: failed ? "No source was available." : undefined,
      });
      if (change.changed || !prior || failed)
        shell.notify(
          j.title,
          failed
            ? "Check the unavailable sources."
            : change.review
              ? "Decision needs review"
              : change.changed
                ? `Changed ${change.fields.join(", ")}`
                : "Brief ready",
        );
    } catch (error) {
      if (!closed) {
        const message =
          Date.now() >= deadlineMs
            ? "Time budget reached. Review any earlier brief before relying on it."
            : reason(error);
        real.setRunStatus(runId, "failed", Date.now(), message);
        put({
          ...j,
          pending: undefined,
          last: Date.now(),
          next: nextCheck(Date.now(), j.frequency),
          error: message,
        });
        shell.notify(j.title, "Check stopped. Open the receipt for details.");
      }
    } finally {
      active.delete(j.id);
    }
  }
  async function refresh(board: Board) {
    const next = nextCheck(Date.now(), "nightly") ?? Date.now() + 86400000;
    try {
      const links = await shell.links(board.url);
      if (!links.length) throw Error("No accessible document links. Check the original posting.");
      if (closed || real.get<Board>("board", board.url)?.stopped) return;
      const count = links.filter((link) => !board.links.some((old) => old.url === link.url)).length;
      real.put("board", board.url, { ...board, links, next, last: Date.now(), error: undefined });
      if (count) shell.notify(board.title, `${count} new links to review`);
    } catch (error) {
      if (!closed && !real.get<Board>("board", board.url)?.stopped)
        real.put("board", board.url, { ...board, next, error: reason(error) });
    }
  }
  async function tick(all = false) {
    if (closed) return;
    const settings = real.get<Settings>("settings", "profile");
    if (settings)
      for (const j of real.all<Job>("job")) {
        if (j.stopped) continue;
        const brief = read(real, j.run);
        if (!brief) continue;
        for (const event of dueReminders(real, j.id, brief, Date.now(), settings.lead)) {
          shell.notify(
            j.title,
            `${j.owner} · ${event.name} · ${event.when} Pacific · Backup: ${settings.backup}`,
          );
        }
      }
    if (busy) return;
    busy = true;
    try {
      for (const board of real.all<Board>("board"))
        if (!closed && !board.stopped && (all || board.next <= Date.now())) await refresh(board);
      if (closed || !settings) return;
      for (const { id } of real.all<Job>("job")) {
        if (closed || !connected) return;
        const j = real.get<Job>("job", id);
        if (!j || j.stopped || active.has(id)) continue;
        if (j.pending || all || (j.next && j.next <= Date.now())) await run(j);
      }
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(() => void tick(), 60000);
  void tick();
  async function handle(raw: unknown) {
    const c = command.parse(raw);
    const demo = db === sample;
    const actor = {
      id: manager ? "Operations manager" : "Estimator",
      role: manager ? "manager" : "estimator",
    } as const;
    const policy = new Policy(db);
    if (
      demo &&
      [
        "connect",
        "disconnect",
        "packet",
        "profile",
        "board",
        "refresh",
        "unwatch",
        "checkAll",
        "check",
        "stop",
      ].includes(c.type)
    )
      throw Error("Switch to company mode first.");
    switch (c.type) {
      case "demo":
        db = sample;
        manager = false;
        return;
      case "company":
        db = real;
        manager = false;
        return;
      case "connect":
        await signIn(stack.server, shell.open);
        await stack.restartModel();
        connected = await isConnected(stack.server);
        return;
      case "disconnect":
        if (active.size) throw Error("Stop the current check first.");
        await signOut(stack.server);
        connected = false;
        await stack.restartModel();
        return;
      case "profile": {
        const saved = db.get<Settings>("settings", "profile");
        if (saved && !manager) throw Error("Unlock Operations to edit the profile.");
        const settings: Settings = {
          id: "company",
          owner: c.owner,
          backup: c.backup,
          lead: c.lead,
          budget: c.budget,
          credentials: c.credentials,
          territory: c.territory,
          priority: c.priority,
          role: c.role,
          trades: c.trades
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        };
        if (!settings.trades.length) throw Error("Enter at least one trade.");
        if (
          saved &&
          db.all("job").length &&
          (saved.role !== settings.role || String(saved.trades) !== String(settings.trades))
        )
          throw Error("The role and trades are fixed once packet checks begin.");
        if (!saved || c.password) {
          if (c.password.trim().length < 10)
            throw Error("Use at least 10 characters for the manager passphrase.");
          const salt = randomBytes(16).toString("hex");
          db.put("manager", "local", {
            salt,
            digest: scryptSync(c.password.trim(), salt, 32).toString("hex"),
          });
        }
        db.setProfile(settings);
        db.put("settings", "profile", settings);
        manager = false;
        return;
      }
      case "unlock": {
        const key = db.get<{ salt: string; digest: string }>("manager", "local");
        if (
          !demo &&
          (!key ||
            !timingSafeEqual(scryptSync(c.password, key.salt, 32), Buffer.from(key.digest, "hex")))
        )
          throw Error("Manager passphrase did not match.");
        manager = true;
        return;
      }
      case "lock":
        manager = false;
        return;
      case "board":
        real.put("board", c.url, {
          url: c.url,
          title: c.title,
          links: [],
          next: Date.now() + 60000,
        });
        await refresh({ url: c.url, title: c.title, next: 0, links: [] });
        return;
      case "unwatch": {
        const board = db.get<Board>("board", c.url);
        if (board) db.put("board", board.url, { ...board, stopped: true });
        return;
      }
      case "refresh": {
        const board = db.get<Board>("board", c.url);
        if (board) await refresh(board);
        return;
      }
      case "checkAll":
        void tick(true);
        return;
      case "packet": {
        if (!connected || !db.get("manager", "local"))
          throw Error("Set up your company and sign in first.");
        const old = c.id ? jobFor(c.id) : undefined;
        if (old?.pending) throw Error("This bid is still being checked.");
        const docs = [...(old?.documents ?? [])];
        const attached = c.attach ? await shell.attach() : [];
        if (c.attach && !attached.length) return;
        const links = c.urls.map((url) => ({
          key: keyFor(url),
          title: new URL(url).pathname.split("/").pop() || url,
          url,
        }));
        const id = old?.id ?? links[0]?.key ?? attached[0]?.key;
        if (!id) throw Error("Add a PDF link or attach a document.");
        if (!old && real.get("job", id))
          throw Error("This packet already exists. Add revisions from its brief.");
        for (const doc of [...links, ...attached])
          if (!docs.some((d) => d.key === doc.key)) docs.push(doc);
        if (!docs.length) throw Error("Add a document.");
        const job: Job = {
          ...old,
          id,
          title: c.title,
          owner: c.owner,
          frequency: c.frequency,
          documents: docs,
          stopped: false,
        };
        real.put("reference", id, c.references);
        put(job);
        void run(job);
        return;
      }
      case "check":
        void run(jobFor(c.id)).catch((e) => shell.notify("Bid Deck", reason(e)));
        return;
      case "stop": {
        const j = jobFor(c.id);
        if (j.pending) await stack.engine.client.workflow.getHandle(j.pending).cancel();
        return;
      }
      case "archive":
      case "restore":
      case "seen": {
        const j = jobFor(c.id);
        if (j.pending) throw Error("Stop the check first.");
        if (c.type === "seen") j.changed = false;
        else j.stopped = c.type === "archive";
        db.put("job", j.id, j);
        return;
      }
      case "choice": {
        const j = jobFor(c.id),
          b = read(db, j.run);
        if (!b || j.pending) throw Error("Wait for the brief.");
        decide(db, j.id, c.action, c.reason, c.basis, c.owner, b, Date.now());
        db.put("job", j.id, { ...j, owner: c.owner, changed: false });
        return;
      }
      case "answer": {
        const j = jobFor(c.id),
          brief = read(db, j.run),
          q = brief?.open.find((o) => o.question === c.question);
        if (!brief || !q || j.pending)
          throw Error("Wait for the current check and confirm the question again.");
        const previous = db.get<{ answer: string }>("answer", answerKey(j.id, q.question));
        const choice = db.get<Choice>("choice", j.id);
        const trigger = recommendationFor(brief, {}).trigger;
        if (choice && trigger?.question === q.question && previous?.answer !== c.answer) {
          db.put("choice", j.id, { ...choice, review: true });
          db.note({
            about: j.id,
            who: "desk",
            what: "Decision reopened after an answer",
            detail: q.question,
            atMs: Date.now(),
          });
        }
        db.put("answer", answerKey(j.id, q.question), { answer: c.answer, claims: q.claimIds });
        db.note({
          about: j.id,
          who: j.owner,
          what: `Answered ${q.question}`,
          detail: c.answer,
          atMs: Date.now(),
        });
        return;
      }
      case "assign": {
        const j = jobFor(c.id),
          s = situations(db, j.id)[c.index];
        if (!s) throw Error("No current routing question.");
        policy.decide({
          jobId: j.id,
          situation: s,
          by: { id: j.owner, role: "estimator" },
          reason: c.why,
          action: { kind: "assign", to: c.to },
          evidence: read(db, j.run)?.changes.flatMap((row) => row.claimIds),
        });
        return;
      }
      case "approve":
        policy.approve(c.id, actor, c.why);
        // In the sample only, show the next matching job immediately.
        if (demo)
          for (const j of db.all<Job>("job")) {
            if (!policy.tasks(j.id).length)
              for (const s of situations(db, j.id)) policy.arrive(j.id, s);
          }
        return;
      case "reject":
        policy.reject(c.id, actor, c.why);
        return;
      case "explain":
        policy.explain(c.id, actor, c.why);
        return;
      case "withdraw":
        policy.rollBack(c.id, actor, c.why);
        return;
      case "override":
        policy.override(c.id, actor, c.why);
        return;
      case "correct":
        policy.correct(c.id, actor, c.why);
        return;
      case "export":
        await shell.save(
          (demo ? "DEMO • Fictional records\n" : "") +
            summary(item(db, jobFor(c.id), pacific(Date.now()))),
        );
        return;
      case "source": {
        const f = db.file(c.id);
        if (!f || demo) return;
        if (f.sha256 && /^[a-f0-9]{64}$/.test(f.sha256)) await shell.local(f.sha256, c.page);
        else if (/^https?:\/\//.test(f.url)) await shell.open(f.url);
        return;
      }
    }
  }
  return {
    state,
    handle,
    close: async () => {
      closed = true;
      clearInterval(timer);
      await stack.close();
      real.close();
      sample.close();
    },
  };
}
