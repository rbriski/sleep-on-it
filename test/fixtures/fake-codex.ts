// A stand-in for the Codex binary's `exec --json`: it checks the sign-in file it was
// given, notes how it was called, and prints the events the real one prints.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const home = process.env.CODEX_HOME as string;
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
writeFileSync(
  join(home, "fake-call.json"),
  JSON.stringify({ args: process.argv.slice(2), prompt }),
);

const auth = existsSync(join(home, "auth.json"))
  ? JSON.parse(readFileSync(join(home, "auth.json"), "utf8"))
  : undefined;
if (!auth?.tokens?.access_token) {
  console.error("Error: Not logged in. Run `codex login` or set CODEX_API_KEY.");
  process.exit(1);
}
const say = (event: unknown) => console.log(JSON.stringify(event));
say({ type: "thread.started", thread_id: "t" });
say({ type: "turn.started" });
if (auth.tokens.access_token === "limited") {
  say({ type: "error", message: "You've hit your usage limit. Try again later." });
  say({ type: "turn.failed", error: { message: "You've hit your usage limit. Try again later." } });
  process.exit(1);
}
const search = { type: "web_search", action: { type: "search", queries: ["q"] } };
const open = { type: "web_search", action: { type: "open_page", url: "https://example.com/a" } };
say({
  type: "item.completed",
  item: { id: "0", type: "agent_message", text: "Looking.", phase: "commentary" },
});
say({ type: "item.completed", item: { id: "1", ...search } });
say({ type: "item.completed", item: { id: "2", type: "web_search", query: "q" } });
say({ type: "item.completed", item: { id: "3", ...open } });
say({
  type: "item.completed",
  item: {
    id: "4",
    type: "agent_message",
    text: '{"pages": [{"url": "https://example.com/a", "title": "A"}]}',
    phase: "final_answer",
  },
});
say({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
