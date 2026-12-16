// Scores the check done after writing. Takes the sections both models wrote in the
// eval:clerks trial, cuts them into passages, and has each model judge every passage
// against the checked claims of the pages it cites. Writes the passages with their
// points to evals/work/proof-cases.jsonl (for labelling) and each model's verdicts
// beside them.
//
//   npm run eval:proof -- <folder of pairs from eval:clerks> [small|large]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { passages } from "../apps/sleep-on-it/research/passages.ts";
import { proofPrompt, system } from "../apps/sleep-on-it/research/prompts.ts";
import { Store } from "../apps/sleep-on-it/store/store.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const folder = process.argv[2];
if (!folder) throw new Error("Give the folder of pairs.");
const wanted = process.argv.slice(3);
const store = new Store(here("../.data/app/sleep-on-it.sqlite"));
const parts: Record<string, string> = {
  "writer-q2": "run-mxj4qvb4:q2",
  "writer-q4": "run-mxj4qvb4:q4",
  "writer-q6": "run-mxj4qvb4:q6",
  "writer-c3.2": "run-mxj4qvb4:c3.2",
  "writer-heat-q3": "run-mxjdlzre:q3",
};
/** The most points shown for a passage that cites no page. */
const MOST_POINTS = 80;

interface ProofCase {
  id: string;
  question: string;
  passage: string;
  label: string;
  points: string[];
}
const cases: ProofCase[] = [];
for (const file of readdirSync(folder).filter((name) => name.startsWith("writer-"))) {
  const name = file.replace(".json", "");
  const [runId] = parts[name].split(":");
  const pages = store.pages(runId);
  const claims = store.claims(runId).filter((claim) => claim.status === "supported");
  const on = (urls: string[]) => {
    const ids = new Set(pages.filter((page) => urls.includes(page.url)).map((page) => page.id));
    return claims.filter((claim) => ids.has(claim.pageId)).map((claim) => claim.text);
  };
  const pair = JSON.parse(readFileSync(`${folder}/${file}`, "utf8")) as Record<string, string>;
  for (const side of ["A", "B"]) {
    const all = passages(pair[side]);
    const cited = [...new Set(all.flatMap((passage) => passage.urls))];
    all.forEach((passage, index) => {
      cases.push({
        id: `${name}-${side}-${index + 1}`,
        question: store.run(runId)?.question ?? "",
        passage: passage.text,
        label: passage.label,
        points: (passage.urls.length ? on(passage.urls) : on(cited)).slice(0, MOST_POINTS),
      });
    });
  }
}
store.close();
writeFileSync(
  here("../evals/work/proof-cases.jsonl"),
  cases.map((line) => JSON.stringify(line)).join("\n"),
);
console.log(`${cases.length} passages`);
const json = (text: string) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));

await signedIn(async (server) => {
  const models = { small: FALLBACK_MODEL, large: DEFAULT_MODEL } as const;
  for (const size of ["small", "large"] as const) {
    if (wanted.length && !wanted.includes(size)) continue;
    const client = openCode({ server, model: models[size] });
    const began = Date.now();
    const out: unknown[] = [];
    const waiting = [...cases];
    const worker = async () => {
      for (let job = waiting.shift(); job; job = waiting.shift()) {
        let verdict = "failed";
        let problem = "";
        try {
          const reply = json(
            (
              await client.complete({
                purpose: "proof",
                system,
                prompt: proofPrompt(job.question, job.passage, job.label, job.points),
                search: false,
                size,
              })
            ).text,
          );
          verdict = reply.verdict;
          problem = reply.problem ?? "";
        } catch (error) {
          problem = (error as Error).message;
        }
        out.push({ id: job.id, verdict, problem });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    writeFileSync(
      here(`../evals/work/proof-${size}.jsonl`),
      out.map((line) => JSON.stringify(line)).join("\n"),
    );
    console.log(`${size}: ${out.length} verdicts in ${Math.round((Date.now() - began) / 1000)} s`);
  }
});
