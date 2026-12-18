import { randomUUID } from "node:crypto";
import type { Stack } from "../../../kit/stack/stack.ts";
import { type Link, rankLeads, type Search } from "../desk/discovery.ts";
import type { Ledger } from "../desk/ledger.ts";
import { type Job, keyFor, pacific } from "../desk/portfolio.ts";
import { businessOf } from "../desk/profile.ts";
import { TASK_QUEUE } from "../desk/types.ts";

export function finder(
  db: Ledger,
  stack: Stack,
  links: (url: string) => Promise<Link[]>,
  closed: () => boolean,
  start: (job: Job) => Promise<void>,
) {
  const latest = () => db.get<Search>("search", "latest");
  const store = (s: Search) => db.put("search", "latest", s);
  const pending = latest();
  if (pending?.running)
    store({
      ...pending,
      running: false,
      errors: [...pending.errors, "Search interrupted. Run it again."],
    });
  return async (web: boolean, auto: boolean) => {
    if (latest()?.running) throw Error("Already searching.");
    const profile = businessOf(db.profile());
    const id = randomUUID(),
      at = Date.now();
    const seed: Search = { id, at, running: true, leads: [], errors: [] };
    store(seed);
    db.createRun({
      id,
      question: "Find opportunities",
      createdMs: at,
      deadlineMs: at + 900000,
      version: 1,
    });
    try {
      for (const url of profile.sources) {
        try {
          const rows = rankLeads(profile, await links(url), url);
          const known = new Set(seed.leads.map((l) => l.url));
          seed.leads.push(...rows.filter((l) => !known.has(l.url)).slice(0, 100));
          if (!rows.length) seed.errors.push(`No public links found on ${new URL(url).hostname}.`);
        } catch {
          seed.errors.push(`Could not read ${new URL(url).hostname}. Check the original posting.`);
        }
        if (closed()) return;
        store(seed);
      }
      const handle = await stack.engine.client.workflow.start("discoverBids", {
        taskQueue: TASK_QUEUE,
        workflowId: id,
        workflowExecutionTimeout: 900000,
        args: [{ runId: id, date: pacific(at).slice(0, 10), web }],
      });
      await handle.result();
      if (closed()) return;
      const result = latest();
      if (!result || result.id !== id) return;
      store({ ...result, running: false });
      if (!auto) return;
      // Only a matching PDF on a user-selected board's own origin may start automatically.
      const queue = result.leads
        .filter(
          (l) =>
            l.match === "Likely" &&
            profile.sources.includes(l.origin) &&
            new URL(l.url).origin === new URL(l.origin).origin &&
            new URL(l.url).protocol === "https:" &&
            /\.pdf$/i.test(new URL(l.url).pathname) &&
            !db.get("job", keyFor(l.url)),
        )
        .slice(0, 3);
      for (const lead of queue) {
        if (closed()) return;
        const key = keyFor(lead.url);
        if (db.get("job", key)) continue;
        const job: Job = {
          id: key,
          origin: lead.origin,
          title: lead.title,
          owner: "You",
          frequency: "once",
          documents: [{ key, url: lead.url, title: lead.title }],
        };
        db.put("job", key, job);
        void start(job);
      }
    } catch {
      if (closed()) return;
      const error = "Search stopped. You can still check a public PDF or attach a file.";
      db.setRunStatus(id, "failed", Date.now(), error);
      store({ ...seed, running: false, errors: [...seed.errors, error] });
    }
  };
}
