// One real planning step through OpenCode on a ChatGPT subscription. It signs in first if
// this folder has no saved sign-in, and shows that the model answers and how long it takes. Uses .data/app in the repo, separate from the installed app's data.
//
//   npm run live-check -- [model ...]
//
// SLEEP_ON_IT_ACCOUNT=free keeps a second sign-in in .data/free, leaving the first alone.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { planPrompt, system } from "../apps/sleep-on-it/research/prompts.ts";
import { availablePort } from "../kit/engine/ports.ts";
import { childEnvironment, startProcess } from "../kit/engine/process.ts";
import {
  DEFAULT_MODEL,
  isConnected,
  openCode,
  openCodeService,
  signIn,
  waitForOpenCode,
} from "../kit/model/opencode.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { server, service } = openCodeService({
  command: here("../node_modules/opencode-ai/bin/opencode.exe"),
  root: here(`../.data/${process.env.SLEEP_ON_IT_ACCOUNT ?? "app"}/opencode`),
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
  const models = process.argv.slice(2).length ? process.argv.slice(2) : [DEFAULT_MODEL];
  for (const model of models) {
    const started = Date.now();
    console.log(`\n=== ${model}`);
    try {
      const reply = await openCode({ server, model }).complete({
        purpose: "plan",
        system,
        prompt: planPrompt(question),
        search: false,
      });
      console.log(`took ${Math.round((Date.now() - started) / 1000)} s`);
      console.log(`\n${reply.text.slice(0, 1500)}`);
    } catch (error) {
      console.log(`failed after ${Math.round((Date.now() - started) / 1000)} s: ${error}`);
    }
  }
} finally {
  await running.stop();
}
