// Scores the Checker on its gold set with both models, so the cheaper one is used only
// where it is shown to be good enough.
//
//   npm run eval            both models
//   npm run eval -- small   one of them
//   npm run eval -- --bid-desk small   the Bid Desk prompt and cases
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as bid from "../apps/bid-desk/desk/prompts.ts";
import { checkClaim } from "../apps/sleep-on-it/research/clerks.ts";
import { checkSupport } from "../kit/clerks/quotes.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

interface Case {
  id: string;
  claim: string;
  quote: string;
  supported: boolean;
  /** Why a wrong pair is wrong. */
  kind: string;
}

const evals = fileURLToPath(new URL("../evals/", import.meta.url));
const args = process.argv.slice(2);
const desk = args.includes("--bid-desk");
const suite = desk ? "bid-checker" : "checker";
const cases = readFileSync(`${evals}${suite}.jsonl`, "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line) as Case);
const models = { large: DEFAULT_MODEL, small: FALLBACK_MODEL };
const wanted = args.filter((arg) => arg !== "--bid-desk");
const AT_ONCE = 3;

await signedIn(async (server) => {
  mkdirSync(`${evals}work`, { recursive: true });
  for (const [size, name] of Object.entries(models)) {
    if (wanted.length && !wanted.includes(size)) continue;
    const model = openCode({ server, model: name });
    const modelSize = size === "small" ? "small" : "large";
    const answers: (boolean | null)[] = [];
    const started = Date.now();
    let next = 0;
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        while (next < cases.length) {
          const mine = next++;
          const pair = cases[mine];
          const result = desk
            ? checkSupport(model, {
                system: bid.system,
                size: modelSize,
                prompt: bid.supportPrompt(pair.claim, pair.quote),
              })
            : checkClaim(model, modelSize, pair);
          answers[mine] = await result.catch(() => null);
        }
      }),
    );
    const seconds = (Date.now() - started) / 1000;
    const rows = cases.map((item, i) => ({ ...item, answer: answers[i] }));
    writeFileSync(
      `${evals}work/${suite}-${size}.jsonl`,
      `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`,
    );
    const count = (test: (row: (typeof rows)[number]) => boolean) => rows.filter(test).length;
    const saidYes = count((row) => row.answer === true);
    const wrongYes = count((row) => row.answer === true && !row.supported);
    const rightYes = saidYes - wrongYes;
    const shouldBeYes = count((row) => row.supported);
    console.log(`\n${suite} ${size} (${name}): ${cases.length} pairs in ${Math.round(seconds)} s`);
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
