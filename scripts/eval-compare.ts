// Tries the Sifter and the Comparer on the checked claims of a real run, to see how many
// contradictions each way of asking finds and whether the Comparer's verdicts hold up.
// Writes what it found to evals/work/compare-<run>.jsonl for labelling.
//
//   npm run eval:compare -- <run id> [small]      (small: the small model does the sifting too)
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { comparePrompt, siftPrompt, system } from "../apps/sleep-on-it/research/prompts.ts";
import { Store } from "../apps/sleep-on-it/store/store.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const runId = process.argv[2];
if (!runId) throw new Error("Give a run id.");
const sifter = process.argv[3] === "small" ? "small" : "large";
const store = new Store(here("../.data/app/sleep-on-it.sqlite"));
const question = store.run(runId)?.question ?? "";
const claims = store.claims(runId).filter((claim) => claim.status === "supported");
const parts = store.subquestions(runId);
const json = (text: string) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));

await signedIn(async (server) => {
  const large = openCode({ server, model: DEFAULT_MODEL });
  const small = openCode({ server, model: FALLBACK_MODEL });
  const out: unknown[] = [];
  let candidates = 0;
  let conflicts = 0;
  for (const part of parts) {
    const mine = claims.filter((claim) => claim.subId === part.id);
    if (mine.length < 2) continue;
    const reply = await (sifter === "small" ? small : large).complete({
      purpose: "sift",
      system,
      prompt: siftPrompt(question, part.text, mine),
      search: false,
      size: sifter,
    });
    const pairs = ((json(reply.text).pairs ?? []) as number[][])
      .map(([a, b]) => [mine[a - 1], mine[b - 1]])
      .filter(([a, b]) => a && b && a.pageId !== b.pageId);
    candidates += pairs.length;
    for (const [a, b] of pairs) {
      const verdict = json(
        (
          await small.complete({
            purpose: "compare",
            system,
            prompt: comparePrompt(a, b),
            search: false,
            size: "small",
          })
        ).text,
      ) as { verdict: string; note: string };
      if (verdict.verdict === "conflict") conflicts += 1;
      out.push({
        part: part.text,
        a: a.text,
        quoteA: a.quote,
        b: b.text,
        quoteB: b.quote,
        ...verdict,
      });
    }
    console.log(`${mine.length} claims, ${pairs.length} candidates: ${part.text.slice(0, 70)}`);
  }
  mkdirSync(here("../evals/work"), { recursive: true });
  writeFileSync(
    here(`../evals/work/compare-${runId}${sifter === "small" ? "-small-sifter" : ""}.jsonl`),
    out.map((line) => JSON.stringify(line)).join("\n"),
  );
  console.log(`${parts.length} parts, ${candidates} candidates, ${conflicts} called conflicts`);
});
store.close();
