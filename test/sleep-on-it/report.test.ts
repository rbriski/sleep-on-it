import assert from "node:assert/strict";
import { test } from "node:test";
import { findingsOf, layOut } from "../../apps/sleep-on-it/research/report.ts";
import type { Page } from "../../apps/sleep-on-it/store/store.ts";

const page = (url: string, title = ""): Page => ({
  id: url,
  runId: "r",
  subId: "s",
  url,
  title,
  status: "read",
});

test("a finding backed by pages on separate sites says so, and counts as well backed", () => {
  const laid = layOut(
    {
      answer: " Go. ",
      findings: [
        { text: "Ferries run daily.", urls: ["https://a.example/1", "https://b.example/2"] },
        { text: "It costs 40.", urls: ["https://a.example/1", "https://a.example/1"] },
        { text: "Nobody said this.", urls: ["https://made-up.example/"] },
      ],
      assumed: [{ assumption: "Two weeks.", otherwise: "With ten days, drop the last stop." }],
      unconfirmed: [],
    },
    ["### Ferries\nDetail."],
    [page("https://a.example/1", "Ferry times"), page("https://b.example/2")],
  );
  assert.equal(laid.findings, 3);
  assert.equal(laid.wellBacked, 1);
  assert.equal(
    laid.markdown,
    `## The short answer
Go.

## Findings
- Ferries run daily. [Ferry times](https://a.example/1) · [b.example](https://b.example/2) · *2 independent sites*
- It costs 40. [Ferry times](https://a.example/1) · *one source*
- Nobody said this. *no page kept for this*

## What I assumed
- **Two weeks.** With ten days, drop the last stop.

---

## Supporting material
The research behind the findings, part by part. Every fact here was checked against the page it links to.

### Ferries
Detail.`,
  );
  assert.equal(
    findingsOf(laid.markdown).split("\n").at(-1),
    "- **Two weeks.** With ten days, drop the last stop.",
  );
});

test("with no research there is no supporting material", () => {
  const laid = layOut(
    { answer: "Nothing found.", findings: [], assumed: [], unconfirmed: [] },
    [],
    [],
  );
  assert.equal(laid.markdown, "## The short answer\nNothing found.");
});

test("findings that share a topic are laid out under it, in the order topics first appear", () => {
  const laid = layOut(
    {
      answer: "Go.",
      findings: [
        { topic: "Getting there", text: "Ferries run daily.", urls: [] },
        { topic: "Weather", text: "June is dry.", urls: [] },
        { topic: "Getting there", text: "The flight takes 40 minutes.", urls: [] },
        { text: "It costs 40.", urls: [] },
      ],
      assumed: [],
      unconfirmed: [],
    },
    [],
    [],
  );
  assert.equal(laid.findings, 4);
  assert.equal(
    laid.markdown,
    `## The short answer
Go.

## Findings
- It costs 40. *no page kept for this*

### Getting there
- Ferries run daily. *no page kept for this*
- The flight takes 40 minutes. *no page kept for this*

### Weather
- June is dry. *no page kept for this*`,
  );
});

test("what the owner asked to be handed sits under the short answer, above the findings", () => {
  const laid = layOut(
    {
      answer: "Go.",
      delivered: "### The plan\n1. Book.\n2. Go.\n",
      findings: [{ text: "Ferries run daily.", urls: [] }],
      assumed: [],
      unconfirmed: [],
    },
    [],
    [],
  );
  assert.equal(
    laid.markdown,
    `## The short answer
Go.

## What you asked for
### The plan
1. Book.
2. Go.

## Findings
- Ferries run daily. *no page kept for this*`,
  );
});
