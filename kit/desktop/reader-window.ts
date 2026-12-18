import { randomBytes } from "node:crypto";
import { BrowserWindow, session } from "electron";

const LOAD_MS = 25_000;
/** Many pages fill in their text with scripts after loading. */
const SETTLE_MS = 2_500;
const CHECKING = /security verification|just a moment|checking your browser/i;
const CHECK_WAITS = 6;

/**
 * Loads one web page in a hidden window and returns the text a person would see. The page
 * is a stranger: it runs shut in the browser's sandbox, in a session of its own that is
 * thrown away, with no way to reach the app, open windows, download files or be granted
 * anything it asks for.
 */
export async function readInBrowser(
  url: string,
  includeLinks = false,
): Promise<{
  text: string;
  status: number;
  links?: { title: string; url: string; heading?: string }[];
} | null> {
  const own = session.fromPartition(`reader-${randomBytes(8).toString("hex")}`, { cache: false });
  own.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
  own.setPermissionCheckHandler(() => false);
  own.on("will-download", (event) => event.preventDefault());
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 1600,
    webPreferences: {
      session: own,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  const contents = window.webContents;
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const web = (address: string) => /^https?:\/\//i.test(address);
  contents.on("will-navigate", (event, address) => {
    if (!web(address)) event.preventDefault();
  });
  contents.on("will-redirect", (event, address) => {
    if (!web(address)) event.preventDefault();
  });
  // What the site answered for the page itself: 200 for a page, 404 for one that is not there.
  let status = 0;
  contents.on("did-navigate", (_event, _address, code) => {
    status = code;
  });
  // The text is there once the page's document is built; pictures, adverts and trackers
  // can go on loading for much longer and are not waited for.
  const built = new Promise<void>((resolve) => {
    contents.once("dom-ready", () => resolve());
    contents.once("did-fail-load", () => resolve());
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LOAD_MS);
  });
  try {
    void contents.loadURL(url).catch(() => {});
    await Promise.race([built, tooLong]);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    const seen = async (): Promise<string> => {
      const text: unknown = await contents.executeJavaScript(
        "document.body ? document.body.innerText : ''",
      );
      return typeof text === "string" ? text : "";
    };
    let text = await seen();
    // A site checking that the visitor is a real browser lets it through after a moment.
    for (let waits = 0; waits < CHECK_WAITS && CHECKING.test(text.slice(0, 400)); waits++) {
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      text = await seen();
    }
    if (!text.trim() || (includeLinks && CHECKING.test(text.slice(0, 400)))) return null;
    if (!includeLinks) return { text, status };
    // Many boards repeat the same download label. Keep a heading from
    // the same group, or the label of this table row, beside that link.
    const links: unknown = await contents.executeJavaScript(String.raw`(() => {
      const links = [], headings = new Map();
      const clean = t => (t || '').replace(/\s+/g,' ').trim().slice(0,300);
      for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],a[href]')) {
        const group = el.closest('article, section, main, nav, aside, footer, header');
        if (!el.matches('a[href]')) {
          if (el.getClientRects().length) headings.set(group, clean(el.innerText));
          continue;
        }
        const row = el.closest('tr');
        const label = row && Array.from(row.cells).find(c => !c.contains(el) && /[a-z]{3}/i.test(c.innerText));
        const heading = row ? clean(label?.innerText) : headings.get(group);
        links.push({url:el.href, title:clean(el.innerText || el.getAttribute('aria-label') || el.title), heading});
        if (links.length >= 3000) break;
      }
      return links;
    })()`);
    return {
      text,
      status,
      links: Array.isArray(links)
        ? links.filter(
            (link) =>
              typeof link?.url === "string" &&
              web(link.url) &&
              typeof link.title === "string" &&
              (link.heading === undefined || typeof link.heading === "string"),
          )
        : [],
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    window.destroy();
    await own.clearStorageData().catch(() => {});
  }
}
