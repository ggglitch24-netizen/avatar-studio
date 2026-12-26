import { app, BrowserWindow, desktopCapturer, ipcMain, session } from "electron";
import { join } from "node:path";
import { registerRecordingHandlers } from "./recording";
import { registerPhoneHostHandlers, stopPhoneHost } from "./phoneHost";

// Screen/window capture: the renderer calls getDisplayMedia(); Electron asks
// this handler which source to grant. We remember the source the user picked
// in the UI (app:set-next-source) and fall back to the first screen.
// NOTE: audio:'loopback' requires a video source in the callback — returning
// audio alone is rejected by Chromium. Errors must answer exactly once.
let desiredSourceId: string | null = null;

async function pickSource(): Promise<Electron.DesktopCapturerSource | null> {
  const sources = await desktopCapturer.getSources({
    types: ["screen", "window"],
    thumbnailSize: { width: 0, height: 0 },
  });
  if (desiredSourceId) {
    const chosen = sources.find((s) => s.id === desiredSourceId);
    if (chosen) return chosen;
  }
  return sources.find((s) => s.display_id) ?? sources[0] ?? null;
}

function installDisplayMediaHandler(): void {
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      let answered = false;
      const reply = (arg: Parameters<typeof callback>[0]): void => {
        if (answered) return;
        answered = true;
        try {
          callback(arg);
        } catch {
          // Request already cancelled (window closed / stream aborted).
        }
      };
      pickSource()
        .then((source) => {
          if (!source) reply({});
          else reply({ video: source, audio: "loopback" });
        })
        .catch(() => reply({}));
    },
    { useSystemPicker: false },
  );

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === "media" || permission === "display-capture");
  });
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    title: "Avatar Studio",
    webPreferences: {
      preload: join(__dirname, "../preload/index.mjs"),
      sandbox: false,
      contextIsolation: true,
      // Keep the avatar animating even when the window is hidden/backgrounded.
      backgroundThrottling: false,
    },
  });

  win.on("ready-to-show", () => win.show());

  const devUrl = process.env["ELECTRON_RENDERER_URL"];
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, "../renderer/index.html"));

  return win;
}

function installIpc(): void {
  ipcMain.handle("desktop:get-sources", async () => {
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 320, height: 180 },
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      isScreen: s.id.startsWith("screen:"),
      thumbnailDataUrl: s.thumbnail.toDataURL(),
    }));
  });

  ipcMain.handle("desktop:set-next-source", (_event, sourceId: unknown) => {
    desiredSourceId = typeof sourceId === "string" ? sourceId : null;
    return desiredSourceId !== null;
  });

  // Auto-update (T10): electron-updater against GitHub Releases. Only in
  // packaged builds; in dev it reports clearly instead of pretending.
  ipcMain.handle("updater:check", async () => {
    if (!app.isPackaged) return { status: "dev", message: "Updates only run in the installed app." };
    try {
      const { autoUpdater } = await import("electron-updater");
      autoUpdater.autoDownload = false;
      const result = await autoUpdater.checkForUpdates();
      const version = result?.updateInfo?.version ?? null;
      if (version && version !== app.getVersion()) return { status: "available", version };
      return { status: "latest", version: app.getVersion() };
    } catch (err) {
      return { status: "error", message: err instanceof Error ? err.message : String(err) };
    }
  });

  let updaterProgressWired = false;
  let updaterSender: { send: (channel: string, ...args: unknown[]) => void; isDestroyed: () => boolean } | null = null;
  ipcMain.handle("updater:download", async (event) => {
    if (!app.isPackaged) return { ok: false, message: "Updates only run in the installed app." };
    try {
      const { autoUpdater } = await import("electron-updater");
      autoUpdater.autoDownload = false;
      updaterSender = event.sender;
      if (!updaterProgressWired) {
        updaterProgressWired = true;
        autoUpdater.on("download-progress", (prog) => {
          if (updaterSender && !updaterSender.isDestroyed()) {
            updaterSender.send("updater:progress", Math.round(prog.percent));
          }
        });
      }
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle("updater:install", async () => {
    if (!app.isPackaged) return { ok: false };
    try {
      const { autoUpdater } = await import("electron-updater");
      autoUpdater.quitAndInstall();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });
}

app.whenReady().then(() => {
  installDisplayMediaHandler();
  installIpc();
  registerRecordingHandlers();
  registerPhoneHostHandlers();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  void stopPhoneHost();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
