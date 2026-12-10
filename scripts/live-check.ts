// A real call to OpenRouter that costs a few cents. It shows whether a model can do one
// research step, and whether the cost the app records matches what OpenRouter charges.
//
//   OPENROUTER_API_KEY=... npm run live-check -- [model ...]
import { DEFAULT_MODEL, keyInfo, openRouter } from "../src/providers/openrouter.ts";
import { investigatePrompt, system } from "../src/research/prompts.ts";

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey)
  throw new Error("Set OPENROUTER_API_KEY to a key you are happy to spend a few cents on.");
const models = process.argv.slice(2).length ? process.argv.slice(2) : [DEFAULT_MODEL];
const question = "Which heat pump should I buy for a 1,900 sq ft house in a cold climate?";
const topic = "Which air-source heat pump models are rated to keep full output at -15°C or below?";

for (const model of models) {
  const before = (await keyInfo({ apiKey })).usedUsd;
  const started = Date.now();
  const reply = await openRouter({ apiKey, model }).complete({
    purpose: "investigate",
    system,
    prompt: investigatePrompt(question, topic),
    search: true,
  });
  // OpenRouter settles a request's cost a moment after it finishes.
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const charged = (await keyInfo({ apiKey })).usedUsd - before;
  console.log(`\n=== ${model}`);
  console.log(`took ${Math.round((Date.now() - started) / 1000)} s`);
  console.log(`cost reported with the reply: $${reply.costUsd.toFixed(4)}`);
  console.log(`charged to the key:           $${charged.toFixed(4)}`);
  console.log(`searches ${reply.searches}, sources ${reply.sources.length}`);
  console.log(`has a SUMMARY line: ${reply.text.includes("SUMMARY:")}`);
  console.log(`\n${reply.text.slice(0, 1200)}`);
}
