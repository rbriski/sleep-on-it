import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { type Engine, type EngineOptions, startEngine } from "../engine/engine.ts";
import { availablePort } from "../engine/ports.ts";
import { type OpenCodeServer, openCodeService, waitForOpenCode } from "../model/opencode.ts";
import { startPageService } from "../web/page-service.ts";

export interface StackDeps {
  dataDir: string;
  engine: Pick<EngineOptions, "temporalBinary" | "nodeBinary" | "workerArgs">;
  /** How to start OpenCode, which signs in to ChatGPT and talks to the model. */
  openCode: { command: string; leadingArgs?: string[] };
  /** Codex, which does the web searches. */
  codex: { command: string; leadingArgs?: string[] };
  /**
   * Reads a web page in the app's own browser, giving the text a person would see.
   * Without it the model fetches pages itself, and more sites refuse.
   */
  readPage?(url: string): Promise<{ text: string; status?: number } | null>;
  /** Where ChatGPT says how much of the account's allowance is used. */
  usageUrl?: string;
  /** A model other than the default, as OpenCode names it. */
  model?: string;
}

export interface Stack {
  engine: Engine;
  /** OpenCode, for signing in and out. */
  server: OpenCodeServer;
  /** The file OpenCode keeps the ChatGPT sign-in in. */
  signInFile: string;
  /** OpenCode reads the sign-in only as it starts, so it is started afresh after a change. */
  restartModel(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Starts everything an app's runs stand on: Temporal, the app's worker, OpenCode for the
 * model and, where the app has a browser, the page service. The worker is told where each
 * is through its environment; `stackFromEnv` in worker.ts reads that back.
 */
export async function startStack(deps: StackDeps): Promise<Stack> {
  const { server, service } = openCodeService({
    ...deps.openCode,
    root: join(deps.dataDir, "opencode"),
    port: await availablePort(),
    password: randomBytes(24).toString("hex"),
  });
  const signInFile = join(deps.dataDir, "opencode", "data", "opencode", "auth.json");
  const workerEnv: Record<string, string> = {
    APP_DATA: deps.dataDir,
    OPENCODE_URL: server.url,
    OPENCODE_PASSWORD: server.password,
    OPENCODE_DIRECTORY: server.directory,
    // Codex borrows the sign-in OpenCode keeps here; see model/codex.ts.
    OPENCODE_SIGN_IN: signInFile,
    CODEX_COMMAND: deps.codex.command,
    CODEX_LEADING_ARGS: JSON.stringify(deps.codex.leadingArgs ?? []),
    CODEX_HOME: join(deps.dataDir, "codex"),
  };
  if (deps.model) workerEnv.APP_MODEL = deps.model;
  if (deps.usageUrl) workerEnv.USAGE_URL = deps.usageUrl;
  const pageService = deps.readPage ? await startPageService(deps.readPage) : undefined;
  if (pageService) {
    workerEnv.PAGE_SERVICE_URL = pageService.url;
    workerEnv.PAGE_SERVICE_TOKEN = pageService.token;
  }
  const engine: Engine = await startEngine({
    ...deps.engine,
    dataDir: deps.dataDir,
    services: [service],
    workerEnv,
  });
  const close = async () => {
    await engine.stop();
    await pageService?.close();
  };
  try {
    await waitForOpenCode(server);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    engine,
    server,
    signInFile,
    async restartModel() {
      await engine.restart(service.name);
      await waitForOpenCode(server);
    },
    close,
  };
}
