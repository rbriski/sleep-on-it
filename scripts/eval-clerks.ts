// Runs the jobs given to the large model on both models, from the stored state of real
// runs, so the two answers to the same job can be judged side by side without knowing
// which model wrote which. Writes each pair to evals/work/clerks/ and the key apart.
//
//   npm run eval:clerks
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createActivities } from "../apps/sleep-on-it/research/activities.ts";
import { planPrompt, system } from "../apps/sleep-on-it/research/prompts.ts";
import { Store } from "../apps/sleep-on-it/store/store.ts";
import type { ModelClient } from "../kit/model/model.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const database = here("../.data/app/sleep-on-it.sqlite");
const out = here("../evals/work/clerks");
const GREECE = "run-mxj4qvb4";
const EARLIER = "run-mxina3pj";
const HEAT = "run-mxjdlzre";
type Size = "small" | "large";
type Activities = ReturnType<typeof createActivities>;

interface Case {
  clerk: string;
  name: string;
  /** Changes the copy of the database before the job runs. */
  prepare?: (db: DatabaseSync) => void;
  run: (activities: Activities, model: ModelClient) => Promise<unknown>;
}

const step = (runId: string) => ({ runId, stepId: `trial:${Math.random()}` });
const questions = [
  "Should we replace our 2014 minivan now or keep it two more years? Two kids, about 11,000 miles a year, we could spend up to $45,000.",
  "Is it worth moving a five-person business from QuickBooks Desktop to a cloud accounting system this year?",
  "My father is 78 and lives alone in a two-storey house. What should we change in the house so he can stay there safely?",
];
const cases: Case[] = [
  ...[GREECE, HEAT].map((runId) => ({
    clerk: "planner",
    name: runId,
    run: async (_: Activities, model: ModelClient) => {
      const store = new Store(database);
      const question = store.run(runId)?.question ?? "";
      store.close();
      await model.complete({
        purpose: "plan",
        system,
        prompt: planPrompt(question),
        search: false,
      });
    },
  })),
  ...questions.map((question, index) => ({
    clerk: "planner",
    name: `q${index + 1}`,
    run: async (_: Activities, model: ModelClient) => {
      await model.complete({
        purpose: "plan",
        system,
        prompt: planPrompt(question),
        search: false,
      });
    },
  })),
  ...["q1", "q3", "q5", "q7"].map((part) => ({
    clerk: "gap-finder",
    name: part,
    run: (a: Activities) => a.gap({ ...step(GREECE), subId: `${GREECE}:${part}`, searched: [] }),
  })),
  {
    clerk: "gap-finder",
    name: "heat-q2",
    run: (a) => a.gap({ ...step(HEAT), subId: `${HEAT}:q2`, searched: [] }),
  },
  ...["q2", "q4", "q6", "c3.2"].map((part) => ({
    clerk: "writer",
    name: part,
    run: (a: Activities) => a.write({ ...step(GREECE), subId: `${GREECE}:${part}` }),
  })),
  { clerk: "writer", name: "heat-q3", run: (a) => a.write({ ...step(HEAT), subId: `${HEAT}:q3` }) },
  ...[GREECE, EARLIER, HEAT].flatMap((runId): Case[] => [
    {
      clerk: "decider",
      name: runId,
      // As when the Decider first runs: nothing asked of the owner yet.
      prepare: (db) => db.prepare("DELETE FROM parked WHERE run_id = ?").run(runId),
      run: (a) => a.decide({ ...step(runId), parkedLeft: 3 }),
    },
    {
      clerk: "director",
      name: runId,
      run: (a) => a.direct({ ...step(runId), cycle: 99, aim: "deeper" }),
    },
    {
      clerk: "reporter",
      name: runId,
      run: (a) => a.report({ ...step(runId), kind: "draft", cycle: 99 }),
    },
  ]),
];

mkdirSync(out, { recursive: true });
const key: Record<string, { A: Size; B: Size; seconds: Record<Size, number> }> = {};

await signedIn(async (server) => {
  const clients: Record<Size, ModelClient> = {
    large: openCode({ server, model: DEFAULT_MODEL }),
    small: openCode({ server, model: FALLBACK_MODEL }),
  };
  /** One job on one model, on its own copy of the database. */
  async function attempt(job: Case, size: Size) {
    const folder = mkdtempSync(join(tmpdir(), "clerks-"));
    const copy = join(folder, "copy.sqlite");
    copyFileSync(database, copy);
    if (job.prepare) {
      const db = new DatabaseSync(copy);
      job.prepare(db);
      db.close();
    }
    const store = new Store(copy);
    const seen = { prompt: "", reply: "", error: "" };
    const model: ModelClient = {
      async complete(request) {
        seen.prompt = request.prompt;
        const reply = await clients[size].complete({ ...request, size });
        seen.reply = reply.text;
        return reply;
      },
    };
    const began = Date.now();
    try {
      await job.run(createActivities({ store, model }), model);
    } catch (error) {
      seen.error = (error as Error).message;
    }
    store.close();
    rmSync(folder, { recursive: true });
    return { ...seen, seconds: Math.round((Date.now() - began) / 1000) };
  }

  const waiting = [...cases];
  async function worker() {
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      const [large, small] = await Promise.all([attempt(job, "large"), attempt(job, "small")]);
      const flip = Math.random() < 0.5;
      const [a, b] = flip ? [small, large] : [large, small];
      const id = `${job.clerk}-${job.name}`;
      key[id] = {
        A: flip ? "small" : "large",
        B: flip ? "large" : "small",
        seconds: { large: large.seconds, small: small.seconds },
      };
      writeFileSync(
        `${out}${id}.json`,
        JSON.stringify(
          {
            clerk: job.clerk,
            job: large.prompt || small.prompt,
            A: a.reply,
            errorA: a.error,
            B: b.reply,
            errorB: b.error,
          },
          null,
          1,
        ),
      );
      console.log(
        `${id}: large ${large.seconds} s, small ${small.seconds} s ${large.error || small.error ? "(an error)" : ""}`,
      );
    }
  }
  await Promise.all([worker(), worker(), worker()]);
});
writeFileSync(here("../evals/work/clerks-key.json"), JSON.stringify(key, null, 1));
