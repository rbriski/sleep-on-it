import { mkdirSync } from "node:fs";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Notification, shell } from "electron";
import { readInBrowser } from "../../../kit/desktop/reader-window.ts";
import { keepFile } from "../../../kit/files/files.ts";
import { start } from "../host/host.ts";

app.setName("Bid Deck");
if (process.platform === "win32") app.setAppUserModelId("com.signalandengine.bid-deck");
const root = app.getAppPath();
const dir =
  app.commandLine.getSwitchValue("user-data-dir") || join(app.getPath("appData"), "Bid Deck");
mkdirSync(dir, { recursive: true, mode: 0o700 });
app.setPath("userData", dir);
const dataDir = join(dir, "data");
const files = join(dataDir, "files");
const bin = join(process.resourcesPath, "bin");
const win = process.platform === "win32";
const tool = (name: string) => join(bin, name + (win ? ".exe" : ""));
let main: BrowserWindow | undefined;
let host: Awaited<ReturnType<typeof start>> | undefined;
let closing = false;
function create() {
  const w = new BrowserWindow({
    title: "Bid Deck",
    width: 1220,
    height: 850,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: "#f6f7fa",
    webPreferences: {
      preload: join(root, "dist/preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  main = w;
  if (process.platform !== "darwin") w.removeMenu();
  w.webContents.session.setPermissionRequestHandler((_w, _p, answer) => answer(false));
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.on("closed", () => {
    main = undefined;
  });
  void w.loadFile(join(root, "dist/ui/index.html"));
}
function trusted(e: Electron.IpcMainInvokeEvent) {
  return !!main && e.sender === main.webContents && e.senderFrame === main.webContents.mainFrame;
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    main?.show();
    main?.focus();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    if (!main && !closing) create();
  });
  let starting: Promise<void>;
  app.on("before-quit", (event) => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    void Promise.resolve(starting)
      .then(() => host?.close())
      .finally(() => app.quit());
  });
  void app.whenReady().then(() => {
    mkdirSync(files, { recursive: true, mode: 0o700 });
    ipcMain.handle("deck:profile", async (event) => {
      if (!trusted(event)) throw Error("Select a business profile from Bid Deck.");
      const result = await dialog.showOpenDialog({
        properties: ["openFile"],
        filters: [{ name: "Business profile", extensions: ["json"] }],
      });
      const path = result.filePaths[0];
      if (!path || result.canceled) return;
      if (!/\.json$/i.test(path) || (await stat(path)).size > 250000)
        throw Error("Choose a JSON profile under 250 KB.");
      return (await readFile(path, "utf8")).replace(/^\uFEFF/, "");
    });
    ipcMain.handle("deck:copy", (event, text: unknown) => {
      if (!trusted(event) || typeof text !== "string" || text.length > 100000)
        throw Error("Could not copy this question.");
      clipboard.writeText(text);
    });
    ipcMain.handle("deck:state", (event) => (trusted(event) ? host?.state() : undefined));
    ipcMain.handle("deck:command", async (event, data) => {
      if (!trusted(event) || !host) throw Error("Bid Deck is starting.");
      await host.handle(data);
    });
    create();
    starting = start(
      {
        dataDir,
        engine: {
          temporalBinary: app.isPackaged ? tool("temporal") : join(root, "vendor", "temporal"),
          nodeBinary: app.isPackaged ? tool("node") : (process.env.npm_node_execpath ?? "node"),
          workerArgs: app.isPackaged
            ? [join(root, "dist/worker.mjs")]
            : ["--experimental-strip-types", join(root, "apps/bid-desk/desk/worker.ts")],
        },
        openCode: {
          command: app.isPackaged
            ? tool("opencode")
            : join(root, "node_modules/opencode-ai/bin/opencode.exe"),
        },
        codex: app.isPackaged
          ? { command: win ? join(bin, "codex/bin/codex.exe") : tool("codex") }
          : {
              command: process.env.npm_node_execpath ?? "node",
              leadingArgs: [join(root, "node_modules/@openai/codex/bin/codex.js")],
            },
      },
      {
        open: async (url) => {
          if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
        },
        async links(url) {
          const result = await readInBrowser(url, true);
          if (!result || result.status >= 400)
            throw Error("Board unavailable. Check public access.");
          const seen = new Set<string>();
          return (result.links ?? []).filter((link) => {
            if (
              !/\.pdf\b|\bbids?\b|\brf[qp]\b|addend(um|a)|solicitation|procurement/i.test(
                `${link.title} ${link.url}`,
              ) ||
              seen.has(link.url)
            )
              return false;
            seen.add(link.url);
            return true;
          });
        },
        async attach() {
          const result = await dialog.showOpenDialog({
            properties: ["openFile", "multiSelections"],
            filters: [{ name: "PDF documents", extensions: ["pdf"] }],
          });
          return Promise.all(
            result.filePaths.map(async (path) => {
              if ((await stat(path)).size > 200000000) throw Error("PDF exceeds 200 MB.");
              const bytes = await readFile(path);
              if (!bytes.subarray(0, 1024).includes("%PDF-"))
                throw Error("Select PDF documents only.");
              const { sha256 } = keepFile(bytes, files);
              return {
                key: sha256,
                title: basename(path),
                supplied: true,
                url: `attachment:${sha256}`,
              };
            }),
          );
        },
        async local(hash, page) {
          const path = join(files, hash);
          const pdf = `${path}.pdf`;
          await copyFile(path, pdf);
          const viewer = new BrowserWindow({
            width: 920,
            height: 850,
            webPreferences: {
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              plugins: true,
              partition: "bid-viewer",
            },
          });
          viewer.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
          viewer.webContents.on("will-navigate", (event) => event.preventDefault());
          viewer.webContents.session.setPermissionRequestHandler((_a, _b, grant) => grant(false));
          await viewer.loadFile(pdf, { hash: `page=${page}` });
        },
        async save(text) {
          const { filePath } = await dialog.showSaveDialog({
            defaultPath: "Bid Deck brief.txt",
            filters: [{ name: "Text", extensions: ["txt"] }],
          });
          if (filePath) await writeFile(filePath, text);
        },
        notify(title, body) {
          if (Notification.isSupported()) new Notification({ title, body }).show();
        },
      },
    )
      .then((result) => {
        host = result;
      })
      .catch((error) => {
        dialog.showErrorBox("Bid Deck could not start", error.message);
        app.quit();
      });
  });
}
