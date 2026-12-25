// In-app phone-server host (T6): runs the standalone signaling server
// (server/phone-server.mjs) inside the Electron main process so the
// user only needs this app — no external Node / `npm run phone`.
// HTTPS with a self-signed certificate (phone browsers require a secure
// context for getUserMedia). The phone page path is resolved relative
// to the bundle: dev = repo phone/index.html, packaged = the copy
// electron-builder packs into the asar (build.files: phone/index.html).

import { ipcMain } from "electron";
import { join } from "node:path";
import QRCode from "qrcode";

export interface PhoneHostState {
  running: boolean;
  url?: string;
  lanUrl?: string;
  code?: string;
  port?: number;
  qrDataUrl?: string;
  error?: string;
}

interface PhoneServerHandle {
  code: string;
  urls: string[];
  port: number;
  close(): Promise<void>;
}

type StartPhoneServerFn = (options: {
  port?: number;
  host?: string;
  http?: boolean;
  code?: string;
  phonePagePath?: string;
}) => Promise<PhoneServerHandle>;

const HOST_PORT = 8443;

let handle: PhoneServerHandle | null = null;
let lastQrDataUrl = "";
let starting: Promise<PhoneHostState> | null = null;

async function loadStartPhoneServer(): Promise<StartPhoneServerFn> {
  // @ts-expect-error -- the vendored .mjs signaling server ships no type
  // declarations; its shape is asserted by the cast below.
  const mod = (await import("../../server/phone-server.mjs")) as {
    startPhoneServer: StartPhoneServerFn;
  };
  return mod.startPhoneServer;
}

function baseState(h: PhoneServerHandle): PhoneHostState {
  return {
    running: true,
    url: h.urls[0],
    lanUrl: h.urls[1] ?? h.urls[0],
    code: h.code,
    port: h.port,
  };
}

export async function startPhoneHost(): Promise<PhoneHostState> {
  if (handle) return baseState(handle);
  if (starting) return starting;
  starting = (async (): Promise<PhoneHostState> => {
    try {
      const startPhoneServer = await loadStartPhoneServer();
      const h = await startPhoneServer({
        port: HOST_PORT,
        phonePagePath: join(__dirname, "..", "..", "phone", "index.html"),
      });
      handle = h;
      const lanUrl = h.urls[1] ?? h.urls[0];
      const qrDataUrl = await QRCode.toDataURL(lanUrl, { margin: 1, width: 280 }).catch(() => "");
      lastQrDataUrl = qrDataUrl;
      return { ...baseState(h), qrDataUrl };
    } catch (err) {
      return { running: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      starting = null;
    }
  })();
  return starting;
}

export async function stopPhoneHost(): Promise<PhoneHostState> {
  if (handle) {
    const h = handle;
    handle = null;
    await h.close().catch(() => undefined);
  }
  return { running: false };
}

export function phoneHostStatus(): PhoneHostState {
  if (!handle) return { running: false };
  return { ...baseState(handle), qrDataUrl: lastQrDataUrl || undefined };
}

export function registerPhoneHostHandlers(): void {
  ipcMain.handle("phone-host:start", () => startPhoneHost());
  ipcMain.handle("phone-host:stop", () => stopPhoneHost());
  ipcMain.handle("phone-host:status", () => phoneHostStatus());
}
