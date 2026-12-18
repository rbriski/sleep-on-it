import { randomUUID } from "node:crypto";
import type { Stack } from "../../../kit/stack/stack.ts";
import { projected } from "../desk/analysis.ts";
import { affected, batchSize } from "../desk/cases.ts";
import type { Ledger } from "../desk/ledger.ts";
import type { Job } from "../desk/portfolio.ts";
import { businessOf } from "../desk/profile.ts";
import {
  beginDraft,
  contextFor,
  type ResponseDraft,
  responseFor,
  samePacket,
} from "../desk/response.ts";
import { TASK_QUEUE } from "../desk/types.ts";
import { answersFor, read } from "./view.ts";

export function writer(
  db: Ledger,
  stack: Stack,
  closed: () => boolean,
  notify: (title: string, message: string) => void,
) {
  type Handle = { result(): Promise<unknown>; cancel(): Promise<unknown> };
  const active = new Map<string, Promise<Handle>>();
  const get = (id: string) => db.get<Job>("job", id);
  const save = (j: Job) => db.put("job", j.id, j);
  async function start(
    id: string,
    mode: "refresh" | "resume" | "discuss" = "refresh",
    question = "",
  ) {
    const j = get(id);
    if (!j || closed()) return;
    if (active.has(id) || (j.writing && mode !== "resume")) {
      if (mode === "discuss") throw Error("Wait for the current check to finish.");
      if (mode === "refresh") save({ ...j, refreshDraft: true });
      return;
    }
    const b = read(db, j.run);
    if (!b || j.pending || j.error) throw Error("Finish checking the documents first.");
    const profile = db.profile();
    const runId = mode === "resume" ? j.writing : randomUUID();
    if (!runId) return;
    const prior = responseFor(db, id);
    let draft: ResponseDraft;
    let changed: string[] | undefined;
    if (mode === "resume") {
      if (!prior) return;
      draft = prior;
    } else {
      if (mode === "discuss") {
        if (!prior) throw Error("Prepare a draft first.");
        draft = {
          ...prior,
          run: runId,
          comments: [
            ...prior.comments.filter((c) => c.earlier || c.answer || c.question !== question),
            { question, answer: "", sources: [], run: runId },
          ],
        };
      } else {
        const basis = contextFor(db, id, b, businessOf(profile), answersFor(db, id, b));
        if (!basis.evidence.length) {
          save({
            ...j,
            draftError: "No cited evidence yet. Add a readable document before drafting.",
          });
          return;
        }
        draft = beginDraft(j.title, runId, basis, prior);
        if (prior && samePacket(prior, basis) && !j.draftError) {
          changed = affected(prior, basis.answers);
          draft.sections = draft.sections.map(
            (p) =>
              (changed?.includes(p.id) ? undefined : prior.sections.find((s) => s.id === p.id)) ??
              p,
          );
        }
      }
    }
    const at = Date.now();
    const budget = (db.get<{ budget: number }>("settings", "profile")?.budget ?? 90) * 60000;
    if (mode !== "resume") {
      db.createRun({
        id: runId,
        question: j.title,
        createdMs: at,
        deadlineMs: at + budget,
        version: 1,
      });
      db.put("response", id, draft);
      save({ ...j, writing: runId, refreshDraft: false, draftError: undefined });
    }
    const discussion =
      mode === "discuss" ||
      (mode === "resume" &&
        (draft.comments.at(-1)?.run === runId || !!db.progress(runId).activity.discuss));
    let error = "";
    try {
      const handle =
        mode === "resume"
          ? Promise.resolve(stack.engine.client.workflow.getHandle(runId))
          : stack.engine.client.workflow.start("prepareResponse", {
              taskQueue: TASK_QUEUE,
              workflowId: runId,
              workflowExecutionTimeout: budget,
              args: [
                {
                  runId,
                  jobId: id,
                  sections: changed ?? draft.sections.map((s) => s.id),
                  batches: Math.ceil(draft.cases.length / batchSize),
                  discussion: mode === "discuss",
                },
              ],
            });
      active.set(id, handle);
      await (await handle).result();
    } catch {
      error = discussion
        ? "The follow-up did not finish. Your draft is unchanged."
        : "Some checks did not finish. Review the partial response or retry.";
    } finally {
      active.delete(id);
    }
    if (closed()) return;
    const latest = get(id);
    if (!latest || latest.writing !== runId) return;
    const final = projected(db, id, draft);
    db.put("response", id, final);
    if (error) db.setRunStatus(runId, "failed", Date.now(), error);
    save({
      ...latest,
      writing: undefined,
      draftError: discussion ? undefined : error || undefined,
    });
    if (latest.refreshDraft) await start(id);
    else
      notify(
        j.title,
        error ||
          (discussion
            ? "The analyst answered your follow-up."
            : "Your response is ready to review."),
      );
  }
  async function stop(j: Job) {
    if (!j.writing) return;
    // A queued answer remains on file. Stopping also cancels its automatic follow-up.
    save({ ...j, refreshDraft: false });
    const handle = await (active.get(j.id) ?? stack.engine.client.workflow.getHandle(j.writing));
    await handle.cancel();
  }
  return { start, stop, busy: () => active.size > 0 };
}
