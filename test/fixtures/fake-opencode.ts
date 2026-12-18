// A stand-in for the OpenCode binary: `serve --hostname H --port P`, with the handful of
// endpoints the app uses. It keeps its state in the data folder the app gives it, as the
// real one does, and a test can leave instructions there in fake.json.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const data = process.env.XDG_DATA_HOME as string;
const password = process.env.OPENCODE_SERVER_PASSWORD;
// Where the real one keeps the sign-in.
mkdirSync(join(data, "opencode"), { recursive: true });
const authFile = join(data, "opencode", "auth.json");
const instructions = existsSync(join(data, "fake.json"))
  ? (JSON.parse(readFileSync(join(data, "fake.json"), "utf8")) as {
      limitFirst?: number;
      refuseModel?: string;
      park?: boolean;
      slowMs?: number;
    })
  : {};
let messages = 0;
const signedInAtStart = existsSync(authFile) && readFileSync(authFile, "utf8") !== "";
// One conversation per session, as in the real one: jobs run side by side.
const conversations = new Map<string, unknown[]>();

const reply = (prompt: string) => {
  if (prompt.includes("Bid Deck / assess") && prompt.includes("Capacity fixture")) {
    const rec = {
      stance: "Check the crew before committing",
      risk: "Overtime raises cost",
      opportunity: "An open week reduces cost",
      unknown: "Availability",
      reverse: "Pass if the crew is committed",
      alternatives: ["Delay until the lead confirms"],
      sources: [1],
    };
    const match = prompt.match(/Decision IDs: (\[[0-9,]+\])/);
    const info = {
      ...rec,
      title: "Crew availability",
      sections: ["pricing"],
      level: "blocking",
      options: [{ answer: "Crew is free", effect: "Use normal rates" }],
    };
    if (match)
      return JSON.stringify({
        items: (JSON.parse(match[1]) as number[]).map((index) => ({
          ...info,
          index,
          title: ["Lift cost", "Service area", "Crew availability"][index - 1],
          sections: index === 2 ? ["scope"] : ["pricing"],
        })),
      });
    return JSON.stringify({
      ...rec,
      extra: [{ ...info, question: "Can we staff the job?", why: "One crew is listed." }],
    });
  }
  if (prompt.includes("Bid Deck / write") && prompt.includes("Capacity fixture")) {
    return JSON.stringify({
      text: prompt.includes("Crew is free")
        ? "Regular rates, subject to final pricing."
        : "Estimate pending.",
      missing: "",
      sources: [1],
    });
  }
  if (prompt.includes("Bid Deck / assess"))
    return JSON.stringify({
      stance: "Estimate the rigging",
      opportunity: "Base scope matches",
      risk: "Confirm timing",
      unknown: "Crew dates",
      reverse: "Pass if dates conflict",
      alternatives: ["Wait for schedule"],
      sources: [1],
    });
  if (prompt.includes("Bid Deck / verify"))
    return JSON.stringify({ supported: true, complete: true, reason: "Matches scope." });
  if (prompt.includes("Bid Deck / audit")) return JSON.stringify({ issues: ["Check timing."] });
  if (prompt.includes("Bid Deck / discuss"))
    return JSON.stringify({ answer: "Confirm crew dates before committing.", sources: [1] });
  if (prompt.includes("Bid Deck / "))
    return JSON.stringify({ text: "We will provide stage rigging.", missing: "", sources: [1] });
  if (prompt.includes("Rank leads by work"))
    return JSON.stringify({
      matches: [{ index: 1, strong: true, why: "The listing names rigging." }],
    });
  if (prompt.includes("topics a bid brief")) return '{"topics":["scope"]}';
  if (
    prompt.includes("The question you are reading for") &&
    prompt.includes("Stage rigging is part of this base bid.")
  )
    return '{"claims":[{"text":"Stage rigging is in the base bid.","quote":"Stage rigging is part of this base bid.","site":"","event":"","when":""}]}';
  if (prompt.includes("Write only scope."))
    return '{"scope":[{"work":"Stage rigging","basis":"base bid","claims":[1]}]}';
  if (prompt.includes("Write only open.") && prompt.includes("Festival lifts"))
    return JSON.stringify({
      open: [
        { question: "Who provides lifts?", why: "Rental cost", claims: [1] },
        { question: "Does our service area extend this far?", why: "Travel", claims: [1] },
      ],
    });
  if (prompt.includes("Write only open.")) return '{"open":[]}';
  if (prompt.includes("Write only recommendation."))
    return '{"recommendation":{"action":"review for estimate","reason":"Stage rigging","claims":[1]}}';
  if (prompt.includes('{"perspectives"')) {
    return '{"matters": ["Running costs", "Noise"], "asked": ["A recommendation"]}';
  }
  if (prompt.includes("Reply with the markdown only")) return "### Recommendation\nIt is fine.";
  if (prompt.includes('{"questions"')) {
    // Only a question that invites it is answered with a question.
    const questions = prompt.includes("Ask me first")
      ? [{ question: "Ducted or ductless?", options: ["Ducted", "Ductless"], assumption: "Ducted" }]
      : [];
    return JSON.stringify({ questions });
  }
  if (prompt.includes('{"coverage"')) return '{"coverage": "settled"}';
  if (prompt.includes('{"topics"')) return '{"topics": ["costs", "risks"]}';
  if (prompt.includes('{"claims"')) {
    return '{"claims": [{"text": "It is fine.", "quote": "The page says so."}]}';
  }
  if (prompt.includes('{"supported"')) return '{"supported": true}';
  if (prompt.includes('{"verdict": "backed"')) return '{"verdict": "backed", "problem": ""}';
  if (prompt.includes('{"searches"')) return '{"searches": []}';
  if (prompt.includes('{"parked"')) {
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
    return JSON.stringify({ parked });
  }
  if (prompt.includes("Write the section")) {
    return "### What was found\nIt is fine, says [a page](https://example.com/a).";
  }
  if (prompt.includes('{"pairs"')) return '{"pairs": []}';
  if (prompt.includes('{"parts"')) return '{"parts": []}';
  const answer = prompt.includes("The owner decided: Gas") ? "Go with gas." : "It depends.";
  return JSON.stringify({
    answer,
    findings: [{ text: "It is fine.", urls: ["https://example.com/a"] }],
    assumed: [],
    unconfirmed: [],
  });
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
    writeFileSync(authFile, JSON.stringify({ openai: { type: "oauth", access: "good" } }));
    return send(true);
  }
  if (route === "DELETE /auth/openai") {
    writeFileSync(authFile, "");
    return send(true);
  }
  if (route === "POST /session") return send({ id: `ses_${Date.now()}_${Math.random()}` });
  if (request.method === "DELETE" && url.pathname.startsWith("/session/")) return send(true);
  if (request.method === "GET" && url.pathname.endsWith("/message"))
    return send(conversations.get(url.pathname) ?? []);
  if (request.method === "POST" && url.pathname.endsWith("/message")) {
    messages += 1;
    if (instructions.slowMs) await new Promise((done) => setTimeout(done, instructions.slowMs));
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
      parts: [{ type: "step-start" }, { type: "text", text: reply(body.parts[0].text) }],
    };
    conversations.set(url.pathname, [
      { info: {}, parts: [{ type: "text", text: body.parts[0].text }] },
      ...(body.agent === "reader" ? [{ info: {}, parts: [read] }] : []),
      last,
    ]);
    return send(last);
  }
  send({}, 404);
}).listen(port, "127.0.0.1");
