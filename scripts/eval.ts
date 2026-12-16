// Scores the Checker on its gold set with both models, so the cheaper one is used only
// where it is shown to be good enough.
//
//   npm run eval            both models
//   npm run eval -- small   one of them
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkClaim } from "../apps/sleep-on-it/research/clerks.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

interface Case {
  id: string;
  claim: string;
  quote: string;
  supported: boolean;
  /** Why a wrong pair is wrong: "number", "stronger", "other-passage". */
  kind: string;
}

const evals = fileURLToPath(new URL("../evals", import.meta.url));
const cases = readFileSync(`${evals}checker.jsonl`, "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line) as Case);
const models = { large: DEFAULT_MODEL, small: FALLBACK_MODEL };
const wanted = process.argv.slice(2);
const AT_ONCE = 3;

await signedIn(async (server) => {
  mkdirSync(`${evals}work`, { recursive: true });
  for (const [size, name] of Object.entries(models)) {
    if (wanted.length && !wanted.includes(size)) continue;
    const model = openCode({ server, model: name });
    const answers: (boolean | null)[] = [];
    const started = Date.now();
    let next = 0;
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        while (next < cases.length) {
          const mine = next++;
          answers[mine] = await checkClaim(model, "large", cases[mine]).catch(() => null);
        }
      }),
    );
    const seconds = (Date.now() - started) / 1000;
    const rows = cases.map((item, i) => ({ ...item, answer: answers[i] }));
    writeFileSync(
      `${evals}work/checker-${size}.jsonl`,
      `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`,
    );
    const count = (test: (row: (typeof rows)[number]) => boolean) => rows.filter(test).length;
    const saidYes = count((row) => row.answer === true);
    const wrongYes = count((row) => row.answer === true && !row.supported);
    const rightYes = saidYes - wrongYes;
    const shouldBeYes = count((row) => row.supported);
    console.log(`\n${size} (${name}): ${cases.length} pairs in ${Math.round(seconds)} s`);
    console.log(
      `  said "supported" ${saidYes} times, wrongly ${wrongYes} (${((100 * wrongYes) / Math.max(1, saidYes)).toFixed(1)}%)`,
    );
    console.log(`  found ${rightYes} of ${shouldBeYes} truly supported pairs`);
    console.log(`  failed to answer: ${count((row) => row.answer === null)}`);
    for (const kind of [...new Set(cases.filter((c) => !c.supported).map((c) => c.kind))]) {
      const ofKind = rows.filter((row) => row.kind === kind && !row.supported);
      console.log(
        `  wrong pairs of kind "${kind}": let through ${ofKind.filter((row) => row.answer === true).length} of ${ofKind.length}`,
      );
    }
  }
});
