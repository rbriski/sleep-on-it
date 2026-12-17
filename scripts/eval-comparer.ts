// Scores the Comparer against evals/comparer.jsonl: pairs of claims from two real runs,
// each labelled conflict, agree or unrelated by a model that did not see the Comparer's
// verdict. Writes each verdict to evals/work/comparer-<size>.jsonl.
//
//   npm run eval:comparer -- [small|large]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { comparePrompt, system } from "../apps/sleep-on-it/research/prompts.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const size = process.argv[2] === "large" ? "large" : "small";
const AT_ONCE = 8;
interface Pair {
  id: string;
  a: string;
  quoteA: string;
  b: string;
  quoteB: string;
  label: string;
}
const pairs = readFileSync(here("../evals/comparer.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as Pair);

await signedIn(async (server) => {
  const model = openCode({ server, model: DEFAULT_MODEL, small: FALLBACK_MODEL });
  const said = new Map<string, string>();
  const one = async (pair: Pair) => {
    const claim = (text: string, quote: string) => ({ text, quote }) as never;
    try {
      const reply = await model.complete({
        purpose: "compare",
        system,
        prompt: comparePrompt(claim(pair.a, pair.quoteA), claim(pair.b, pair.quoteB)),
        search: false,
        size,
      });
      const text = reply.text;
      const verdict = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).verdict;
      said.set(pair.id, String(verdict));
    } catch (error) {
      said.set(pair.id, `failed: ${(error as Error).message.slice(0, 60)}`);
    }
  };
  for (let at = 0; at < pairs.length; at += AT_ONCE) {
    await Promise.all(pairs.slice(at, at + AT_ONCE).map(one));
    console.log(`${Math.min(at + AT_ONCE, pairs.length)} of ${pairs.length}`);
  }
  mkdirSync(here("../evals/work"), { recursive: true });
  writeFileSync(
    here(`../evals/work/comparer-${size}.jsonl`),
    pairs
      .map((p) => JSON.stringify({ id: p.id, label: p.label, verdict: said.get(p.id) }))
      .join("\n"),
  );
  const count = (test: (p: Pair, verdict: string) => boolean) =>
    pairs.filter((p) => test(p, said.get(p.id) ?? "")).length;
  const called = count((_, v) => v === "conflict");
  const real = count((p) => p.label === "conflict");
  const right = count((p, v) => v === "conflict" && p.label === "conflict");
  console.log(`\nThe ${size} model on ${pairs.length} labelled pairs`);
  console.log(`Agrees with the label: ${count((p, v) => v === p.label)}`);
  console.log(`Called conflicts: ${called}, of which the label says conflict: ${right}`);
  console.log(
    `  unrelated: ${count((p, v) => v === "conflict" && p.label === "unrelated")}, agree: ${count((p, v) => v === "conflict" && p.label === "agree")}`,
  );
  console.log(`Labelled conflicts found: ${right} of ${real}`);
  console.log(`Failed: ${count((_, v) => v.startsWith("failed"))}`);
});
