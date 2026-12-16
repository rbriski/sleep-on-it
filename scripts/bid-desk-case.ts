// Runs one of the Bid Desk spec's cases against the real model and prints each brief with
// the passages behind it. The documents come from the fixtures already fetched
// (scripts/bid-desk-fixtures.ts); one that could not be fetched then is unavailable now.
// Nothing is logged in to, paid for or requested.
//
//   npm run bid-desk:case -- AV            every check of the case, in order
//   npm run bid-desk:case -- AV --check 2  one check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import type { Brief } from "../apps/bid-desk/desk/brief.ts";
import { checkSolicitation, startWorkers } from "../apps/bid-desk/desk/desk.ts";
import { Ledger } from "../apps/bid-desk/desk/ledger.ts";
import { type DocumentRef, TASK_QUEUE } from "../apps/bid-desk/desk/types.ts";
import { type Fetched, keepFile } from "../kit/files/files.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../kit/model/opencode.ts";
import { signedIn } from "./signed-in.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { values, positionals } = parseArgs({
  options: { check: { type: "string" } },
  allowPositionals: true,
});
const cases = JSON.parse(
  readFileSync(here("../apps/bid-desk/docs/Bid-Desk-Cases.json"), "utf8"),
) as {
  cases: {
    id: string;
    project: string;
    documents: DocumentRef[];
    checks: { given: string[]; expected: string }[];
  }[];
};
const chosen = cases.cases.find((one) => one.id === positionals[0]);
if (!chosen) {
  console.error(`Name a case: ${cases.cases.map((one) => one.id).join(", ")}`);
  process.exit(2);
}

/** Cases whose files the owner downloaded and attached, because the site refused the desk. */
const SUPPLIED = new Set(["RATES", "CLARIFY"]);
const data = here("../.data/bid-desk");
mkdirSync(`${data}/briefs`, { recursive: true });
const fixtureOf = new Map(
  chosen.documents.map((document) => [
    document.url,
    `${data}/fixtures/${chosen.id}-${document.key}.pdf`,
  ]),
);
const fetch = async (url: string): Promise<Fetched> => {
  const fixture = fixtureOf.get(url);
  if (!fixture || !existsSync(fixture)) {
    return { ok: false, url, reason: "not available when the fixtures were fetched" };
  }
  const kept = keepFile(new Uint8Array(readFileSync(fixture)), `${data}/files`);
  return { ok: true, url, contentType: "application/pdf", ...kept };
};

const ledger = new Ledger(`${data}/ledger.sqlite`);

/** The brief as plain text, each item followed by the passages it rests on. */
function shown(brief: Brief): string {
  const titles = new Map(ledger.files(chosen?.id ?? "").map((file) => [file.id, file.title]));
  const behind = (claimIds: string[]) =>
    claimIds
      .map((id) => {
        const claim = ledger.claim(id);
        if (!claim) return "";
        const page = ledger.page(claim.pageId);
        const quote = claim.quote.replace(/\s+/g, " ");
        return `      > "${quote}" (${titles.get(claim.fileId)}, p. ${page?.number})`;
      })
      .filter(Boolean)
      .join("\n");
  const section = <T extends { claimIds: string[] }>(
    title: string,
    items: T[],
    line: (item: T) => string,
  ) =>
    items.length
      ? `\n${title}\n${items.map((item) => `  - ${line(item)}\n${behind(item.claimIds)}`).join("\n")}`
      : `\n${title}\n  (none)`;
  const s = brief.solicitation;
  return [
    `${s.district} | ${s.number} | ${s.title}`,
    `Coverage: ${brief.coverage}`,
    ...(brief.supplied?.length
      ? [`Supplied by the owner, not fetched: ${brief.supplied.join(", ")}`]
      : []),
    ...(brief.routing ?? []).map((one) => {
      const how =
        one.routing.kind === "routed"
          ? ` to ${one.routing.task.action.to} under ${one.routing.rule.id} v${one.routing.rule.version}, approved by ${one.routing.rule.approver}`
          : "";
      return `Rules: ${one.work} moved from ${one.from} to ${one.to}: ${one.routing.kind}${how}`;
    }),
    `Recommendation: ${brief.recommendation.action}. ${brief.recommendation.reason}`,
    section("Sites", brief.sites, (item) => item.name).replace(/\n {6}>.*/g, ""),
    section("Scope", brief.scope, (i) => `${i.site}: ${i.work} [${i.basis}; ${i.by}]`),
    section(
      "Events",
      brief.events,
      (i) => `${i.name}: ${i.when}${i.mandatory ? " (mandatory)" : ""}`,
    ),
    section("Requirements", brief.requirements, (i) => `${i.text} [${i.when}; binds: ${i.binds}]`),
    section("Changes", brief.changes, (i) => i.text),
    section("Open questions", brief.open, (i) => `${i.question} (${i.why})`),
    section(
      "Named but not checked (unverified)",
      brief.missing ?? [],
      (i) => `${i.document}${i.where ? `: ${i.where}` : ""}`,
    ),
    `\nGaps\n${brief.gaps.map((gap) => `  - ${gap.file}: ${gap.problem}`).join("\n") || "  (none)"}`,
  ].join("\n");
}

await signedIn(async (server) => {
  const model = openCode({
    server,
    model: DEFAULT_MODEL,
    small: FALLBACK_MODEL,
    fallback: FALLBACK_MODEL,
  });
  const env = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: "existing-path", path: here("../vendor/temporal") } },
  });
  const deps = { ledger, model, fetch };
  const workers = await startWorkers({
    connection: env.nativeConnection,
    taskQueue: TASK_QUEUE,
    deps,
    workflows: { workflowsPath: here("../apps/bid-desk/desk/workflows.ts") },
  });
  const running = workers.run();
  try {
    const only = values.check ? Number(values.check) : undefined;
    for (const [index, check] of chosen.checks.entries()) {
      if (only !== undefined && only !== index + 1) continue;
      const started = Date.now();
      const runId = `${chosen.id}-check-${index + 1}-${started}`;
      const documents = chosen.documents
        .filter((document) => check.given.includes(document.key))
        .map((document) => ({ ...document, supplied: SUPPLIED.has(chosen.id) }));
      console.log(`\n===== ${chosen.id} check ${index + 1}: ${check.given.join(", ")} =====`);
      const brief = await checkSolicitation(deps, env.client, TASK_QUEUE, {
        runId,
        solicitationId: chosen.id,
        documents,
        // These are old packets: each is judged as it stood, not against today's date.
        asOf: "the day the latest of these documents was issued",
      });
      const steps = ledger.steps(runId);
      const count = (kind: string) => steps.filter((step) => step.kind === kind).length;
      const text = shown(brief);
      writeFileSync(`${data}/briefs/${chosen.id}-check-${index + 1}.txt`, `${text}\n`);
      writeFileSync(
        `${data}/briefs/${chosen.id}-check-${index + 1}.json`,
        JSON.stringify(brief, null, 2),
      );
      console.log(text);
      console.log(`\nExpected: ${check.expected}`);
      console.log(
        `Took ${Math.round((Date.now() - started) / 1000)} s; new model jobs: ${count("screen")} sorted, ${count("read")} read, ${count("check")} checked, ${count("compare")} compared.`,
      );
    }
  } finally {
    workers.shutdown();
    await running;
    await env.teardown();
    ledger.close();
  }
});
