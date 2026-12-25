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

export interface RecordingStartResult {
  ok: boolean;
  error?: string;
}

export interface RecordingStopResult {
  bytesWritten: number;
  chunkCount: number;
  filePath: string;
}

const api = {
  getSources: (): Promise<DesktopSourceInfo[]> => ipcRenderer.invoke("desktop:get-sources"),
  setNextSource: (sourceId: string): Promise<boolean> =>
    ipcRenderer.invoke("desktop:set-next-source", sourceId),
  checkForUpdates: (): Promise<UpdaterCheckResult> => ipcRenderer.invoke("updater:check"),
  chooseRecordingPath: (defaultName: string): Promise<string | null> =>
    ipcRenderer.invoke("recording:choose-path", defaultName),
  startRecordingFile: (filePath: string): Promise<RecordingStartResult> =>
    ipcRenderer.invoke("recording:start", filePath),
  appendRecordingChunk: (chunk: ArrayBuffer): Promise<boolean> =>
    ipcRenderer.invoke("recording:append", chunk),
  stopRecordingFile: (): Promise<RecordingStopResult | null> =>
    ipcRenderer.invoke("recording:stop"),
};

contextBridge.exposeInMainWorld("api", api);

export type AvatarStudioApi = typeof api;
