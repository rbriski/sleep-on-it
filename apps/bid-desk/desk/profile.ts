import { z } from "zod";
import type { Profile } from "./ledger.ts";

const name = z.string().trim().min(1).max(200);
const note = z.string().trim().max(3000).default("");
export const business = z
  .object({
    name,
    offers: z.array(name).min(1).max(40),
    region: z.string().trim().max(500).default(""),
    role: name.default("Supplier"),
    preferences: note,
    qualifications: note,
    capacity: note,
    pricing: note,
    risk: note,
    references: note,
    sources: z
      .array(
        z.url({ protocol: /^https?$/ }).refine((s) => !new URL(s).username && !new URL(s).password),
      )
      .max(20)
      .default([]),
  })
  .strict();
export type Business = z.infer<typeof business>;
export const exampleBusiness: Business = {
  name: "Northline Stage Works",
  offers: [
    "Stage rigging",
    "Stage drapes and curtains",
    "Theatrical lighting",
    "Audiovisual systems",
  ],
  region: "California",
  role: "Specialty subcontractor",
  preferences: "School auditoriums and community theaters. Usually under $100,000.",
  qualifications: "Lead technician holds a CTS credential. Check project-specific licenses.",
  capacity: "One installation crew. Confirm availability before committing to dates.",
  pricing:
    "Cedar High estimate only. Rigging $64,000 and controls $12,000. Quote Q-17 for final electrical connections is $8,000.",
  risk: "Confirm exclusions in writing. Investigate changes to installation responsibilities.",
  references: "14 AV installations including 8 schools. Obtain consent before naming clients.",
  sources: [],
};

export function businessOf(p: Profile): Business {
  return (
    p.business ??
    business.parse({ name: "Your business", offers: p.trades, role: p.role, region: p.territory })
  );
}
