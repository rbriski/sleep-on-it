import { contextBridge, ipcRenderer } from "electron";

// The only bridge between the screens and the app.
contextBridge.exposeInMainWorld("sleepOnIt", {
  send: (command: unknown) => ipcRenderer.invoke("sleep-on-it:command", command),
  state: () => ipcRenderer.invoke("sleep-on-it:state"),
  onState: (callback: (state: unknown) => void) => {
    ipcRenderer.on("sleep-on-it:state", (_event, state) => callback(state));
  },
});
