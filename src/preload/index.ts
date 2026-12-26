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

export interface PhoneHostState {
  running: boolean;
  url?: string;
  lanUrl?: string;
  code?: string;
  port?: number;
  qrDataUrl?: string;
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
  downloadUpdate: (): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke("updater:download"),
  installUpdate: (): Promise<{ ok: boolean }> => ipcRenderer.invoke("updater:install"),
  onUpdateProgress: (cb: (percent: number) => void) => {
    const listener = (...args: unknown[]) => cb(typeof args[1] === "number" ? args[1] : 0);
    ipcRenderer.on("updater:progress", listener);
    return () => { ipcRenderer.removeListener("updater:progress", listener); };
  },
  chooseRecordingPath: (defaultName: string): Promise<string | null> =>
    ipcRenderer.invoke("recording:choose-path", defaultName),
  startRecordingFile: (filePath: string): Promise<RecordingStartResult> =>
    ipcRenderer.invoke("recording:start", filePath),
  appendRecordingChunk: (chunk: ArrayBuffer): Promise<boolean> =>
    ipcRenderer.invoke("recording:append", chunk),
  stopRecordingFile: (): Promise<RecordingStopResult | null> =>
    ipcRenderer.invoke("recording:stop"),
  startPhoneHost: (): Promise<PhoneHostState> => ipcRenderer.invoke("phone-host:start"),
  stopPhoneHost: (): Promise<PhoneHostState> => ipcRenderer.invoke("phone-host:stop"),
  phoneHostStatus: (): Promise<PhoneHostState> => ipcRenderer.invoke("phone-host:status"),
};

contextBridge.exposeInMainWorld("api", api);

export type AvatarStudioApi = typeof api;
