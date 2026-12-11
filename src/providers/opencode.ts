import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type ModelClient,
  ModelError,
  type ModelFailure,
  type ModelReply,
  type ModelRequest,
  type Source,
} from "./model.ts";

/** The pinned OpenCode release. Its sign-in and message interfaces are relied on as they are. */
export const OPENCODE_VERSION = "1.19.5";
export const DEFAULT_MODEL = "openai/gpt-6.1-sol";
/** What a free ChatGPT account is served by when it is refused the default. */
export const FALLBACK_MODEL = "openai/gpt-5.6-luna";

/** A running OpenCode server on this computer. */
export interface OpenCodeServer {
  url: string;
  password: string;
  /** The empty folder OpenCode treats as its project. */
  directory: string;
}

const config = {
  permission: { "*": "deny" },
  plugin: [],
  enabled_providers: ["openai"],
  autoupdate: false,
  share: "disabled",
  snapshot: false,
  default_agent: "thinker",
  agent: {
    title: { disable: true },
    thinker: {
      description: "Thinks and writes, with no tools",
      mode: "primary",
      prompt: "You are a careful research assistant.",
      permission: { "*": "deny" },
    },
    researcher: {
      description: "Researches one question on the web",
      mode: "primary",
      prompt: "You are a careful research assistant. Search the web before you answer.",
      permission: { "*": "deny", websearch: "allow", webfetch: "allow" },
    },
    reader: {
      description: "Reads the web pages it is given",
      mode: "primary",
      prompt: "You are a careful reader. Fetch only the pages you are given.",
      permission: { "*": "deny", webfetch: "allow" },
    },
  },
};

/**
 * How to start OpenCode so that everything it keeps (the ChatGPT sign-in included) stays
 * in the app's own folder, and it can do nothing but answer, search and read web pages.
 */
export function openCodeService(options: {
  command: string;
  leadingArgs?: string[];
  root: string;
  port: number;
  password: string;
}) {
  const { root, port, password } = options;
  const directory = join(root, "workspace");
  for (const name of ["config", "data", "cache", "state", "tmp", "workspace"]) {
    mkdirSync(join(root, name), { recursive: true, mode: 0o700 });
  }
  const server: OpenCodeServer = { url: `http://127.0.0.1:${port}`, password, directory };
  return {
    server,
    service: {
      name: "opencode",
      command: options.command,
      args: [
        ...(options.leadingArgs ?? []),
        "serve",
        "--pure",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(port),
      ],
      cwd: directory,
      env: {
        XDG_CONFIG_HOME: join(root, "config"),
        XDG_DATA_HOME: join(root, "data"),
        XDG_CACHE_HOME: join(root, "cache"),
        XDG_STATE_HOME: join(root, "state"),
        TMPDIR: join(root, "tmp"),
        OPENCODE_DISABLE_AUTOUPDATE: "true",
        OPENCODE_DISABLE_MODELS_FETCH: "true",
        OPENCODE_DISABLE_PROJECT_CONFIG: "true",
        OPENCODE_DISABLE_CLAUDE_CODE: "true",
        OPENCODE_DISABLE_EXTERNAL_SKILLS: "true",
        OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER: "true",
        OPENCODE_ENABLE_EXA: "true",
        OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
        OPENCODE_SERVER_PASSWORD: password,
      },
    },
  };
}

async function request(
  server: OpenCodeServer,
  path: string,
  method = "GET",
  body?: unknown,
  timeoutMs = 20_000,
): Promise<unknown> {
  const url = new URL(path, server.url);
  url.searchParams.set("directory", server.directory);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`opencode:${server.password}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ModelError(
      "temporary",
      `The model runtime is not answering: ${(error as Error).message}`,
    );
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => undefined)) as
      | { data?: { message?: string } }
      | undefined;
    const detail = problem?.data?.message ? `: ${problem.data.message}` : ".";
    throw new ModelError(
      "temporary",
      `The model runtime refused a request (${response.status})${detail}`,
    );
  }
  return response.json().catch(() => undefined);
}

export async function waitForOpenCode(server: OpenCodeServer, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const health = (await request(server, "/global/health").catch(() => undefined)) as
      | { healthy?: boolean; version?: string }
      | undefined;
    if (health?.healthy) {
      if (health.version === OPENCODE_VERSION) return;
      throw new Error(
        `OpenCode ${health.version} is installed; this app needs ${OPENCODE_VERSION}.`,
      );
    }
    if (Date.now() > deadline) throw new Error("The model runtime did not start.");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** Whether a ChatGPT account is signed in. */
export async function isConnected(server: OpenCodeServer): Promise<boolean> {
  const providers = (await request(server, "/provider")) as { connected?: string[] };
  return providers.connected?.includes("openai") ?? false;
}

/**
 * Signs in to a ChatGPT subscription. OpenCode owns the browser login and keeps the
 * tokens; this app never sees a password or a key.
 *
 * OpenCode only uses a sign-in it had when it started: afterwards it lists the account as
 * connected but refuses every message. Restart it after this returns.
 */
export async function signIn(
  server: OpenCodeServer,
  open: (address: string) => void | Promise<void>,
): Promise<void> {
  const methods = ((await request(server, "/provider/auth")) as Record<string, unknown>)?.openai;
  const method = Array.isArray(methods)
    ? methods.findIndex(
        (item) => item?.type === "oauth" && item?.label === "ChatGPT Pro/Plus (browser)",
      )
    : -1;
  if (method < 0) throw new Error("ChatGPT sign-in is not available in this version.");
  const path = "/provider/openai/oauth";
  const started = (await request(server, `${path}/authorize`, "POST", { method })) as {
    url?: string;
  };
  if (!started?.url?.startsWith("https://")) throw new Error("ChatGPT sign-in could not start.");
  await open(started.url);
  // OpenCode waits up to five minutes for the browser to come back to it.
  const done = await request(server, `${path}/callback`, "POST", { method }, 330_000);
  if (done !== true) throw new Error("Sign-in did not finish. Nothing was connected.");
}

export async function signOut(server: OpenCodeServer): Promise<void> {
  await request(server, "/auth/openai", "DELETE");
}

interface Part {
  type: string;
  text?: string;
  synthetic?: boolean;
  ignored?: boolean;
  tool?: string;
  state?: { status?: string; input?: { url?: string }; output?: string };
}

interface Message {
  info?: {
    cost?: number;
    error?: { name?: string; data?: { message?: string; statusCode?: number } };
  };
  parts?: Part[];
}

function failureOf(error: NonNullable<NonNullable<Message["info"]>["error"]>): ModelFailure {
  const status = error.data?.statusCode;
  const message = error.data?.message ?? "";
  if (error.name === "ProviderAuthError" || status === 401) return "not-signed-in";
  if (status === 429 || /usage limit|rate limit|quota/i.test(message)) return "usage-limit";
  return "temporary";
}

/** The web pages a note links to, in the order they first appear. */
function linkedSources(text: string): Source[] {
  const sources = new Map<string, Source>();
  for (const [, title, url] of text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
    if (!sources.has(url)) sources.set(url, { url, title });
  }
  return [...sources.values()];
}

/** The account may not use this model, though it may use others. */
class ModelRefused extends ModelError {}

const named = (model: string) => {
  const [providerID, ...rest] = model.split("/");
  return { providerID, modelID: rest.join("/") };
};

/**
 * Asks the model through OpenCode. A free ChatGPT account signs in and is offered every
 * model, then is refused the usual one on its first message. Given a `fallback`, the
 * request is sent again to that smaller model, which is then used from there on.
 */
export function openCode(options: {
  server: OpenCodeServer;
  model: string;
  /** The model for jobs marked small. Without one, every job goes to `model`. */
  small?: string;
  fallback?: string;
}): ModelClient {
  const { server } = options;
  let model = named(options.model);
  let small = options.small ? named(options.small) : undefined;
  let fallback = options.fallback ? named(options.fallback) : undefined;
  const complete = async (request_: ModelRequest): Promise<ModelReply> => {
    try {
      return await ask(request_);
    } catch (error) {
      if (!(error instanceof ModelRefused) || !fallback) throw error;
      model = fallback;
      small = undefined;
      fallback = undefined;
      return ask(request_);
    }
  };
  const ask = async (request_: ModelRequest): Promise<ModelReply> => {
    {
      const session = (await request(server, "/session", "POST", { title: "Sleep On It" })) as {
        id: string;
      };
      const path = `/session/${encodeURIComponent(session.id)}`;
      try {
        const message = (await request(
          server,
          `${path}/message`,
          "POST",
          {
            model: request_.size === "small" && small ? small : model,
            agent: request_.search ? "researcher" : request_.read ? "reader" : "thinker",
            system: request_.system,
            parts: [{ type: "text", text: request_.prompt }],
          },
          300_000,
        )) as Message;
        const error = message.info?.error;
        if (error) {
          const words = error.data?.message ?? "The model reported an error.";
          if (error.name === "APIError" && error.data?.statusCode === 400) {
            throw new ModelRefused("temporary", words);
          }
          throw new ModelError(failureOf(error), words);
        }
        const parts = message.parts ?? [];
        const text = parts
          .filter((part) => part.type === "text" && !part.synthetic && !part.ignored)
          .map((part) => part.text ?? "")
          .join("");
        if (!text.trim()) throw new ModelError("temporary", "The model sent an empty reply.");
        // The reply is the last message of the conversation. The searches behind it are
        // in the messages before it, so count them across the whole conversation.
        const all =
          request_.search || request_.read
            ? ((await request(server, `${path}/message`).catch(() => [])) as Message[])
            : [];
        const tools = all.flatMap((earlier) => earlier.parts ?? []);
        const pages = tools
          .filter(
            (part) =>
              part.type === "tool" &&
              part.tool === "webfetch" &&
              part.state?.status === "completed",
          )
          .map((part) => ({ url: part.state?.input?.url ?? "", text: part.state?.output ?? "" }));
        const searches = tools.filter(
          (part) =>
            part.type === "tool" && part.tool === "websearch" && part.state?.status === "completed",
        ).length;
        return {
          text,
          costUsd: message.info?.cost ?? 0,
          searches,
          sources: linkedSources(text),
          pages,
        };
      } catch (error) {
        // Without a sign-in OpenCode fails in a way that looks like any other fault.
        // Trying again cannot help, so say what is really wrong.
        if (error instanceof ModelError && error.failure === "temporary") {
          if (!(await isConnected(server).catch(() => true))) {
            throw new ModelError("not-signed-in", "ChatGPT is not signed in.");
          }
        }
        throw error;
      } finally {
        // Each step is its own conversation; nothing is kept in OpenCode afterwards.
        await request(server, path, "DELETE").catch(() => undefined);
      }
    }
  };
  return { complete };
}
