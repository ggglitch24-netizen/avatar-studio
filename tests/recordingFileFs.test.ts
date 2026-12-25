// Integration test: ChunkedFileWriter against a REAL fs.WriteStream on disk.
// The unit tests use fake sinks; this one proves byte-exact output and
// failure behaviour with actual file I/O (the main-process recording sink
// uses the same stream pattern).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createWriteStream, promises as fsp } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ChunkedFileWriter, type ChunkSink } from "../src/shared/recordingFile";

// Real-fs sink mirroring the main-process recording sink: append is a
// promisified stream.write, close waits for the stream 'close' event.
// Stream 'error' events are captured (same pattern as production):
// without a listener, a destroyed-with-error stream crashes the process
// as an unhandled 'error' event instead of rejecting the pending write.
function makeFsSink(file: string): { sink: ChunkSink; destroy(err: Error): void } {
  const stream = createWriteStream(file);
  let streamError: Error | null = null;
  stream.on("error", (err) => {
    streamError ??= err;
  });
  const sink: ChunkSink = {
    append(chunk) {
      if (streamError) return Promise.reject(streamError);
      if (stream.destroyed) return Promise.reject(new Error("stream destroyed before write"));
      return new Promise<void>((resolve, reject) => {
        stream.write(Buffer.from(chunk), (err) => (err ? reject(err) : resolve()));
      });
    },
    close() {
      return new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        if (stream.closed) return finish();
        stream.once("close", finish);
        if (!stream.destroyed) stream.end();
      });
    },
  };
  return { sink, destroy: (err) => stream.destroy(err) };
}

describe("ChunkedFileWriter with a real file sink", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), "avatar-rec-"));
    file = path.join(dir, "recording.webm");
  });

  afterEach(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });

  it("writes 300 uneven chunks (plus empty ones) byte-exact and in order", async () => {
    const { sink } = makeFsSink(file);
    const writer = new ChunkedFileWriter(sink);

    const chunks: Buffer[] = [];
    for (let i = 0; i < 300; i++) {
      const size = ((i * 7919) % 8192) + 1; // deterministic 1..8192 bytes
      chunks.push(Buffer.alloc(size, i % 251));
      if (i % 37 === 0) chunks.push(Buffer.alloc(0)); // empty chunks interspersed
    }
    const expected = Buffer.concat(chunks);

    // Fire all writes without awaiting each: the queue must preserve order.
    await Promise.all(chunks.map((c) => writer.write(new Uint8Array(c))));
    const stats = await writer.close();

    const onDisk = await fsp.readFile(file);
    expect(Buffer.compare(onDisk, expected)).toBe(0);
    expect(stats.bytesWritten).toBe(expected.length);
    expect(stats.chunkCount).toBe(300); // empty chunks not counted
  });

  it("close() is idempotent; write-after-close rejects", async () => {
    const { sink } = makeFsSink(file);
    const writer = new ChunkedFileWriter(sink);

    await writer.write(new TextEncoder().encode("a"));
    await writer.write(new TextEncoder().encode("bb"));
    await writer.write(new TextEncoder().encode("ccc"));

    const first = await writer.close();
    const second = await writer.close();
    expect(first).toEqual({ bytesWritten: 6, chunkCount: 3 });
    expect(second).toEqual(first);
    await expect(writer.write(new Uint8Array([1]))).rejects.toThrow("writer closed");
    expect(await fsp.readFile(file, "utf8")).toBe("abbccc");
  });

  it("a mid-stream sink failure is sticky; earlier bytes stay on disk", async () => {
    const { sink, destroy } = makeFsSink(file);
    const writer = new ChunkedFileWriter(sink);

    const first = new TextEncoder().encode("kept-bytes");
    await writer.write(first);

    destroy(new Error("disk full (simulated)"));

    await expect(writer.write(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    // Sticky: later writes keep rejecting instead of silently dropping data.
    await expect(writer.write(new Uint8Array([4, 5, 6]))).rejects.toThrow();

    await writer.close(); // resolves: stream already closed
    const onDisk = await fsp.readFile(file);
    expect(Buffer.compare(onDisk, Buffer.from(first))).toBe(0);
  });
});
