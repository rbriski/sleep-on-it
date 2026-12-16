import { createHash } from "node:crypto";
import type { Ledger } from "./ledger.ts";

/**
 * How the desk learns a standing rule from repeated human decisions. All of it is plain
 * code over the ledger: no model decides what counts as the same call, when a proposal
 * opens, or what a rule may do.
 */

export interface Actor {
  id: string;
  role: "estimator" | "manager";
}

/** What a rule may do by itself: internal assignment, tagging and reminders. Nothing else. */
const AUTOMATABLE = ["assign", "tag", "remind"] as const;

export interface Action {
  /**
   * `assign`, `tag` and `remind` can become a rule. Anything else (settling scope, waiving
   * a requirement, certifying eligibility, moving a deadline, spending, the bid decision)
   * stays a person's call every time.
   */
  kind: string;
  /** Who it is assigned to, the tag, or what the reminder is for. */
  to: string;
}

export const mayAutomate = (action: Action) =>
  (AUTOMATABLE as readonly string[]).includes(action.kind);

/** The verified facts of a job that a call is made on. */
export interface Situation {
  company: string;
  /** How the company would bid on this job. */
  role: string;
  trade: string;
  /** The kind of call, such as "power responsibility changed". */
  type: string;
  /** The material conditions, each a verified fact. */
  facts: Record<string, string>;
  /** Evidence the call depends on that could not be found. Any here, and a person is asked for it. */
  missing: string[];
  /** Questions the documents leave open. No rule may close them. */
  open: string[];
}

export interface Decision {
  id: string;
  jobId: string;
  by: string;
  atMs: number;
  /** `human` counts toward a rule. `automatic` and `replay` never do. */
  kind: "human" | "automatic" | "replay";
  situation: Situation;
  /** The passages the person was shown. */
  evidence: string[];
  action: Action;
  /** The short reason the estimator confirmed. */
  reason: string;
  /** Their own words, kept as given. */
  words: string;
  /** The policy version in force, and the rule that acted when one did. */
  policyVersion: number;
  rule?: { id: string; version: number; approver: string };
  /** Set by a correction. The record stays; it stops counting. */
  invalidated?: { by: string; why: string; atMs: number };
}

export interface Task {
  id: string;
  jobId: string;
  action: Action;
  /** The decision that opened it. */
  decisionId: string;
  rule?: { id: string; version: number; approver: string };
  /** What the facts were when it was opened. */
  basis: string;
  status: "open" | "review" | "overridden";
  /** Why it needs a look, when it does. */
  flag?: string;
  /** What stays for a person to settle. */
  open: string[];
}

export interface Proposal {
  id: string;
  /** What must all hold for the rule to act. */
  conditions: Omit<Situation, "missing" | "open">;
  action: Action;
  reason: string;
  policyVersion: number;
  /** The decisions it rests on, one per job. */
  decisionIds: string[];
  /** Comparable cases decided the other way. Approval waits until the manager explains them. */
  contrary: string[];
  explained?: { by: string; explanation: string };
  status: "pending" | "approved" | "rejected" | "withdrawn";
  why?: string;
}

export interface Rule {
  id: string;
  version: number;
  proposalId: string;
  conditions: Proposal["conditions"];
  action: Action;
  reason: string;
  author: string;
  approver: string;
  rationale: string;
  effectiveMs: number;
  status: "active" | "paused" | "withdrawn";
  withdrawnMs?: number;
}

/** What the desk does with a job as it arrives. */
export type Routing =
  | { kind: "ask estimator"; why: string }
  | { kind: "ask for evidence"; missing: string[] }
  | { kind: "routed"; task: Task; rule: NonNullable<Task["rule"]>; open: string[] };

/** What a rule would do to one earlier case, without doing it. */
export interface Preview {
  jobId: string;
  matches: boolean;
  /** What a person did on it, when someone has. */
  was?: Action;
  /** True when the rule would do something other than what the person did. */
  changes: boolean;
}

const sorted = (facts: Record<string, string>) =>
  Object.fromEntries(Object.entries(facts).sort(([a], [b]) => a.localeCompare(b)));
const conditionsOf = ({
  company,
  role,
  trade,
  type,
  facts,
}: Situation): Proposal["conditions"] => ({
  company,
  role,
  trade,
  type,
  facts: sorted(facts),
});
/** The same call is the same company, role, trade, kind of call and material conditions. */
const basisOf = (situation: Situation) => JSON.stringify(conditionsOf(situation));
const same = (a: Action, b: Action) => a.kind === b.kind && a.to === b.to;
const short = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 10);

export class Policy {
  private readonly ledger: Ledger;
  private readonly now: () => number;

  constructor(ledger: Ledger, now: () => number = Date.now) {
    this.ledger = ledger;
    this.now = now;
  }

  /** Goes up each time a rule is published, paused or withdrawn. */
  version(): number {
    return this.ledger.get<number>("policy", "version") ?? 0;
  }

  decisions(jobId?: string): Decision[] {
    return this.ledger.all<Decision>("decision").filter((one) => !jobId || one.jobId === jobId);
  }

  tasks(jobId?: string): Task[] {
    return this.ledger.all<Task>("task").filter((one) => !jobId || one.jobId === jobId);
  }

  proposals(): Proposal[] {
    return this.ledger.all<Proposal>("proposal");
  }

  rules(): Rule[] {
    return this.ledger.all<Rule>("rule");
  }

  /** Corrections and overrides, kept as cases to test readers and rules against. */
  tests(): { jobId: string; situation: Situation; expect: string; why: string }[] {
    return this.ledger.all("test");
  }

  /**
   * An estimator's call on one job. It opens its task at once. The second matching call
   * on a different job opens one proposal for the manager; it never starts a rule.
   */
  decide(input: {
    jobId: string;
    by: Actor;
    situation: Situation;
    action: Action;
    reason: string;
    words?: string;
    evidence?: string[];
    /** A test replay: recorded, and nothing else follows from it. */
    replay?: boolean;
  }): { decision: Decision; task?: Task; proposal?: Proposal } {
    const decision = this.record({
      jobId: input.jobId,
      by: input.by.id,
      kind: input.replay ? "replay" : "human",
      situation: input.situation,
      evidence: input.evidence ?? [],
      action: input.action,
      reason: input.reason,
      words: input.words ?? input.reason,
    });
    if (input.replay) return { decision };
    const task = this.open(decision);
    return { decision, task, proposal: this.recount(decision) };
  }

  /** A job arrives, or is looked at again: what happens to it under the policy as it stands. */
  arrive(jobId: string, situation: Situation): Routing {
    if (situation.missing.length) return { kind: "ask for evidence", missing: situation.missing };
    const basis = basisOf(situation);
    const rule = this.rules().find(
      (one) => one.status === "active" && JSON.stringify(one.conditions) === basis,
    );
    if (!rule) {
      const pending = this.proposals().some(
        (one) => one.status === "pending" && JSON.stringify(one.conditions) === basis,
      );
      return {
        kind: "ask estimator",
        why: pending ? "A rule for this is waiting for the manager." : "No rule covers this.",
      };
    }
    const cited = { id: rule.id, version: rule.version, approver: rule.approver };
    const already = this.tasks(jobId).find((task) => same(task.action, rule.action));
    if (already?.rule)
      return { kind: "routed", task: already, rule: already.rule, open: already.open };
    const decision = this.record({
      jobId,
      by: "desk",
      kind: "automatic",
      situation,
      evidence: [],
      action: rule.action,
      reason: rule.reason,
      words: rule.reason,
      rule: cited,
    });
    const task = already ?? this.open(decision);
    return { kind: "routed", task, rule: cited, open: task.open };
  }

  /** What a proposed rule would do to earlier cases and near misses. Creates nothing. */
  preview(proposalId: string, cases: { jobId: string; situation: Situation }[]): Preview[] {
    const proposal = this.proposal(proposalId);
    return cases.map(({ jobId, situation }) => {
      const matches =
        situation.missing.length === 0 &&
        basisOf(situation) === JSON.stringify(proposal.conditions);
      const was = this.vote(jobId)?.action;
      return {
        jobId,
        matches,
        was,
        changes: matches && was !== undefined && !same(was, proposal.action),
      };
    });
  }

  /** Only the manager makes a rule, and only one that assigns, tags or reminds. */
  approve(proposalId: string, by: Actor, rationale: string): Rule {
    this.managerOnly(by, "approve a rule");
    const proposal = this.proposal(proposalId);
    if (proposal.status !== "pending") throw new Error(`Proposal is ${proposal.status}.`);
    if (!mayAutomate(proposal.action)) {
      throw new Error(`A rule may assign, tag or remind. It may not "${proposal.action.kind}".`);
    }
    if (proposal.contrary.length && !proposal.explained) {
      throw new Error("Comparable cases were decided differently. Explain the difference first.");
    }
    const author = this.ledger.get<Decision>("decision", proposal.decisionIds[0])?.by ?? by.id;
    const earlier = this.rules().filter((rule) => rule.proposalId === proposalId);
    const rule: Rule = {
      id: earlier[0]?.id ?? `rule-${new Set(this.rules().map((one) => one.id)).size + 1}`,
      version: earlier.length + 1,
      proposalId,
      conditions: proposal.conditions,
      action: proposal.action,
      reason: proposal.reason,
      author,
      approver: by.id,
      rationale,
      effectiveMs: this.now(),
      status: "active",
    };
    this.ledger.put("rule", `${rule.id}:v${rule.version}`, rule);
    this.ledger.put("proposal", proposal.id, { ...proposal, status: "approved" });
    this.bump();
    this.note(by.id, "approved rule", rule.id, { version: rule.version, rationale });
    return rule;
  }

  /** The policy stays as it is, and the same proposal is not raised again without new evidence. */
  reject(proposalId: string, by: Actor, why: string): void {
    this.managerOnly(by, "reject a proposal");
    this.ledger.put("proposal", proposalId, {
      ...this.proposal(proposalId),
      status: "rejected",
      why,
    });
    this.note(by.id, "rejected proposal", proposalId, { why });
  }

  /** Materially new evidence puts a rejected proposal back in front of the manager. */
  newEvidence(proposalId: string, by: Actor, what: string): void {
    const proposal = this.proposal(proposalId);
    if (proposal.status !== "rejected") return;
    this.ledger.put("proposal", proposalId, { ...proposal, status: "pending", why: undefined });
    this.note(by.id, "new evidence", proposalId, { what });
  }

  /** The manager says why comparable cases went different ways, which unblocks approval. */
  explain(proposalId: string, by: Actor, explanation: string): void {
    this.managerOnly(by, "close a conflict");
    const proposal = this.proposal(proposalId);
    this.ledger.put("proposal", proposalId, { ...proposal, explained: { by: by.id, explanation } });
    this.note(by.id, "explained conflict", proposalId, { explanation });
  }

  /**
   * A decision turns out to rest on a wrong fact. It stays in the history and stops
   * counting; a proposal left with one example is withdrawn. The correction is a test.
   */
  correct(decisionId: string, by: Actor, why: string): void {
    const decision = this.ledger.get<Decision>("decision", decisionId);
    if (!decision) throw new Error(`No decision ${decisionId}`);
    const invalidated = { by: by.id, why, atMs: this.now() };
    this.ledger.put("decision", decisionId, { ...decision, invalidated });
    this.test(decision, "not this call", why);
    this.note(by.id, "corrected decision", decision.jobId, { decisionId, why });
    for (const proposal of this.proposals()) {
      if (proposal.status !== "pending" || !proposal.decisionIds.includes(decisionId)) continue;
      const left = this.votesFor(proposal).map((vote) => vote.id);
      const status = left.length < 2 ? "withdrawn" : "pending";
      const reason = status === "withdrawn" ? "Only one valid example remains." : undefined;
      this.ledger.put("proposal", proposal.id, {
        ...proposal,
        decisionIds: left,
        status,
        why: reason,
      });
    }
  }

  /** The facts of a job changed. Work opened on the old facts is marked for a look, not undone. */
  factsChanged(jobId: string, situation: Situation): Task[] {
    const basis = basisOf(situation);
    return this.tasks(jobId)
      .filter((task) => task.status === "open" && task.basis !== basis)
      .map((task) => {
        const flag = "The facts this rested on have changed.";
        this.note("desk", "marked for review", jobId, { taskId: task.id });
        return this.ledger.put<Task>("task", task.id, { ...task, status: "review", flag });
      });
  }

  /**
   * A person overrules something a rule did. The rule is paused and goes back to the
   * manager; the next case goes to an estimator; the override is kept as a test.
   */
  override(taskId: string, by: Actor, why: string): void {
    const task = this.ledger.get<Task>("task", taskId);
    if (!task?.rule) throw new Error("Only something a rule did can be overridden.");
    this.ledger.put<Task>("task", taskId, { ...task, status: "overridden", flag: why });
    const key = `${task.rule.id}:v${task.rule.version}`;
    const rule = this.ledger.get<Rule>("rule", key);
    if (rule?.status === "active") {
      this.ledger.put<Rule>("rule", key, { ...rule, status: "paused" });
      const proposal = this.proposal(rule.proposalId);
      this.ledger.put("proposal", proposal.id, { ...proposal, status: "pending", why });
      this.bump();
    }
    const decision = this.ledger.get<Decision>("decision", task.decisionId);
    if (decision) this.test(decision, "no automatic action", why);
    this.note(by.id, "overrode rule", task.jobId, { taskId, rule: task.rule, why });
  }

  /**
   * The manager withdraws a rule. An earlier version comes back if there was one. Past
   * decisions keep the version that made them; open work it made is listed and flagged.
   */
  rollBack(ruleId: string, by: Actor, why: string): { affected: Task[] } {
    this.managerOnly(by, "withdraw a rule");
    const versions = this.rules().filter((rule) => rule.id === ruleId);
    const current = versions.findLast((rule) => rule.status !== "withdrawn");
    if (!current) throw new Error(`No rule ${ruleId} in force.`);
    const withdrawn: Rule = { ...current, status: "withdrawn", withdrawnMs: this.now() };
    this.ledger.put("rule", `${ruleId}:v${current.version}`, withdrawn);
    const prior = versions.findLast((rule) => rule.version < current.version);
    if (prior)
      this.ledger.put<Rule>("rule", `${ruleId}:v${prior.version}`, { ...prior, status: "active" });
    this.bump();
    const affected = this.tasks()
      .filter((task) => task.rule?.id === ruleId && task.rule.version === current.version)
      .filter((task) => task.status === "open")
      .map((task) =>
        this.ledger.put<Task>("task", task.id, { ...task, flag: "Its rule was withdrawn." }),
      );
    this.note(by.id, "withdrew rule", ruleId, { version: current.version, why });
    return { affected };
  }

  private proposal(id: string): Proposal {
    const proposal = this.ledger.get<Proposal>("proposal", id);
    if (!proposal) throw new Error(`No proposal ${id}`);
    return proposal;
  }

  private managerOnly(by: Actor, what: string): void {
    if (by.role !== "manager") throw new Error(`Only the manager may ${what}.`);
  }

  private bump(): void {
    this.ledger.put("policy", "version", this.version() + 1);
  }

  private note(who: string, what: string, about: string, detail: unknown): void {
    this.ledger.note({ atMs: this.now(), who, what, about, detail });
  }

  private test(decision: Decision, expect: string, why: string): void {
    const { jobId, situation } = decision;
    this.ledger.put("test", `${decision.id}:${expect}`, { jobId, situation, expect, why });
  }

  private record(input: Omit<Decision, "id" | "atMs" | "policyVersion">): Decision {
    const id = `${input.jobId}:d${this.decisions(input.jobId).length + 1}`;
    const decision: Decision = { ...input, id, atMs: this.now(), policyVersion: this.version() };
    this.ledger.put("decision", id, decision);
    this.note(input.by, `${input.kind} decision`, input.jobId, { id, action: input.action });
    return decision;
  }

  /** One task per job and action, however often the call is repeated. */
  private open(decision: Decision): Task {
    const id = `${decision.jobId}:${decision.action.kind}:${short(decision.action.to)}`;
    const known = this.ledger.get<Task>("task", id);
    if (known) return known;
    return this.ledger.put<Task>("task", id, {
      id,
      jobId: decision.jobId,
      action: decision.action,
      decisionId: decision.id,
      rule: decision.rule,
      basis: basisOf(decision.situation),
      status: "open",
      open: decision.situation.open,
    });
  }

  /** A job's vote: its latest human decision still standing. One job, one vote. */
  private vote(jobId: string): Decision | undefined {
    return this.decisions(jobId).findLast((one) => one.kind === "human" && !one.invalidated);
  }

  private votes(): Decision[] {
    const jobs = [...new Set(this.decisions().map((one) => one.jobId))];
    return jobs
      .map((jobId) => this.vote(jobId))
      .filter((one): one is Decision => one !== undefined);
  }

  /** The votes on the same call under the same policy version, whichever way they went. */
  private comparable(conditions: Proposal["conditions"], policyVersion: number): Decision[] {
    const basis = JSON.stringify(conditions);
    return this.votes().filter(
      (vote) =>
        vote.policyVersion === policyVersion &&
        vote.situation.missing.length === 0 &&
        basisOf(vote.situation) === basis,
    );
  }

  private votesFor(proposal: Proposal): Decision[] {
    return this.comparable(proposal.conditions, proposal.policyVersion).filter(
      (vote) => same(vote.action, proposal.action) && vote.reason === proposal.reason,
    );
  }

  /** After a decision: open, extend or leave alone the proposal it bears on. */
  private recount(decision: Decision): Proposal | undefined {
    const conditions = conditionsOf(decision.situation);
    const comparable = this.comparable(conditions, decision.policyVersion);
    // An opposite call on a comparable case is put before the manager on every proposal it bears on.
    for (const open of this.proposals()) {
      if (open.status !== "pending" || open.policyVersion !== decision.policyVersion) continue;
      if (JSON.stringify(open.conditions) !== JSON.stringify(conditions)) continue;
      const contrary = comparable
        .filter((vote) => !same(vote.action, open.action) || vote.reason !== open.reason)
        .map((vote) => vote.id);
      this.ledger.put("proposal", open.id, { ...open, contrary });
    }
    if (!mayAutomate(decision.action) || decision.situation.missing.length) return undefined;
    const agreeing = comparable.filter(
      (vote) => same(vote.action, decision.action) && vote.reason === decision.reason,
    );
    if (agreeing.length < 2) return undefined;
    const id = `proposal-${short(JSON.stringify([conditions, decision.action, decision.reason, decision.policyVersion]))}`;
    const known = this.ledger.get<Proposal>("proposal", id);
    // Rejected stays rejected until there is new evidence; approved has its rule already.
    if (known && (known.status === "rejected" || known.status === "approved")) return undefined;
    const contrary = comparable.filter((vote) => !agreeing.includes(vote)).map((vote) => vote.id);
    const proposal: Proposal = {
      id,
      conditions,
      action: decision.action,
      reason: decision.reason,
      policyVersion: decision.policyVersion,
      decisionIds: agreeing.map((vote) => vote.id),
      contrary,
      explained: known?.explained,
      status: "pending",
    };
    if (!known) this.note("desk", "opened proposal", id, { decisions: proposal.decisionIds });
    return this.ledger.put("proposal", id, proposal);
  }
}
