import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { systemEnvironment } from "../engine/process.ts";
import {
  type ModelClient,
  ModelError,
  type ModelFailure,
  type ModelReply,
  type ModelRequest,
} from "./model.ts";

/**
 * Web search through OpenAI's Codex, which searches with the ChatGPT account itself.
 * OpenCode's own search goes to a free shared service that refuses heavy use.
 */
export interface CodexOptions {
  command: string;
  leadingArgs?: string[];
  /** A folder of the app's own for Codex to keep its files in. */
  home: string;
  /** OpenCode's saved sign-in, which this reads and never changes. */
  signIn: string;
  model: string;
}

const LONGEST_MS = 300_000;

function failureOf(message: string): ModelFailure {
  if (/usage limit|rate limit|quota|\b429\b/i.test(message)) return "usage-limit";
  if (/not logged in|unauthorized|\b401\b|sign in again/i.test(message)) return "not-signed-in";
  return "temporary";
}

/**
 * Hands Codex the sign-in the owner already made in OpenCode. Only the short-lived token
 * is copied: the one that renews the sign-in stays with OpenCode, because it changes on
 * every renewal and two holders would lock each other out.
 */
function shareSignIn(options: CodexOptions): void {
  const saved = existsSync(options.signIn)
    ? (JSON.parse(readFileSync(options.signIn, "utf8") || "{}") as {
        openai?: { access?: string; accountId?: string; expires?: number };
      })
    : {};
  const access = saved.openai?.access;
  if (!access) throw new ModelError("not-signed-in", "ChatGPT is not signed in.");
  // OpenCode renews the token the next time it talks to the model. Until then a search
  // would be refused as if signed out, so it waits and is tried again.
  if ((saved.openai?.expires ?? Number.POSITIVE_INFINITY) < Date.now()) {
    throw new ModelError("temporary", "The ChatGPT sign-in is being renewed.");
  }
  mkdirSync(join(options.home, "workspace"), { recursive: true, mode: 0o700 });
  const file = {
    auth_mode: "chatgpt",
    OPENAI_API_KEY: null,
    tokens: {
      id_token: access,
      access_token: access,
      refresh_token: "",
      account_id: saved.openai?.accountId ?? "",
    },
    last_refresh: new Date().toISOString(),
  };
  writeFileSync(join(options.home, "auth.json"), JSON.stringify(file), { mode: 0o600 });
}

interface Event {
  type?: string;
  message?: string;
  error?: { message?: string };
  item?: { type?: string; text?: string; query?: string; action?: { type?: string } };
}

export function codexSearch(options: CodexOptions): ModelClient {
  const model = options.model.split("/").slice(1).join("/") || options.model;
  const complete = async (request: ModelRequest): Promise<ModelReply> => {
    shareSignIn(options);
    const format: string[] = [];
    if (request.outputSchema) {
      const json = JSON.stringify(request.outputSchema);
      const name = createHash("sha256").update(json).digest("hex");
      const path = join(options.home, `response-${name}.json`);
      if (!existsSync(path)) writeFileSync(path, json, { mode: 0o600 });
      format.push("--output-schema", path);
    }
    const args = [
      ...(options.leadingArgs ?? []),
      "--search",
      "exec",
      "--ephemeral",
      "--skip-git-repo-check",
      "-s",
      "read-only",
      "--disable",
      "shell_tool",
      "-C",
      join(options.home, "workspace"),
      "-m",
      model,
      ...format,
      "--json",
      "-",
    ];
    // Codex gets nothing of this process's environment but a path, and its own folder as home.
    const env = {
      ...systemEnvironment(options.command),
      HOME: options.home,
      // Windows calls the home folder this.
      ...(process.platform === "win32" ? { USERPROFILE: options.home } : {}),
      CODEX_HOME: options.home,
    };
    const child = spawn(options.command, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let errors = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stderr.on("data", (chunk) => {
      errors = (errors + chunk).slice(-2000);
    });
    child.stdin.end(`${request.system}\n\n${request.prompt}`);
    const timer = setTimeout(() => child.kill("SIGKILL"), LONGEST_MS);
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    })
      .catch((error: Error) => {
        throw new ModelError("temporary", `The search runtime did not start: ${error.message}`);
      })
      .finally(() => clearTimeout(timer));

    const events = out
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => {
        try {
          return JSON.parse(line) as Event;
        } catch {
          return {};
        }
      });
    const failed = events.find((event) => event.type === "error" || event.type === "turn.failed");
    if (failed || code !== 0) {
      const words =
        failed?.message ?? failed?.error?.message ?? errors.trim().split("\n").at(-1) ?? "";
      throw new ModelError(failureOf(words), words || "The search runtime stopped early.");
    }
    const items = events
      .filter((event) => event.type === "item.completed")
      .map((event) => event.item ?? {});
    const text = items.filter((item) => item.type === "agent_message").at(-1)?.text ?? "";
    if (!text.trim()) throw new ModelError("temporary", "The search sent an empty reply.");
    const searches = items.filter(
      (item) =>
        item.type === "web_search" &&
        (item.action?.type === "search" || (!item.action && !!item.query)),
    ).length;
    return { text, costUsd: 0, searches, pages: [] };
  };
  return { complete };
}

/** Sends the requests that search the web to `searcher`, and every other one to `main`. */
export function searchingWith(main: ModelClient, searcher: ModelClient): ModelClient {
  return { complete: (request) => (request.search ? searcher : main).complete(request) };
}
