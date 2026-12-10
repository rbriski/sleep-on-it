import { createHash } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

interface Seen {
  path: string;
  authorization: string | undefined;
  body: Record<string, unknown>;
}

async function read(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : {};
}

/**
 * A local stand-in for OpenRouter. It answers research prompts well enough for a whole
 * run, hands out one API key for a sign-in code, and can be told to fail.
 */
export async function fakeOpenRouter() {
  const seen: Seen[] = [];
  const state = { status: 200, challenge: "", key: "sk-or-fake" };
  const server = createServer(async (request, response) => {
    const path = request.url ?? "";
    const body = await read(request);
    seen.push({ path, authorization: request.headers.authorization, body });
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (path === "/api/v1/auth/keys") {
      const challenge = createHash("sha256").update(String(body.code_verifier)).digest("base64url");
      if (body.code !== "the-code" || challenge !== state.challenge) {
        return send(400, { error: { code: 400, message: "Invalid code or verifier" } });
      }
      return send(200, { key: state.key });
    }
    if (state.status !== 200) {
      return send(state.status, { error: { code: state.status, message: "Refused" } });
    }
    if (path === "/api/v1/key") {
      return send(200, {
        data: { label: "Sleep On It", limit: 5, limit_remaining: 3.5, usage: 1.5 },
      });
    }
    if (path === "/api/v1/responses") {
      const prompt = String(body.input);
      const searched = Array.isArray(body.tools);
      let text = "## The short answer\nIt depends.";
      if (prompt.includes('{"topics"')) text = '{"topics": ["costs", "risks"]}';
      else if (prompt.includes('{"follow_ups"')) text = '{"follow_ups": [], "parked": []}';
      else if (searched) text = "Found [a page](https://example.com/a).\nSUMMARY: It is fine.";
      return send(200, {
        output: [
          { type: "reasoning", content: [] },
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text,
                annotations: searched
                  ? [
                      { type: "url_citation", url: "https://example.com/a", title: "A page" },
                      { type: "url_citation", url: "https://example.com/a", title: "A page" },
                      { type: "url_citation", url: "https://example.com/b", title: "B page" },
                    ]
                  : [],
              },
            ],
          },
        ],
        usage: {
          cost: 0.0123,
          server_tool_use_details: searched ? { web_search_requests: 2 } : undefined,
        },
      });
    }
    send(404, { error: { code: 404, message: "Not found" } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/api/v1`,
    seen,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
