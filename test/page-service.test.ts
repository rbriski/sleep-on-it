import assert from "node:assert/strict";
import { test } from "node:test";
import { startPageService } from "../src/host/page-service.ts";
import { browserPages, usable } from "../src/providers/browser.ts";

const long = "A sentence a person would see on the page. ".repeat(10);

test("the worker is handed the page the app's browser read, cut to what fits one job", async () => {
  const asked: string[] = [];
  const service = await startPageService(async (url) => {
    asked.push(url);
    return { text: url.includes("huge") ? "x".repeat(80_000) : long };
  });
  try {
    const read = browserPages(service);
    assert.deepEqual(await read("https://example.com/a"), {
      url: "https://example.com/a",
      text: long,
    });
    const huge = await read("https://example.com/huge");
    assert.equal(huge !== "gone" && huge?.text.length, 50_000);
    assert.deepEqual(asked, ["https://example.com/a", "https://example.com/huge"]);
  } finally {
    await service.close();
  }
});

test("a page the browser could not read, or that says next to nothing, gives nothing", async () => {
  const service = await startPageService(async (url) => {
    if (url.includes("broken")) throw new Error("crashed");
    return url.includes("refused") ? null : { text: "Access denied." };
  });
  try {
    const read = browserPages(service);
    assert.equal(await read("https://example.com/refused"), null);
    assert.equal(await read("https://example.com/broken"), null);
    assert.equal(await read("https://example.com/wall"), null);
  } finally {
    await service.close();
  }
});

test("only web addresses are read, and only for the holder of the token", async () => {
  let reads = 0;
  const service = await startPageService(async () => {
    reads += 1;
    return { text: long };
  });
  try {
    assert.equal(await browserPages(service)("file:///etc/passwd"), null);
    assert.equal(await browserPages({ ...service, token: "guess" })("https://example.com/"), null);
    const bare = await fetch(`${service.url}/read`, { method: "POST", body: "{}" });
    assert.equal(bare.status, 401);
    assert.equal(reads, 0);
  } finally {
    await service.close();
  }
});

test("no more than three pages are open at once", async () => {
  let open = 0;
  let most = 0;
  const service = await startPageService(async () => {
    most = Math.max(most, ++open);
    await new Promise((resolve) => setTimeout(resolve, 30));
    open -= 1;
    return { text: long };
  });
  try {
    const read = browserPages(service);
    const pages = await Promise.all(
      Array.from({ length: 8 }, (_, i) => read(`https://example.com/${i}`)),
    );
    assert.ok(pages.every(Boolean));
    assert.equal(most, 3);
  } finally {
    await service.close();
  }
});

test("a site's refusal or security check is not taken for the page", () => {
  const pad = " Reference 18.4e3a1b17.1796977200.2f0c9a1 ".repeat(6);
  assert.equal(usable(`Access Denied You don't have permission to access this.${pad}`), false);
  assert.equal(
    usable(`example.com Performing security verification This website uses${pad}`),
    false,
  );
  assert.equal(usable("Short."), false);
  assert.equal(usable(long), true);
  // A long article that happens to mention a captcha is still an article.
  assert.equal(usable(`${long.repeat(5)} The site added a captcha last year.`), true);
});

test("a page its site answers with not found is said to be gone; another refusal gives nothing", async () => {
  const notice = "Page not found. The page you asked for is not here. ".repeat(40);
  const service = await startPageService(async (url) => ({
    text: notice,
    status: url.includes("missing")
      ? 404
      : url.includes("removed")
        ? 410
        : url.includes("barred")
          ? 403
          : 200,
  }));
  try {
    const read = browserPages(service);
    assert.equal(await read("https://example.com/missing"), "gone");
    assert.equal(await read("https://example.com/removed"), "gone");
    assert.equal(await read("https://example.com/barred"), null);
    assert.deepEqual(await read("https://example.com/fine"), {
      url: "https://example.com/fine",
      text: notice,
    });
  } finally {
    await service.close();
  }
});
