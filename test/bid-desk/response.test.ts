import assert from "node:assert/strict";
import { test } from "node:test";
import { assess } from "../../apps/bid-desk/desk/analysis.ts";
import { discoveryPrompt, rankLeads } from "../../apps/bid-desk/desk/discovery.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { business, exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";
import {
  contextFor,
  edit,
  exportResponse,
  responseFor,
  revise,
  sectionsFor,
} from "../../apps/bid-desk/desk/response.ts";
import { seed } from "../../apps/bid-desk/host/demo.ts";
import { snapshot } from "../../apps/bid-desk/host/view.ts";

test("profiles keep private context out of public search terms", () => {
  const p = business.parse({
    ...exampleBusiness,
    pricing: "CONFIDENTIAL",
    capacity: "Off in May",
    references: "Acme",
  });
  assert.ok(!business.safeParse({ ...p, offers: [] }).success);
  assert.ok(!business.safeParse({ ...p, sources: ["file:///etc/passwd"] }).success);
  const text = discoveryPrompt(p, "2026-12-18");
  assert.ok(text.includes(p.offers[0]));
  assert.doesNotMatch(text, /CONFIDENTIAL|Off in May|Acme/);
});
test("a weak title or an unknown location never silently eliminates a lead", () => {
  const found = rankLeads(exampleBusiness, [
    { title: "Campus modernization", url: "https://example.org/job" },
    { title: "Stage rigging installation", url: "https://example.org/job.pdf" },
    { title: "Stage rigging installation", url: "https://example.org/job.pdf#page=4" },
    { title: "Not a public lead", url: "javascript:void(0)" },
  ]);
  assert.equal(found.length, 2);
  assert.equal(found[0].title, "Stage rigging installation");
  assert.equal(found[1].match, "Review");
});
test("a decision requires a stance, tradeoffs and a condition that could reverse it", () => {
  const a = {
    stance: "Keep investigating",
    opportunity: "Fits a new market",
    risk: "Overtime could absorb the margin",
    unknown: "Crew availability",
    reverse: "Pass if workers cannot cover both sites",
    alternatives: ["Decline to avoid overtime"],
    sources: [1],
  };
  assert.ok(assess(a, 1));
  for (const key of ["stance", "risk", "opportunity", "reverse", "unknown"])
    assert.equal(assess({ ...a, [key]: " " }, 1), undefined);
  assert.equal(assess({ ...a, sources: [2] }, 1), undefined);
});
test("a manual correction survives regeneration and exporting an unfinished draft does not claim it is complete", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 10);
    const j = snapshot(db, true, false, false, false, 10).jobs[0];
    const draft = responseFor(db, j.id);
    assert.ok(draft);
    const scope = draft.sections.find((s) => s.id === "scope");
    assert.ok(scope?.text);
    const mine = edit(draft, "scope", "Customer provides final connections.", 20);
    const updated = revise(
      mine,
      { ...scope, text: "Price includes wiring.", status: "checked" },
      30,
    );
    const result = updated.sections.find((s) => s.id === "scope");
    assert.equal(result?.text, "Customer provides final connections.");
    assert.equal(result?.status, "review");
    assert.equal(result?.proposal?.text, "Price includes wiring.");
    assert.ok(result?.history.some((v) => v.text === scope.text));
    assert.match(exportResponse(updated), /Customer provides final connections/);
    assert.match(exportResponse(updated), /DRAFT/);
    assert.doesNotMatch(exportResponse(updated), /Price includes wiring/);
  } finally {
    db.close();
  }
});
test("the response uses the current document evidence and same-business decisions as precedent only", () => {
  const db = new Ledger(":memory:");
  try {
    seed(db, 10);
    const [a, b] = snapshot(db, true, false, false, false, 10).jobs;
    assert.ok(a.brief);
    db.put("choice", b.id, { action: "Pass", why: "No capacity in April" });
    const ctx = contextFor(db, a.id, a.brief, exampleBusiness, a.answers);
    assert.ok(ctx.evidence.some((e) => e.claimIds.length));
    assert.ok(JSON.stringify(ctx.precedents).includes("No capacity in April"));
    assert.ok(!JSON.stringify(ctx.evidence).includes("No capacity in April"));
    assert.ok(sectionsFor(ctx).some((s) => s.id === "pricing"));
  } finally {
    db.close();
  }
});
