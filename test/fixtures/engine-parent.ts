// A stand-in for the app: starts an engine and a toy run, then waits to be killed.
import { startEngine } from "../../kit/engine/engine.ts";
import { engineOptions } from "./engine-options.ts";

const [dataDir, marks] = process.argv.slice(2);
const engine = await startEngine(engineOptions(dataDir));
await engine.client.workflow.start("toy", { taskQueue: "toy", workflowId: "toy", args: [marks] });
console.log(JSON.stringify(engine.pids()));
