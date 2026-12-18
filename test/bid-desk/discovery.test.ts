import assert from "node:assert/strict";
import { test } from "node:test";
import { analysisActivities } from "../../apps/bid-desk/desk/analysis.ts";
import { boardLinks, rankLeads, type Search } from "../../apps/bid-desk/desk/discovery.ts";
import { Ledger } from "../../apps/bid-desk/desk/ledger.ts";
import { exampleBusiness } from "../../apps/bid-desk/desk/profile.ts";

const board = "https://district.example/bids";
const website = "https://district.example/s/RFP-Website-Services.pdf";
const p = { ...exampleBusiness, offers: ["Website services"] };

test("three Download RFP buttons keep their project names and separate document links", () => {
  const links = boardLinks(board, [
    { url: website, title: "Download RFP", heading: "RFP – Website services" },
    { url: `${website}#page=2`, title: "Download RFP" },
    { url: `${board}/rebranding.pdf`, title: "Download RFP", heading: "RFP – Rebranding" },
    { url: `${board}/social-media.pdf`, title: "Download RFP", heading: "RFP – Social media" },
    { url: `${board}#main`, title: "Skip to main content" },
    { url: `${board}?oc_lang=es`, title: "Spanish" },
    { url: `${board}/Deputy_Director_Job_Posting.pdf`, title: "Download Application" },
    { url: `${board}/public-meeting-agenda.pdf`, title: "Public meeting agenda" },
  ]);
  const leads = rankLeads(p, links, board);
  assert.equal(links.length, 3);
  assert.deepEqual(
    leads.map((l) => l.title),
    ["RFP – Website services", "RFP – Rebranding", "RFP – Social media"],
  );
  assert.equal(leads[0].url, website);
  assert.equal(leads[0].match, "Likely");
});

test("keep addendum numbers, specific titles and distinct bid IDs, use a readable filename without a heading", () => {
  const links = boardLinks(board, [
    { url: website, title: "Click here" },
    { url: `${board}/documents/add1.pdf`, title: "Addendum 1", heading: "RFP – Website services" },
    { url: `${board}?id=123`, title: "Network equipment RFQ" },
    { url: `${board}?id=124`, title: "IFB for roof replacement" },
    { url: "https://buyer.example/solicitations/2027", title: "Campus renewal" },
    { url: "https://buyer.example/rfq/42", title: "Invitation for quotes" },
    { url: "https://buyer.example/bid%zz.pdf", title: "" },
    { url: "mailto:buyer@example.org", title: "Request bid package" },
  ]);
  assert.equal(links.length, 7);
  assert.match(links[0].title, /Website Services/);
  assert.match(links[1].title, /Website services.*Addendum 1/);
  assert.equal(links[2].title, "Network equipment RFQ");
  assert.equal(links[3].title, "IFB for roof replacement");
  assert.ok(links.every((l) => l.title && !l.url.startsWith("mailto:")));
});

test("the Matching clerk sees the posting name, domain and date but no link parameters or private prices", async () => {
  const db = new Ledger(":memory:");
  try {
    db.setProfile({ ...db.profile(), business: { ...p, pricing: "PRIVATE RATES" } });
    const runId = "live-shape";
    const leads = rankLeads(
      p,
      [{ title: "Download RFP", url: `${website}?ref=PRIVATE-SOURCE` }],
      board,
    );
    db.put<Search>("search", "latest", { id: runId, at: 10, running: true, leads, errors: [] });
    db.createRun({ id: runId, question: "Find bids", createdMs: 10, deadlineMs: 5000, version: 1 });
    let prompt = "";
    await analysisActivities(
      db,
      {
        async complete(r) {
          prompt = r.prompt;
          return {
            text: JSON.stringify({
              matches: [{ index: 1, strong: true, why: "Check the budget." }],
            }),
            pages: [],
            searches: 0,
            costUsd: 0,
          };
        },
      },
      () => 20,
    ).discover({ runId, date: "2026-12-18", web: false });
    assert.match(prompt, /Website Services/);
    assert.match(prompt, /district\.example/);
    assert.match(prompt, /2026-12-18/);
    assert.doesNotMatch(prompt, /PRIVATE/);
    assert.equal(db.get<Search>("search", "latest")?.leads[0].assessed, true);
  } finally {
    db.close();
  }
});

test("one named project with a bid packet and a notice is one match with both PDFs", () => {
  const base = "2027 campus website services renewal";
  const notice = { title: `${base} – Legal Notice`, url: `${board}/legal.pdf` };
  const packet = { title: `${base} - Bid Documents`, url: website };
  const addition = { title: `${base} · Addendum 1`, url: `${board}/update.pdf` };
  const other = {
    title: `2028 campus website services renewal - Legal Notice`,
    url: `${board}/2028.pdf`,
  };
  const leads = rankLeads(p, [notice, packet, addition, other], board);
  assert.equal(leads.length, 2);
  assert.equal(leads[0].url, website);
  assert.equal(leads[0].title, base);
  assert.deepEqual(leads[0].attachments, [notice, addition]);
  assert.equal(leads[1].url, other.url);
  // Neither a shared generic title, competing packets, nor a different host is a safe grouping key.
  for (const rows of [
    [packet, { ...packet, url: `${board}/second.pdf` }, notice],
    [packet, { ...notice, url: "https://remote.example/legal.pdf" }],
    [packet, { ...notice, url: `${board}/legal.html` }],
    [
      { ...packet, title: "Solicitation - Bid Documents" },
      { ...notice, title: "Solicitation - Legal Notice" },
    ],
  ])
    assert.equal(rankLeads(p, rows, board).length, rows.length);
  assert.equal(rankLeads(p, [packet, notice]).length, 2);
});

test("a buyer's directory and council agenda do not crowd out unlabeled proposals", () => {
  const files = [
    "Directory",
    "County Directory (downloadable)",
    "Commissioners Session Current Agenda (downloadable)",
    "Agenda software RFP",
    "Roadway repairs",
    "Bid documents",
  ];
  const links = boardLinks(
    board,
    files.map((title, i) => ({ title, url: `${board}/${i}.pdf` })),
  );
  assert.deepEqual(
    links.map((l) => l.title),
    files.slice(3),
  );
});

test("numbered download labels get the work name from the public PDF without query strings", () => {
  const url =
    "https://district.example/RFP%202027-GA-01%20Snow%20Plowing%20Services.pdf?ref=private";
  const [result] = boardLinks(board, [{ title: "Download Solicitation No. 2027-GA-01", url }]);
  assert.match(result.title, /Snow Plowing Services/);
  assert.match(result.title, /2027-GA-01/);
  assert.doesNotMatch(result.title, /private|%20/);
});
