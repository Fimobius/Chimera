"use strict";

// src/preload/index.ts
var import_electron = require("electron");
import_electron.ipcRenderer.on("shortcut", (_event, key) => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: key !== "F1" }));
});
var bridge = {
  async invoke(name, args) {
    const result = await import_electron.ipcRenderer.invoke("chimera", name, args);
    if (!result.ok) throw Error(result.message);
    return result.value;
  },
  listen(fn) {
    const handler = (_event, id, library) => fn(id, library);
    import_electron.ipcRenderer.on("change", handler);
    return () => {
      import_electron.ipcRenderer.off("change", handler);
    };
  }
};
import_electron.contextBridge.exposeInMainWorld("chimera", bridge);
