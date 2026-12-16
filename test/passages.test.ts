import assert from "node:assert/strict";
import { test } from "node:test";
import { passages, without } from "../apps/sleep-on-it/research/passages.ts";

const section = `### Best family dinner choices

**Santorini — Remvi.** Remvi has caldera views; seafood is its specialty. Its menu lists a 450 g sirloin. ([Remvi](https://remvi.example/); [Menu | Remvi](https://remvi.example/menu/)) Reserve ahead for summer. ([Wanderlog](https://wanderlog.example/remvi))

**Chania — Salis.** Salis offers rib-eye. ([Salis](https://salis.example/menu?menu=main)) This is a polished choice.

- Open noon to midnight [Salis](https://salis.example/menu?menu=main).
- Dinner for four costs about €900.`;

test("a section is cut into passages, each ending with the pages it cites", () => {
  assert.deepEqual(passages(section), [
    {
      text: "Remvi has caldera views; seafood is its specialty. Its menu lists a 450 g sirloin. ([Remvi](https://remvi.example/); [Menu | Remvi](https://remvi.example/menu/))",
      urls: ["https://remvi.example/", "https://remvi.example/menu/"],
      label: "Santorini — Remvi.",
    },
    {
      text: "Reserve ahead for summer. ([Wanderlog](https://wanderlog.example/remvi))",
      urls: ["https://wanderlog.example/remvi"],
      label: "Santorini — Remvi.",
    },
    {
      text: "Salis offers rib-eye. ([Salis](https://salis.example/menu?menu=main))",
      urls: ["https://salis.example/menu?menu=main"],
      label: "Chania — Salis.",
    },
    { text: "This is a polished choice.", urls: [], label: "Chania — Salis." },
    {
      text: "Open noon to midnight [Salis](https://salis.example/menu?menu=main).",
      urls: ["https://salis.example/menu?menu=main"],
      label: "",
    },
    { text: "Dinner for four costs about €900.", urls: [], label: "" },
  ]);
});

test("every passage stands in the section word for word", () => {
  for (const passage of passages(section)) assert.ok(section.includes(passage.text));
});

test("an unbacked passage is taken out, and a line left empty goes with it", () => {
  const cut = without(section, [
    "Reserve ahead for summer. ([Wanderlog](https://wanderlog.example/remvi))",
    "Dinner for four costs about €900.",
  ]);
  assert.doesNotMatch(cut, /Reserve ahead|€900/);
  assert.match(cut, /\*\*Santorini — Remvi\.\*\* Remvi has caldera views/);
  assert.match(cut, /- Open noon to midnight/);
  assert.equal(cut.split("\n").filter((line) => line.trim() === "-").length, 0);
});

test("a label whose passages are all gone goes too, and an emptied section says so", () => {
  const short =
    "### Dinner\n\n**Chania — Salis.** Salis offers rib-eye. ([Salis](https://salis.example/))";
  assert.equal(
    without(short, ["Salis offers rib-eye. ([Salis](https://salis.example/))"]),
    "### Dinner\n\nThe research found nothing reliable on this.",
  );
});
