// One real research step through OpenCode on a ChatGPT subscription. It signs in first if
// this folder has no saved sign-in, and shows whether web search works and how long a
// step takes. Uses .data/app in the repo, separate from the installed app's data.
//
//   npm run live-check -- [model ...]
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { availablePort } from "../src/engine/ports.ts";
import { childEnvironment, startProcess } from "../src/engine/process.ts";
import {
  DEFAULT_MODEL,
  isConnected,
  openCode,
  openCodeService,
  signIn,
  waitForOpenCode,
} from "../src/providers/opencode.ts";
import { investigatePrompt, system } from "../src/research/prompts.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { server, service } = openCodeService({
  command: here("../node_modules/opencode-ai/bin/opencode.exe"),
  root: here("../.data/app/opencode"),
  port: await availablePort(),
  password: randomBytes(24).toString("hex"),
});
const running = startProcess(
  service.command,
  service.args,
  childEnvironment(service.command, service.env),
  service.cwd,
);
// Interrupting the check must not leave OpenCode running.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void running.stop().then(() => process.exit(1)));
}
try {
  await waitForOpenCode(server);
  console.log("OpenCode started.");
  if (!(await isConnected(server))) {
    await signIn(server, (address) => {
      console.log("\nOpen this in your browser and sign in to ChatGPT:\n");
      console.log(address);
      console.log(
        "\nThe browser finishes on localhost port 1455. From another computer, forward it first:\n  ssh -L 1455:localhost:1455 dgx\n\nWaiting up to five minutes…",
      );
    });
  }
  console.log("Signed in with ChatGPT.");
  const question = "Which heat pump should I buy for a 1,900 sq ft house in a cold climate?";
  const topic = "Which air-source heat pump models keep full output at -15°C or below?";
  const models = process.argv.slice(2).length ? process.argv.slice(2) : [DEFAULT_MODEL];
  for (const model of models) {
    const started = Date.now();
    console.log(`\n=== ${model}`);
    try {
      const reply = await openCode({ server, model }).complete({
        purpose: "investigate",
        system,
        prompt: investigatePrompt(question, topic),
        search: true,
      });
      console.log(`took ${Math.round((Date.now() - started) / 1000)} s`);
      console.log(`searches ${reply.searches}, linked sources ${reply.sources.length}`);
      console.log(`cost reported: $${reply.costUsd.toFixed(4)}`);
      console.log(`has a SUMMARY line: ${reply.text.includes("SUMMARY:")}`);
      console.log(`\n${reply.text.slice(0, 1500)}`);
    } catch (error) {
      console.log(`failed after ${Math.round((Date.now() - started) / 1000)} s: ${error}`);
    }
  }
} finally {
  await running.stop();
}
