import { executeChild, proxyActivities, workflowInfo } from "@temporalio/workflow";
import { patiently } from "../../../kit/workflow/patience.ts";
import type { Activities } from "./activities.ts";
import { rounds } from "./checklist.ts";
import {
  type FileInput,
  type PacketInput,
  queues,
  READING,
  type Section,
  sectionId,
  sections,
} from "./types.ts";

/** How many pages of one file are worked on at once. */
const PAGES_AT_ONCE = 12;
const MOST_RESTS = 30;
const retry = { maximumAttempts: 4 } as const;

function steps() {
  const queue = queues(workflowInfo().taskQueue);
  // A step that stops reporting in (the computer slept, the worker died) is tried again
  // without waiting out its whole time limit.
  const watched = { retry, heartbeatTimeout: "40 seconds" } as const;
  return {
    large: proxyActivities<Activities>({ startToCloseTimeout: "12 minutes", ...watched }),
    small: proxyActivities<Activities>({
      taskQueue: queue.small,
      startToCloseTimeout: "6 minutes",
      ...watched,
    }),
    local: proxyActivities<Activities>({ startToCloseTimeout: "1 minute" }),
  };
}

/** A step that waits out the usage limit, noting each rest in the step log. */
function patient(runId: string, scope: string, restMs: number) {
  const { local } = steps();
  return <T>(step: () => Promise<T>) =>
    patiently(step, {
      restMs,
      mostRests: MOST_RESTS,
      resting: (minutes, rest) => local.rest({ runId, stepId: `${scope}:rest${rest}`, minutes }),
    });
}

/**
 * One version of one document: every page with text is sorted by topic, read for each
 * topic it bears on, and each claim checked against its passage. Steps are named by the
 * file's contents, so a version worked through before costs nothing here.
 */
export async function checkFile(input: FileInput): Promise<void> {
  const { small, local } = steps();
  const wait = patient(input.runId, `${input.runId}:${input.fileId}`, input.restMs);
  const { pageIds } = await local.readablePages({ fileId: input.fileId });
  const page = async (pageId: string) => {
    const base = { runId: input.runId, pageId };
    const sorted = await Promise.all(
      rounds.map((round) => {
        const stepId = `screen:r${input.reading ?? READING}:${round === 1 ? "" : `s${round}:`}${pageId}`;
        return wait(() => small.screen({ ...base, stepId, round }));
      }),
    );
    const topics = sorted.flatMap((one) => one.topics);
    await Promise.all(
      topics.map(async (topic) => {
        const stepId = `read:r${input.reading ?? READING}:${pageId}:${topic}`;
        const { claimIds } = await wait(() => small.read({ ...base, stepId, topic }));
        await Promise.all(
          claimIds.map((claimId) =>
            wait(() => small.check({ runId: input.runId, stepId: `check:${claimId}`, claimId })),
          ),
        );
      }),
    );
  };
  for (let at = 0; at < pageIds.length; at += PAGES_AT_ONCE) {
    await Promise.all(pageIds.slice(at, at + PAGES_AT_ONCE).map(page));
  }
}

/**
 * One check of a solicitation: fetch its documents, work through any version not seen
 * before, compare the documents where more than one speaks, and write the brief. When
 * nothing has changed since the last check, the last brief stands.
 */
export async function checkPacket(input: PacketInput): Promise<void> {
  const { large, small, local } = steps();
  const { runId, solicitationId, restMs } = input;
  const wait = patient(runId, runId, restMs);
  try {
    // One at a time and in the order listed: a listing gives its documents oldest first,
    // and that order is what "an earlier document" means when they are compared.
    const collected: Awaited<ReturnType<typeof large.collect>>[] = [];
    for (const document of input.documents) {
      const stepId = `${runId}:collect:${document.key}`;
      collected.push(await large.collect({ runId, stepId, solicitationId, document }));
    }
    const fileIds = collected.map((one) => one.fileId);
    const { changed } = await local.settle({ runId, solicitationId, fileIds });
    if (!changed && (await local.standBy({ runId, solicitationId })).stood) {
      if (!input.desktop) await local.route({ runId, solicitationId });
      await local.finish({ runId });
      return;
    }
    await Promise.all(
      collected
        .filter((one) => one.status !== "unavailable")
        .map((one) =>
          executeChild(checkFile, {
            workflowId: `${runId}:${one.fileId}`,
            args: [{ runId, fileId: one.fileId, reading: input.reading, restMs }],
          }),
        ),
    );
    const { topics } = await local.comparable({ solicitationId });
    await Promise.all(
      topics.map((topic) =>
        wait(() =>
          large.compare({ runId, stepId: `${runId}:compare:${topic}`, solicitationId, topic }),
        ),
      ),
    );
    const write = (section: Section) =>
      wait(() =>
        large.brief({
          runId,
          solicitationId,
          section,
          stepId: sectionId(runId, section),
          asOf: input.asOf,
        }),
      );
    await Promise.all(sections.map(write));
    await write("open");
    await write("recommendation");
    if (!input.desktop) {
      const { changeIds } = await local.movable({ solicitationId });
      await Promise.all(
        changeIds.map((changeId) => {
          const stepId = `situate:r${input.reading ?? READING}:${changeId}`;
          return wait(() => small.situate({ runId, stepId, solicitationId, changeId }));
        }),
      );
      await local.route({ runId, solicitationId });
    }
    await local.finish({ runId });
  } catch (error) {
    await local.finish({ runId, failure: (error as Error).message });
    throw error;
  }
}

export async function prepareResponse(input: {
  jobId: string;
  runId: string;
  sections: string[];
  discussion?: boolean;
  batches?: number;
}) {
  const { large, local } = steps();
  const { jobId, runId } = input;
  const wait = patient(runId, runId, 1200000);
  const run = (
    phase: "inspect" | "write" | "verify" | "assess" | "audit" | "discuss",
    section?: string,
  ) => wait(() => large.analyze({ runId, jobId, phase, section }));
  try {
    if (input.discussion) await run("discuss");
    else {
      const results = await Promise.allSettled([
        run("assess"),
        ...Array.from({ length: input.batches ?? 0 }, (_, i) => run("assess", `batch-${i}`)),
        ...input.sections.map(async (id) => {
          await run("inspect", id);
          await run("write", id);
          await run("verify", id);
        }),
      ]);
      await run("audit");
      const failure = results.find((r) => r.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
    }
    await local.finish({ runId });
  } catch (error) {
    await local.finish({ runId, failure: (error as Error).message });
    throw error;
  }
}

export async function discoverBids(input: { runId: string; date: string; web: boolean }) {
  const { large, local } = steps();
  await large.discover(input);
  await local.finish({ runId: input.runId });
}
