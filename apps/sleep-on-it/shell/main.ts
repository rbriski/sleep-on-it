import { mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  shell,
} from "electron";
import { readInBrowser } from "../../../kit/desktop/reader-window.ts";
import { USAGE_URL } from "../../../kit/model/usage.ts";
import { type Host, startHost } from "../host/host.ts";
import { locations } from "./locations.ts";

// Electron wiring only: the window, the bridge to the screens, sleep and wake. Anything that decides what the app does lives in the host.

app.setName("Sleep On It");
// Windows files notifications and the taskbar button under this name.
if (process.platform === "win32") app.setAppUserModelId("com.signalandengine.sleep-on-it");
const root = app.getAppPath();
const userData = app.getPath("userData");
let host: Host | undefined;
let window: BrowserWindow | undefined;
let quitting = false;

function openWindow() {
  window = new BrowserWindow({
    width: 980,
    height: 780,
    minWidth: 640,
    minHeight: 520,
    backgroundColor: "#10172b",
    title: "Sleep On It",
    webPreferences: {
      preload: join(root, "dist", "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // Only a Mac keeps a menu bar; on Windows the default one is clutter in the window.
  if (process.platform !== "darwin") window.removeMenu();
  const contents = window.webContents;
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.session.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
  void window.loadFile(join(root, "dist", "ui", "index.html"));
  window.on("closed", () => {
    window = undefined;
  });
}

const fromWindow = (event: Electron.IpcMainInvokeEvent) =>
  window !== undefined &&
  event.sender === window.webContents &&
  event.senderFrame === window.webContents.mainFrame;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!window) return;
    window.show();
    window.focus();
  });

  void app.whenReady().then(async () => {
    ipcMain.handle("sleep-on-it:command", (event, command) => {
      if (fromWindow(event)) return host?.handle(command);
    });
    ipcMain.handle("sleep-on-it:state", (event) => (fromWindow(event) ? host?.state() : undefined));
    openWindow();
    app.on("activate", () => {
      if (!window) openWindow();
    });

    try {
      const dataDir = join(userData, "data");
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      const found = locations({
        packaged: app.isPackaged,
        appPath: root,
        resourcesPath: process.resourcesPath,
        env: process.env,
        platform: process.platform,
        arch: process.arch,
      });
      host = await startHost({
        dataDir,
        engine: {
          temporalBinary: found.temporalBinary,
          nodeBinary: found.nodeBinary,
          workerArgs: found.workerArgs,
        },
        openCode: { command: found.openCode },
        codex: { command: found.codex },
        readPage: readInBrowser,
        usageUrl: USAGE_URL,
        openExternal: (address) => shell.openExternal(address),
        async exportReport({ name, markdown }) {
          if (!window) return;
          const { filePath } = await dialog.showSaveDialog(window, {
            defaultPath: join(app.getPath("documents"), name),
          });
          if (filePath) await writeFile(filePath, markdown);
        },
        publish: (state) => window?.webContents.send("sleep-on-it:state", state),
        // Said through the system, so it reaches the owner with the window closed or behind.
        notify({ title, body, runId }) {
          if (window?.isFocused() || !Notification.isSupported()) return;
          const note = new Notification({ title, body });
          note.on("click", () => {
            if (!window) openWindow();
            window?.show();
            window?.focus();
            void host?.handle({ type: "show", runId });
          });
          note.show();
        },
        model: process.env.SLEEP_ON_IT_MODEL,
      });
      window?.webContents.send("sleep-on-it:state", host.state());
    } catch (error) {
      dialog.showErrorBox("Sleep On It could not start", (error as Error).message);
      app.quit();
      return;
    }

    // Keep the computer awake while a run is at work. A closed lid still sleeps it; the
    // run picks up again on waking. The Dock shows how far along the work is, and how
    // many runs are waiting for the owner.
    let awake: number | undefined;
    let shown = "";
    setInterval(() => {
      const active = host?.active() ?? false;
      const { progress, needsYou } = host?.activity() ?? { progress: null, needsYou: 0 };
      const next = `${progress?.toFixed(2)} ${needsYou}`;
      if (next !== shown) {
        shown = next;
        window?.setProgressBar(progress ?? -1);
        app.dock?.setBadge(needsYou > 0 ? String(needsYou) : "");
      }
      if (active && awake === undefined) awake = powerSaveBlocker.start("prevent-app-suspension");
      if (!active && awake !== undefined) {
        powerSaveBlocker.stop(awake);
        awake = undefined;
      }
    }, 1000);
    powerMonitor.on("resume", () => host?.woke());
  });

  // On a Mac the app stays in the Dock with its run going when the window is closed.
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (quitting || !host) return;
    event.preventDefault();
    quitting = true;
    void host.close().finally(() => app.quit());
  });
}
