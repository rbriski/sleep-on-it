// Gathers raw material for the gold sets: for a few varied questions, the Searcher finds
// pages and the Reader reads each one with both models. Everything lands in evals/work/
// (not committed: it holds other people's page text).
//
//   npm run eval:collect
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { codexSearch } from "../src/providers/codex.ts";
import type { ModelClient, ModelRequest } from "../src/providers/model.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../src/providers/opencode.ts";
import { findPages, readPage } from "../src/research/clerks.ts";
import { signedIn } from "./signed-in.ts";

const work = fileURLToPath(new URL("../evals/work/", import.meta.url));
const PAGES_EACH = 4;
const AT_ONCE = 2;

const questions: { question: string; parts: string[] }[] = [
  {
    question:
      "Which heat pump should I buy for a 1,900 sq ft house in a cold climate, and what will it really cost to run?",
    parts: [
      "Which air-source heat pump models keep most of their heating output at -15°C or below?",
      "What does a whole-house cold-climate heat pump cost to install in the United States?",
      "How do the running costs of a heat pump compare with a gas furnace in cold climates?",
    ],
  },
  {
    question: "Is it worth replacing a 12-year-old petrol car with a used electric car?",
    parts: [
      "How much battery capacity do used electric cars typically lose after 5 to 8 years?",
      "What does it cost to replace the battery of a popular used electric car?",
      "How do maintenance costs of electric cars compare with petrol cars over time?",
    ],
  },
  {
    question:
      "What are the realistic options for treating plantar fasciitis that has lasted a year?",
    parts: [
      "What does clinical evidence say about shockwave therapy for chronic plantar fasciitis?",
      "How effective are corticosteroid injections for plantar fasciitis, and what are the risks?",
      "What stretching or strengthening programmes have trial evidence for plantar fasciitis?",
    ],
  },
  {
    question:
      "Where should a family of four stay on a 10-day trip to Greece in June, and what will it cost?",
    parts: [
      "What do two-bedroom family suites at luxury resorts in Crete cost per night in June?",
      "How long are ferries from Athens to Naxos and Paros, and how often are they disrupted?",
      "What are the entry requirements for United States citizens visiting Greece?",
    ],
  },
];

/** Keeps the page text of the last reading request, which the clerk does not hand on. */
function remembering(model: ModelClient): ModelClient & { page: () => string } {
  let page = "";
  return {
    page: () => page,
    async complete(request: ModelRequest) {
      const reply = await model.complete(request);
      page = reply.pages.map((fetched) => fetched.text).join("\n");
      return reply;
    },
  };
}

async function inTurn<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < jobs.length) {
        const mine = next++;
        results[mine] = await jobs[mine]();
      }
    }),
  );
  return results;
}

await signedIn(async (server) => {
  mkdirSync(`${work}pages`, { recursive: true });
  const sizes = { large: DEFAULT_MODEL, small: FALLBACK_MODEL };
  const targets: { id: string; question: string; subquestion: string; url: string }[] = [];
  // Searches go through Codex, on the sign-in OpenCode keeps.
  const data = fileURLToPath(new URL("../.data/app/", import.meta.url));
  const searcher = codexSearch({
    command: fileURLToPath(
      new URL(
        "../node_modules/@openai/codex-linux-arm64/vendor/aarch64-unknown-linux-musl/bin/codex",
        import.meta.url,
      ),
    ),
    home: `${data}codex`,
    signIn: `${data}opencode/data/opencode/auth.json`,
    model: FALLBACK_MODEL,
  });
  for (const [q, { question, parts }] of questions.entries()) {
    for (const [p, subquestion] of parts.entries()) {
      const started = Date.now();
      const found = await findPages(searcher, "small", { question, subquestion }).catch((error) => {
        console.log(`search failed: ${error}`);
        return { pages: [], searches: 0 };
      });
      console.log(
        `q${q}.${p}: ${found.pages.length} pages, ${found.searches} searches, ${Math.round((Date.now() - started) / 1000)} s`,
      );
      for (const [i, page] of found.pages.slice(0, PAGES_EACH).entries()) {
        targets.push({ id: `q${q}p${p}u${i}`, question, subquestion, url: page.url });
      }
    }
  }
  writeFileSync(`${work}targets.json`, JSON.stringify(targets, null, 2));

  for (const [size, name] of Object.entries(sizes)) {
    const rows = await inTurn(
      targets.map((target) => async () => {
        const model = remembering(openCode({ server, model: name }));
        const started = Date.now();
        try {
          const result = await readPage(model, "large", target);
          if (size === "large") writeFileSync(`${work}pages/${target.id}.md`, model.page());
          return { ...target, seconds: (Date.now() - started) / 1000, ...result };
        } catch (error) {
          return { ...target, seconds: (Date.now() - started) / 1000, error: String(error) };
        }
      }),
    );
    writeFileSync(
      `${work}reader-${size}.jsonl`,
      `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`,
    );
    const read = rows.filter((row) => "fetched" in row && row.fetched);
    const claims = read.flatMap((row) => ("claims" in row ? row.claims : []));
    console.log(
      `\n${size} (${name}): ${read.length}/${rows.length} pages read, ${claims.length} claims, ` +
        `${claims.filter((claim) => claim.onPage).length} with the quote on the page, ` +
        `${rows.filter((row) => "error" in row).length} errors, ` +
        `${Math.round(rows.reduce((sum, row) => sum + row.seconds, 0) / rows.length)} s per page`,
    );
  }
});
