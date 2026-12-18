import { randomUUID } from "node:crypto";
import type { Stack } from "../../../kit/stack/stack.ts";
import {
  documentsFor,
  documentTitle,
  type Link,
  rankLeads,
  type Search,
} from "../desk/discovery.ts";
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
    const settings = db.profile();
    const profile = businessOf(settings);
    const id = randomUUID(),
      at = Date.now();
    const sources: NonNullable<Search["sources"]> = [...new Set(profile.sources)].map((url) => ({
      url,
      status: "queued",
      added: 0,
    }));
    const seed: Search = {
      id,
      at,
      running: true,
      leads: [],
      errors: [],
      sources,
      phase: "pages",
      web,
      auto,
      profileVersion: settings.revision ?? 0,
    };
    store(seed);
    db.createRun({
      id,
      question: "Find opportunities",
      createdMs: at,
      deadlineMs: at + 900000,
      version: 1,
    });
    try {
      for (const source of sources) {
        const { url } = source;
        source.status = "reading";
        store(seed);
        try {
          const rows = rankLeads(profile, await links(url), url);
          const known = new Set(seed.leads.flatMap(documentsFor).map((l) => l.url));
          const added = rows.filter((l) => !known.has(l.url)).slice(0, 100);
          for (const lead of added)
            if (lead.attachments)
              lead.attachments = lead.attachments.filter((file) => !known.has(file.url));
          seed.leads.push(...added);
          source.status = "read";
          source.added = added.length;
          if (!rows.length) seed.errors.push(`No public links found on ${new URL(url).hostname}.`);
        } catch {
          source.status = "failed";
          seed.errors.push(`Could not read ${new URL(url).hostname}. Check the original posting.`);
        }
        if (closed()) return;
      }
      seed.phase = web ? "web" : "match";
      store(seed);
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
      let remaining = 3;
      for (const lead of result.leads) {
        if (closed() || remaining === 0) return;
        if (lead.match !== "Likely" || !profile.sources.includes(lead.origin)) continue;
        const files = documentsFor(lead);
        if (
          files.length > remaining ||
          !files.every((file) => {
            const url = new URL(file.url);
            return (
              url.protocol === "https:" &&
              url.origin === new URL(lead.origin).origin &&
              /\.pdf$/i.test(url.pathname) &&
              !db.get("job", keyFor(file.url))
            );
          })
        )
          continue;
        remaining -= files.length;
        const key = keyFor(lead.url);
        const job: Job = {
          id: key,
          listing: lead,
          title: lead.title,
          owner: "You",
          frequency: "once",
          documents: files.map(({ url }) => ({
            url,
            title: documentTitle(new URL(url)),
            key: keyFor(url),
          })),
        };
        db.put("job", key, job);
        void start(job);
      }
    } catch {
      if (closed()) return;
      const error = "Search stopped. You can still check a public PDF or attach a file.";
      db.setRunStatus(id, "failed", Date.now(), error);
      const result = latest();
      if (result?.id === id)
        store({ ...result, running: false, errors: [...result.errors, error] });
    }
  };
}
