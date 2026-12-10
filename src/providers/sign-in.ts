import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { OPENROUTER_API } from "./openrouter.ts";

export interface SignInOptions {
  /** Opens the address in the owner's browser. */
  open: (address: string) => void | Promise<void>;
  /** Spend limit suggested for the new key. The owner can change it on OpenRouter's page. */
  limitUsd: number;
  timeoutMs?: number;
  authUrl?: string;
  baseUrl?: string;
}

const donePage = `<!doctype html><meta charset="utf-8"><title>Sleep On It</title>
<body style="font: 18px system-ui; margin: 4em auto; max-width: 28em; text-align: center">
<h1>You're connected</h1><p>Sleep On It has what it needs. You can close this tab.</p>`;

/**
 * Signs in to OpenRouter in the owner's browser and returns an API key for their account.
 * OpenRouter sends the browser back to a page this function serves on this computer; the
 * code it carries is useless without the verifier, which never leaves this process.
 */
export async function signIn(options: SignInOptions): Promise<string> {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("base64url");
  const servers: Server[] = [];
  try {
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Sign-in timed out. Nothing was connected.")),
        options.timeoutMs ?? 600_000,
      );
      timer.unref();
      const handle: Parameters<typeof createServer>[1] = (request, response) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        const got = url.searchParams.get("code");
        if (url.pathname !== "/callback" || !got || url.searchParams.get("state") !== state) {
          response.writeHead(400, { "Content-Type": "text/plain" }).end("Not a sign-in reply.");
          return;
        }
        response.writeHead(200, { "Content-Type": "text/html" }).end(donePage);
        resolve(got);
      };
      const first = createServer(handle);
      servers.push(first);
      first.once("error", reject);
      first.listen(0, "127.0.0.1", () => {
        const { port } = first.address() as AddressInfo;
        // A browser may resolve "localhost" to the IPv6 loopback, so listen there as well.
        const second = createServer(handle);
        servers.push(second);
        second.once("error", () => {});
        second.listen(port, "::1");
        const address = new URL(options.authUrl ?? "https://openrouter.ai/auth");
        address.searchParams.set("callback_url", `http://localhost:${port}/callback`);
        address.searchParams.set("code_challenge", challenge);
        address.searchParams.set("code_challenge_method", "S256");
        address.searchParams.set("state", state);
        address.searchParams.set("key_label", "Sleep On It");
        address.searchParams.set("limit", String(options.limitUsd));
        Promise.resolve(options.open(address.toString())).catch(reject);
      });
    });
    const response = await fetch(`${options.baseUrl ?? OPENROUTER_API}/auth/keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
      signal: AbortSignal.timeout(30_000),
    });
    const { key } = (await response.json().catch(() => ({}))) as { key?: string };
    if (!response.ok || !key) throw new Error("OpenRouter did not issue a key. Try again.");
    return key;
  } finally {
    for (const server of servers) {
      server.close();
      server.closeAllConnections();
    }
  }
}
