import { contextBridge, ipcRenderer } from "electron";
import type { Command } from "../host/protocol.ts";

contextBridge.exposeInMainWorld("deck", {
  state: () => ipcRenderer.invoke("deck:state"),
  send: (command: Command) => ipcRenderer.invoke("deck:command", command),
});
