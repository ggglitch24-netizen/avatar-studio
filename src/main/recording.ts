import { createWriteStream, type WriteStream } from "node:fs";
import { dialog, ipcMain } from "electron";
import { ChunkedFileWriter, type RecordingStats } from "../shared/recordingFile";

// Streams MediaRecorder chunks (sent from the renderer about once per
// second) straight to disk, so a long recording never sits whole in RAM.
// Only one recording file can be open at a time in this app.

interface OpenRecording {
  filePath: string;
  stream: WriteStream;
  writer: ChunkedFileWriter;
  streamError: Error | null;
}

let open: OpenRecording | null = null;

function toBuffer(data: unknown): Buffer {
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  throw new Error("recording chunk must be an ArrayBuffer or Uint8Array");
}

async function startRecording(filePath: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (open) return { ok: false, error: "a recording file is already open" };
  const stream = createWriteStream(filePath, { flags: "w" });
  const rec: OpenRecording = {
    filePath,
    stream,
    writer: null as unknown as ChunkedFileWriter,
    streamError: null,
  };
  stream.on("error", (err) => {
    rec.streamError = err;
  });
  rec.writer = new ChunkedFileWriter({
    append: (chunk) =>
      new Promise<void>((resolve, reject) => {
        if (rec.streamError) {
          reject(rec.streamError);
          return;
        }
        stream.write(Buffer.from(chunk), (err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        if (rec.streamError) {
          reject(rec.streamError);
          return;
        }
        stream.end((err: Error | null | undefined) => (err ? reject(err) : resolve()));
      }),
  });
  open = rec;
  return { ok: true };
}

async function stopRecording(): Promise<(RecordingStats & { filePath: string }) | null> {
  const rec = open;
  open = null;
  if (!rec) return null;
  const stats = await rec.writer.close();
  return { ...stats, filePath: rec.filePath };
}

export function registerRecordingHandlers(): void {
  ipcMain.handle("recording:choose-path", async (_event, defaultName: unknown) => {
    const result = await dialog.showSaveDialog({
      title: "حفظ التسجيل",
      defaultPath: typeof defaultName === "string" && defaultName ? defaultName : "avatar-studio-recording.webm",
      filters: [{ name: "WebM video", extensions: ["webm"] }],
    });
    return result.canceled ? null : result.filePath;
  });

  ipcMain.handle("recording:start", (_event, filePath: unknown) => {
    if (typeof filePath !== "string" || !filePath) {
      return Promise.resolve({ ok: false as const, error: "invalid file path" });
    }
    return startRecording(filePath);
  });

  ipcMain.handle("recording:append", async (_event, chunk: unknown) => {
    if (!open) throw new Error("no recording file is open");
    await open.writer.write(toBuffer(chunk));
    return true;
  });

  ipcMain.handle("recording:stop", () => stopRecording());
}
