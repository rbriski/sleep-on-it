import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** The most of a page handed on: what a model can usefully be shown in one job. */
const MOST_TEXT = 50_000;
/** How many pages are open at once. Each is a browser window. */
const AT_ONCE = 3;

/**
 * Offers the app's browser to the worker, which is a separate process: it asks for a page
 * by address and gets back the text a person would see. Only this computer can reach it,
 * and only with the token given to the worker.
 */
export async function startPageService(
  read: (url: string) => Promise<{ text: string; status?: number } | null>,
): Promise<{ url: string; token: string; close(): Promise<void> }> {
  const token = randomBytes(24).toString("hex");
  const expected = Buffer.from(`Bearer ${token}`);
  let open = 0;
  const waiting: (() => void)[] = [];
  const turn = async () => {
    if (open >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    else open += 1;
  };
  const done = () => {
    const next = waiting.shift();
    if (next) next();
    else open -= 1;
  };

  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const given = Buffer.from(request.headers.authorization ?? "");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return send(401, {});
    }
    if (request.method !== "POST" || request.url !== "/read") return send(404, {});
    let body = "";
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 10_000) return send(413, {});
    }
    let url: URL;
    try {
      url = new URL((JSON.parse(body) as { url: string }).url);
    } catch {
      return send(400, {});
    }
    // Web pages only: never a file on this computer or another kind of address.
    if (url.protocol !== "https:" && url.protocol !== "http:") return send(400, {});
    await turn();
    try {
      const page = await read(url.href).catch(() => null);
      send(
        page ? 200 : 502,
        page ? { text: page.text.slice(0, MOST_TEXT), status: page.status ?? 200 } : {},
      );
    } finally {
      done();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
