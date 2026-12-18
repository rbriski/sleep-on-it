import { contextBridge, ipcRenderer } from "electron";
import type { Command } from "../host/protocol.ts";

contextBridge.exposeInMainWorld("deck", {
  choose: () => ipcRenderer.invoke("deck:profile"),
  copy: (text: string) => ipcRenderer.invoke("deck:copy", text),
  state: () => ipcRenderer.invoke("deck:state"),
  send: (command: Command) => ipcRenderer.invoke("deck:command", command),
});
