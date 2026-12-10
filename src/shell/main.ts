import { mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  powerMonitor,
  powerSaveBlocker,
  shell,
} from "electron";
import { type Host, startHost } from "../host/host.ts";

// Electron wiring only: the window, the bridge to the screens, sleep and wake. Anything that decides what the app does lives in the host.

app.setName("Sleep On It");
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
      host = await startHost({
        dataDir,
        engine: {
          temporalBinary: join(root, "vendor", "temporal"),
          // Temporal's worker needs real Node. From source, that is the Node running npm.
          nodeBinary: process.env.SLEEP_ON_IT_NODE ?? process.env.npm_node_execpath ?? "node",
          workerArgs: [
            "--experimental-strip-types",
            "--disable-warning=ExperimentalWarning",
            join(root, "src", "research", "worker.ts"),
          ],
        },
        openCode: { command: join(root, "node_modules", "opencode-ai", "bin", "opencode.exe") },
        openExternal: (address) => shell.openExternal(address),
        async exportReport({ name, markdown }) {
          if (!window) return;
          const { filePath } = await dialog.showSaveDialog(window, {
            defaultPath: join(app.getPath("documents"), name),
          });
          if (filePath) await writeFile(filePath, markdown);
        },
        publish: (state) => window?.webContents.send("sleep-on-it:state", state),
        model: process.env.SLEEP_ON_IT_MODEL,
      });
      window?.webContents.send("sleep-on-it:state", host.state());
    } catch (error) {
      dialog.showErrorBox("Sleep On It could not start", (error as Error).message);
      app.quit();
      return;
    }

    // Keep the computer awake while a run is researching. A closed lid still sleeps it;
    // the run picks up again on waking.
    let awake: number | undefined;
    setInterval(() => {
      const active = host?.active() ?? false;
      if (active && awake === undefined) awake = powerSaveBlocker.start("prevent-app-suspension");
      if (!active && awake !== undefined) {
        powerSaveBlocker.stop(awake);
        awake = undefined;
      }
    }, 5000);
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
