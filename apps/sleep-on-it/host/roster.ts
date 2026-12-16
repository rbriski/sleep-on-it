import { duties, policy } from "../research/policy.ts";
import type { Receipt, StepKind } from "../store/store.ts";
import type { ClerkView } from "./protocol.ts";

const number = (n: number) => n.toLocaleString("en-US");
const count = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

/** What came of a clerk's work in one run, where the run's counts say. */
function outcomeOf(clerk: string, receipt: Receipt): string {
  switch (clerk) {
    case "searcher":
      return count(receipt.searches, "search", "searches");
    case "reader":
      return `${count(receipt.sources, "page")} read, ${count(receipt.claims, "claim")} taken from them`;
    case "checker":
      return `${count(receipt.supported, "claim")} held up, ${number(receipt.claims - receipt.supported)} turned down`;
    case "comparer":
      return `${count(receipt.conflicts, "contradiction")} found`;
    case "coverer":
      return receipt.matters > 0 ? `${receipt.settled} of ${receipt.matters} matters settled` : "";
    case "writer":
      return receipt.cycles.length > 0
        ? `report written ${receipt.cycles.length === 1 ? "once" : `${receipt.cycles.length} times`}`
        : "";
    case "proofreader":
      return `${count(receipt.caught, "statement")} caught saying more than its sources`;
    default:
      return "";
  }
}

/**
 * The clerks, in the order the work flows through them: what each one's job is, what it
 * is given, what it hands back and how it is judged. With a run, also what each did in it.
 */
export function roster(run?: { kinds: StepKind[]; receipt: Receipt }): ClerkView[] {
  return duties.map(([clerk, duty]) => ({
    name: duty.name,
    job: duty.job,
    given: duty.given,
    returns: duty.returns,
    checkedBy: duty.checkedBy,
    model: policy[clerk].size,
    measured: policy[clerk].evidence,
    jobs: run ? run.kinds.filter((kind) => duty.steps.includes(kind)).length : null,
    outcome: run ? outcomeOf(clerk, run.receipt) : "",
  }));
}
