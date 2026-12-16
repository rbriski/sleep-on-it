import { join } from "node:path";
import { codexSearch, searchingWith } from "../model/codex.ts";
import type { ModelClient, Page } from "../model/model.ts";
import { DEFAULT_MODEL, FALLBACK_MODEL, openCode } from "../model/opencode.ts";
import { allowance } from "../model/usage.ts";
import { browserPages, type PageReader } from "../web/browser.ts";
import { pdfPage } from "../web/pdf.ts";

export interface WorkerStack {
  /** The app's data folder. */
  dataDir: string;
  model: ModelClient;
  /** Pages read through the app's own browser window, inside the app. */
  pages?: PageReader;
  pdfs(url: string): Promise<Page | null>;
  /** How much of the account's allowance is used, in percent, where there is an address to ask. */
  usedPercent?: () => Promise<number | undefined>;
  temporal: { address?: string; namespace?: string };
}

/** What `startStack` started, as the worker it started is told of it. */
export function stackFromEnv(env: NodeJS.ProcessEnv = process.env): WorkerStack {
  const dataDir = env.APP_DATA;
  if (!dataDir) throw new Error("APP_DATA is not set.");
  // A model the owner chose does every job as it is. Otherwise small jobs go to the smaller
  // model, which also stands in for the usual one on an account that is refused it.
  const chosen = env.APP_MODEL;
  const thinking = openCode({
    server: {
      url: env.OPENCODE_URL ?? "",
      password: env.OPENCODE_PASSWORD ?? "",
      directory: env.OPENCODE_DIRECTORY ?? "",
    },
    model: chosen || DEFAULT_MODEL,
    small: chosen ? undefined : FALLBACK_MODEL,
    fallback: chosen ? undefined : FALLBACK_MODEL,
  });
  // Web searches go through Codex: OpenCode's own search is a free shared service.
  const model: ModelClient = searchingWith(
    thinking,
    codexSearch({
      command: env.CODEX_COMMAND ?? "",
      leadingArgs: JSON.parse(env.CODEX_LEADING_ARGS ?? "[]") as string[],
      home: env.CODEX_HOME ?? join(dataDir, "codex"),
      signIn: env.OPENCODE_SIGN_IN ?? "",
      model: chosen || FALLBACK_MODEL,
    }),
  );
  const usageUrl = env.USAGE_URL;
  return {
    dataDir,
    model,
    pages: env.PAGE_SERVICE_URL
      ? browserPages({ url: env.PAGE_SERVICE_URL, token: env.PAGE_SERVICE_TOKEN ?? "" })
      : undefined,
    pdfs: pdfPage,
    usedPercent: usageUrl
      ? async () => (await allowance(usageUrl, env.OPENCODE_SIGN_IN ?? ""))?.usedPercent
      : undefined,
    temporal: { address: env.TEMPORAL_ADDRESS, namespace: env.TEMPORAL_NAMESPACE },
  };
}
