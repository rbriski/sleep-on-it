import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { isConnected, signIn, signOut } from "../../../kit/model/opencode.ts";
import { type StackDeps, startStack } from "../../../kit/stack/stack.ts";
import { questionSet, unapplied } from "../desk/cases.ts";
import { timeSuffix } from "../desk/deadlines.ts";
import { documentTitle, type Search } from "../desk/discovery.ts";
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
import { edit, exportResponse, responseFor } from "../desk/response.ts";
import { type DocumentRef, type PacketInput, TASK_QUEUE } from "../desk/types.ts";
import { demoDraft, seed } from "./demo.ts";
import { finder } from "./discovery.ts";
import { writer } from "./drafts.ts";
import { command, type Settings, type State } from "./protocol.ts";
import {
  answerKey,
  answersFor,
  businessFields,
  currentDraft,
  decisionContext,
  initial,
  item,
  read,
  situations,
  snapshot,
  summary,
} from "./view.ts";

export interface Workspace {
  state(): State;
  handle(raw: unknown): Promise<void>;
}

interface Shell {
  preview?(workspace: Workspace): void;
  links(url: string): Promise<Board["links"]>;
  attach(): Promise<DocumentRef[]>;
  open(url: string): Promise<void>;
  local(hash: string, page: number): Promise<void>;
  save(text: string): Promise<void>;
  notify(title: string, message: string): void;
}
const reason = (e: unknown) => (e instanceof Error ? e.message : "Check failed");
function saveBusiness(db: Ledger, settings: Settings) {
  // Workers read the profile while the desktop also needs its review settings.
  db.setProfile(settings);
  db.put("profileHistory", String(settings.revision), settings);
  db.put("settings", "profile", settings);
}

export async function start(deps: StackDeps, shell: Shell) {
  const real = new Ledger(join(deps.dataDir, "bid-deck.sqlite"));
  if (!real.get("settings", "profile")) saveBusiness(real, initial);
  const sample = new Ledger(":memory:");
  seed(sample, Date.now());
  let db = real,
    manager = false,
    busy = false,
    closed = false;
  const put = (job: Job) => real.put("job", job.id, job);
  const jobFor = (id: string) => {
    const j = db.get<Job>("job", id);
    if (!j) throw Error("Select a bid first.");
    return j;
  };
  // A brief can still be exported after the user changes the active profile.
  function exampleNotice(job: Job) {
    const profile = db.get<Settings>("profileHistory", String(job.profileVersion));
    return profile?.id === "demo" && profile.business
      ? `Example profile · ${profile.business.name} is fictional.\n\n`
      : "";
  }

  // The same in-memory ledger stays open across the handoff, including any answers.
  if (
    shell.preview &&
    real.profile().id === "demo" &&
    !real.all("job").length &&
    !real.get("search", "latest")
  ) {
    shell.preview({
      state: () => ({
        ...snapshot(db, db === sample, manager, false, false, Date.now()),
        starting: db === real,
      }),
      handle: (raw) => handle(raw, true),
    });
  }

  const closeLedgers = () => {
    real.close();
    sample.close();
  };
  const stack = await startStack(deps).catch((error) => {
    closeLedgers();
    throw error;
  });
  let connected = await isConnected(stack.server).catch(async (error) => {
    closeLedgers();
    await stack.close();
    throw error;
  });
  const active = new Set<string>();
  const drafts = writer(real, stack, () => closed, shell.notify);
  const searching = () => !!real.get<{ running: boolean }>("search", "latest")?.running;
  const activity = () => active.size > 0 || drafts.busy() || searching();
  const state = () =>
    snapshot(db, db === sample, manager, connected, busy || activity(), Date.now());
  async function run(j: Job) {
    if (!connected) throw Error("Connect ChatGPT to check bid documents.");
    if (active.has(j.id) || j.writing) return;
    active.add(j.id);
    const runId = j.pending ?? randomUUID();
    const now = Date.now();
    const settings = real.get<Settings>("settings", "profile") ?? initial;
    const startMs = real.run(runId)?.createdMs ?? now;
    const deadlineMs = startMs + settings.budget * 60000;
    const input: PacketInput = {
      runId,
      solicitationId: j.id,
      desktop: true,
      reading: real.reading(),
      documents: j.documents,
      asOf: pacific(startMs).slice(0, 10),
      restMs: 1200000,
    };
    if (!real.run(runId))
      real.createRun({ id: runId, question: j.title, deadlineMs, createdMs: startMs, version: 1 });
    put({ ...j, pending: runId, attempt: runId, error: undefined });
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
        attempt: runId,
        profileVersion: settings.revision ?? 0,
        prior: change.changed || failed ? j.run : j.prior,
        success: failed ? j.success : at,
        changed: j.changed || change.changed,
        next: nextCheck(at, j.frequency),
        error: failed ? "No source was available." : undefined,
      });
      const needsDraft =
        !responseFor(real, j.id) ||
        j.profileVersion !== (settings.revision ?? 0) ||
        change.changed ||
        prior?.made !== brief.made ||
        JSON.stringify(prior?.fileIds) !== JSON.stringify(brief.fileIds) ||
        !!j.draftError;
      if (!failed && needsDraft)
        void drafts.start(j.id).catch((e) => shell.notify(j.title, reason(e)));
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
          attempt: runId,
        });
        shell.notify(j.title, "Check stopped. Open the workflow for details.");
      }
    } finally {
      active.delete(j.id);
    }
  }
  const discover = finder(real, stack, shell.links, () => closed, run);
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
    const settings = real.get<Settings>("settings", "profile") ?? initial;
    for (const j of real.all<Job>("job")) {
      if (j.stopped) continue;
      const brief = read(real, j.run);
      if (!brief) continue;
      for (const event of dueReminders(real, j.id, brief, Date.now(), settings.lead)) {
        shell.notify(j.title, `${event.name} · ${event.when}${timeSuffix(event)}`);
      }
    }
    if (busy) return;
    busy = true;
    try {
      for (const board of real.all<Board>("board"))
        if (!closed && !board.stopped && (all || board.next <= Date.now())) await refresh(board);
      if (closed) return;
      for (const { id } of real.all<Job>("job")) {
        if (closed || !connected) return;
        const j = real.get<Job>("job", id);
        if (!j || j.stopped || active.has(id)) continue;
        if (j.writing) {
          if (!drafts.busy()) await drafts.start(id, "resume");
          continue;
        }
        if (j.pending || all || (j.next && j.next <= Date.now())) await run(j);
      }
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(() => void tick(), 60000);
  void tick();
  async function handle(raw: unknown, starting = false) {
    const c = command.parse(raw);
    const demo = db === sample;
    if (starting && !demo && c.type !== "demo") throw Error("Live services are still starting.");
    const actor = {
      id: manager ? "Operations manager" : "Estimator",
      role: manager ? "manager" : "estimator",
    } as const;
    const policy = new Policy(db);
    if (
      demo &&
      [
        "business",
        "discuss",
        "discover",
        "posting",
        "draft",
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
        if (activity()) throw Error("Stop the current check first.");
        await signOut(stack.server);
        connected = false;
        await stack.restartModel();
        return;
      case "business": {
        if (activity() || real.all<Job>("job").some((j) => j.pending || j.writing))
          throw Error("Wait for the active checks to finish.");
        const saved = db.get<Settings>("settings", "profile");
        if (db.get("manager", "local") && !manager) throw Error("Unlock the saved profile first.");
        saveBusiness(db, {
          ...businessFields(c.business),
          id: "company",
          owner: saved?.owner || initial.owner,
          budget: c.budget,
          lead: saved?.lead ?? initial.lead,
          priority: c.priority,
          revision: (saved?.revision ?? 0) + 1,
        });
        manager = false;
        return;
      }
      case "discover":
        if (!connected) throw Error("Connect ChatGPT to find bids.");
        if (!searching())
          void discover(c.web, c.auto).catch((e) => shell.notify("Search", reason(e)));
        return;
      case "posting": {
        const lead = state().search?.leads.find((l) => l.url === c.url);
        if (lead) await shell.open(lead.url);
        return;
      }
      case "discuss":
      case "draft": {
        const j = jobFor(c.id);
        if (!connected || j.pending || j.writing || j.error || !j.run)
          throw Error("Connect ChatGPT and finish the document check first.");
        if ((j.profileVersion ?? 0) !== (db.profile().revision ?? 0))
          throw Error("Recheck the bid against the new business profile first.");
        if (c.type === "discuss") {
          const d = responseFor(db, j.id);
          if (j.draftError || !d || unapplied(d, answersFor(db, j.id, read(db, j.run), d)).length)
            throw Error("Refresh the draft before asking about its evidence.");
        }
        void drafts
          .start(
            j.id,
            c.type === "discuss" ? "discuss" : "refresh",
            c.type === "discuss" ? c.question : "",
          )
          .catch((e) => shell.notify(j.title, reason(e)));
        return;
      }
      case "edit":
      case "exportDraft": {
        const j = jobFor(c.id),
          d = responseFor(db, c.id);
        if (!d || j.pending || j.writing) throw Error("Wait for the draft to finish.");
        if (c.type !== "edit") {
          if (
            j.error ||
            j.draftError ||
            unapplied(d, answersFor(db, j.id, read(db, j.run), d)).length ||
            (j.profileVersion ?? 0) !== (db.profile().revision ?? 0)
          )
            throw Error("Update the draft before exporting.");
          return shell.save((demo ? "FICTIONAL SAMPLE\n" : exampleNotice(j)) + exportResponse(d));
        }
        if (c.run !== d.run) throw Error("The draft changed. Reopen the section before editing.");
        db.put("response", j.id, edit(d, c.section, c.text, Date.now(), c.accept));
        return;
      }
      case "profile": {
        const saved = db.get<Settings>("settings", "profile");
        const custom = saved?.id === "company";
        if ((custom || db.get("manager", "local")) && !manager)
          throw Error("Unlock the saved profile to edit it.");
        const settings: Settings = {
          id: "company",
          owner: c.owner,
          revision: (saved?.revision ?? 0) + 1,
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
        if (!custom || c.password) {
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
        if (!connected) throw Error("Connect ChatGPT to check bid documents.");
        const old = c.id ? jobFor(c.id) : undefined;
        if (old?.pending || old?.writing) throw Error("This bid is still being checked.");
        const docs = [...(old?.documents ?? [])];
        const attached = c.attach ? await shell.attach() : [];
        if (c.attach && !attached.length) return;
        const links = c.urls.map((url) => ({
          key: keyFor(url),
          title: documentTitle(new URL(url)),
          url,
        }));
        const id = old?.id ?? links[0]?.key ?? attached[0]?.key;
        if (!id) throw Error("Add a PDF link or attach a document.");
        if (!old && real.get("job", id))
          throw Error("This packet already exists. Add revisions from its brief.");
        for (const doc of [...links, ...attached])
          if (!docs.some((d) => d.key === doc.key)) docs.push(doc);
        if (!docs.length) throw Error("Add a document.");
        const search = real.get<Search>("search", "latest");
        const listing =
          !old && !search?.running
            ? search?.leads.find((lead) => [...c.urls, ...c.references].includes(lead.url))
            : old?.listing;
        const job: Job = {
          ...old,
          listing,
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
        if (j.writing) await drafts.stop(j);
        else if (j.pending) await stack.engine.client.workflow.getHandle(j.pending).cancel();
        return;
      }
      case "archive":
      case "restore":
      case "seen": {
        const j = jobFor(c.id);
        if (j.pending || j.writing) throw Error("Stop the check first.");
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
          d = currentDraft(db, j.id),
          q = brief && questionSet(brief, d).find((o) => o.question === c.question);
        if (!brief || !q || j.pending)
          throw Error("Wait for the current check and confirm the question again.");
        const previous = db.get<{ answer: string }>("answer", answerKey(j.id, q.question));
        const choice = db.get<Choice>("choice", j.id);
        if (!demo && (j.error || (j.profileVersion ?? 0) !== (db.profile().revision ?? 0)))
          throw Error("Recheck this bid before answering.");
        if (c.evidence && JSON.stringify(c.evidence) !== JSON.stringify(q.claimIds))
          throw Error("The evidence changed. Review the latest recommendation.");
        if (
          choice &&
          d?.cases.find((c) => c.question === q.question)?.level !== "background" &&
          previous?.answer !== c.answer
        ) {
          db.put("choice", j.id, { ...choice, review: true });
          db.note({
            about: j.id,
            who: "desk",
            what: "Decision reopened after an answer",
            detail: q.question,
            atMs: Date.now(),
          });
        }
        db.put("answer", answerKey(j.id, q.question), {
          answer: c.answer,
          claims: q.claimIds,
          context: "internal" in q && q.internal ? decisionContext(d) : undefined,
        });
        db.note({
          about: j.id,
          who: j.owner,
          what: `Answered ${q.question}`,
          detail: c.answer,
          atMs: Date.now(),
        });
        if (demo) demoDraft(db, j.id, Date.now());
        else if (connected && !j.error)
          void drafts.start(j.id).catch((e) => shell.notify(j.title, reason(e)));
        else
          db.put("job", j.id, {
            ...j,
            draftError: "Reconnect and refresh the response to apply your answer.",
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
      case "export": {
        const j = jobFor(c.id);
        await shell.save(
          (demo ? "DEMO • Fictional records\n" : exampleNotice(j)) +
            summary(item(db, j, pacific(Date.now()))),
        );
        return;
      }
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
      await stack.close().finally(closeLedgers);
    },
  };
}
