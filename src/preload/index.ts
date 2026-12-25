import { contextBridge, ipcRenderer } from "electron";

export interface DesktopSourceInfo {
  id: string;
  name: string;
  isScreen: boolean;
  thumbnailDataUrl: string;
}

export interface UpdaterCheckResult {
  status: "dev" | "available" | "latest" | "error";
  version?: string | null;
  message?: string;
}

const api = {
  getSources: (): Promise<DesktopSourceInfo[]> => ipcRenderer.invoke("desktop:get-sources"),
  setNextSource: (sourceId: string): Promise<boolean> =>
    ipcRenderer.invoke("desktop:set-next-source", sourceId),
  checkForUpdates: (): Promise<UpdaterCheckResult> => ipcRenderer.invoke("updater:check"),
};

contextBridge.exposeInMainWorld("api", api);

export type AvatarStudioApi = typeof api;
