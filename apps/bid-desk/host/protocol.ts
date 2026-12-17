import { z } from "zod";
import type { Brief } from "../desk/brief.ts";
import { priorities } from "../desk/decision.ts";
import type { FileVersion, Profile } from "../desk/ledger.ts";
import type { Policy, Proposal, Rule, Situation, Task } from "../desk/policy.ts";
import { type Board, basis, type Choice, type Job } from "../desk/portfolio.ts";

const text = z.string().trim().min(1).max(500);
const url = z
  .url({ protocol: /^https?$/ })
  .refine((s) => !new URL(s).username && !new URL(s).password);
const frequency = z.enum(["once", "nightly", "four hours"]);
export const command = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["connect", "disconnect", "demo", "company", "lock", "checkAll"]) }),
  z.object({
    type: z.literal("profile"),
    owner: text,
    backup: text,
    trades: text,
    role: text,
    territory: text,
    priority: z.enum(priorities).optional(),
    credentials: z.string().max(2000),
    lead: z.number().int().min(0).max(120),
    budget: z.number().int().min(5).max(720),
    password: z.string().max(256),
  }),
  z.object({ type: z.literal("unlock"), password: text }),
  z.object({ type: z.literal("board"), title: text, url }),
  z.object({ type: z.enum(["refresh", "unwatch"]), url }),
  z.object({
    type: z.literal("packet"),
    id: text.optional(),
    title: text,
    owner: text,
    urls: z.array(url).max(60),
    frequency,
    attach: z.boolean(),
    references: z.array(url).max(60),
  }),
  z.object({ type: z.enum(["check", "stop", "export", "archive", "restore", "seen"]), id: text }),
  z.object({
    type: z.literal("choice"),
    id: text,
    action: z.enum(["Pursue", "Watch", "Pass"]),
    reason: text,
    owner: text,
    basis: z.enum(basis),
  }),
  z.object({ type: z.literal("answer"), id: text, question: text, answer: text }),
  z.object({
    type: z.literal("assign"),
    id: text,
    index: z.number().int().nonnegative(),
    to: text,
    why: text,
  }),
  z.object({
    type: z.enum(["approve", "reject", "withdraw", "explain", "correct", "override"]),
    id: text,
    why: text,
  }),
  z.object({ type: z.literal("source"), id: text, page: z.number().int().positive() }),
]);
export type Command = z.infer<typeof command>;
export interface Settings extends Profile {
  owner: string;
  backup: string;
  credentials: string;
  lead: number;
  budget: number;
}
export interface Item extends Job {
  brief?: Brief;
  previous?: Brief;
  choice?: Choice;
  sources: Record<string, { file: string; page: number; quote: string; title: string }>;
  files: FileVersion[];
  steps: number;
  doing: string;
  event?: Brief["events"][number];
  situations: Situation[];
  answers: Record<string, string>;
  references?: string[];
}
export interface State {
  demo: boolean;
  manager: boolean;
  connected: boolean;
  configured: boolean;
  busy: boolean;
  now: string;
  settings: Settings;
  jobs: Item[];
  boards: Board[];
  proposals: (Proposal & { preview: ReturnType<Policy["preview"]> })[];
  rules: Rule[];
  tasks: Task[];
  decisions: ReturnType<Policy["decisions"]>;
  history: { who: string; what: string; about: string; atMs: number }[];
}
