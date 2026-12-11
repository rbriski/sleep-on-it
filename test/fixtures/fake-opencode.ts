// A stand-in for the OpenCode binary: `serve --hostname H --port P`, with the handful of
// endpoints the app uses. It keeps its state in the data folder the app gives it, as the
// real one does, and a test can leave instructions there in fake.json.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const data = process.env.XDG_DATA_HOME as string;
const password = process.env.OPENCODE_SERVER_PASSWORD;
const authFile = join(data, "auth.json");
const instructions = existsSync(join(data, "fake.json"))
  ? (JSON.parse(readFileSync(join(data, "fake.json"), "utf8")) as {
      limitFirst?: number;
      refuseModel?: string;
      park?: boolean;
    })
  : {};
let messages = 0;
const signedInAtStart = existsSync(authFile) && readFileSync(authFile, "utf8") !== "";
let conversation: unknown[] = [];

const reply = (prompt: string, searched: boolean) => {
  if (prompt.includes('{"topics"')) return '{"topics": ["costs", "risks"]}';
  if (prompt.includes('{"follow_ups"')) {
    const parked = instructions.park
      ? [
          {
            question: "Gas or electric?",
            options: ["Gas", "Electric"],
            assumption: "Electric",
            why: "Cost.",
          },
        ]
      : [];
    return JSON.stringify({ follow_ups: [], parked });
  }
  if (prompt.includes("The owner decided: Gas")) return "## The short answer\nGo with gas.";
  if (prompt.includes('{"questions"')) return '{"questions": []}';
  if (searched)
    return "Found [a page](https://example.com/a) and [another](https://example.com/b).\nSUMMARY: It is fine.";
  return "## The short answer\nIt depends.";
};

createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const body = text ? JSON.parse(text) : {};
  const url = new URL(request.url ?? "/", "http://localhost");
  const send = (value: unknown, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(value));
  };
  const expected = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
  if (request.headers.authorization !== expected) return send({}, 401);
  const route = `${request.method} ${url.pathname}`;
  appendFileSync(join(data, "fake-calls.jsonl"), `${JSON.stringify({ route, body })}\n`);

  if (route === "GET /global/health") return send({ healthy: true, version: "1.19.5" });
  const signedIn = () => existsSync(authFile) && readFileSync(authFile, "utf8") !== "";
  if (route === "GET /provider") return send({ connected: signedIn() ? ["openai"] : [] });
  if (route === "GET /provider/auth") {
    return send({
      openai: [
        { type: "api", label: "API key" },
        { type: "oauth", label: "ChatGPT Pro/Plus (browser)" },
      ],
    });
  }
  if (route === "POST /provider/openai/oauth/authorize") {
    return send({ url: "https://auth.example/chatgpt", method: "auto" });
  }
  if (route === "POST /provider/openai/oauth/callback") {
    writeFileSync(authFile, "{}");
    return send(true);
  }
  if (route === "DELETE /auth/openai") {
    writeFileSync(authFile, "");
    return send(true);
  }
  if (route === "POST /session") return send({ id: `ses_${Date.now()}_${Math.random()}` });
  if (request.method === "DELETE" && url.pathname.startsWith("/session/")) return send(true);
  if (request.method === "GET" && url.pathname.endsWith("/message")) return send(conversation);
  if (request.method === "POST" && url.pathname.endsWith("/message")) {
    messages += 1;
    // The real one only uses a sign-in it had when it started. Until it is restarted it
    // refuses every message this way, while still listing the account as connected.
    if (!signedInAtStart) {
      return send(
        {
          name: "UnknownError",
          data: { message: "Unexpected server error. Check server logs for details." },
        },
        500,
      );
    }
    if (!signedIn()) {
      return send({
        info: {
          error: {
            name: "ProviderAuthError",
            data: { providerID: "openai", message: "Not signed in" },
          },
        },
        parts: [],
      });
    }
    // What a free ChatGPT account gets when it asks for a model its plan does not include.
    if (body.model?.modelID === instructions.refuseModel) {
      return send({
        info: {
          error: {
            name: "APIError",
            data: { statusCode: 400, message: "The model is not supported with this account." },
          },
        },
        parts: [],
      });
    }
    if (messages <= (instructions.limitFirst ?? 0)) {
      return send({
        info: {
          error: {
            name: "APIError",
            data: {
              message: "You have hit your usage limit.",
              statusCode: 429,
              isRetryable: false,
            },
          },
        },
        parts: [],
      });
    }
    // As in the real one, tool use is in earlier messages and the reply is the last.
    const searched = body.agent === "researcher";
    const search = { type: "tool", tool: "websearch", state: { status: "completed" } };
    const fetched = { type: "tool", tool: "webfetch", state: { status: "completed" } };
    const read = {
      type: "tool",
      tool: "webfetch",
      state: {
        status: "completed",
        input: { url: "https://example.com/a" },
        output: "The page says so.",
      },
    };
    const last = {
      info: { cost: 0 },
      parts: [{ type: "step-start" }, { type: "text", text: reply(body.parts[0].text, searched) }],
    };
    conversation = [
      { info: {}, parts: [{ type: "text", text: body.parts[0].text }] },
      ...(searched ? [{ info: {}, parts: [search, search, fetched] }] : []),
      ...(body.agent === "reader" ? [{ info: {}, parts: [read] }] : []),
      last,
    ];
    return send(last);
  }
  send({}, 404);
}).listen(port, "127.0.0.1");
