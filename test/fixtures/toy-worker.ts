import { fileURLToPath } from "node:url";
import { NativeConnection, Worker } from "@temporalio/worker";
import * as activities from "./toy-activities.ts";

const connection = await NativeConnection.connect({ address: process.env.TEMPORAL_ADDRESS });
const worker = await Worker.create({
  connection,
  namespace: process.env.TEMPORAL_NAMESPACE,
  taskQueue: "toy",
  workflowsPath: fileURLToPath(new URL("./toy-workflows.ts", import.meta.url)),
  activities,
});
await worker.run();
