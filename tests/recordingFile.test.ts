import { describe, expect, it, vi } from "vitest";
import { ChunkedFileWriter, type ChunkSink } from "../src/shared/recordingFile";

function delaySink(received: Uint8Array[], delays: number[] = []): ChunkSink {
  let call = 0;
  return {
    append: async (chunk) => {
      const d = delays[call++] ?? 0;
      if (d > 0) await new Promise((r) => setTimeout(r, d));
      received.push(new Uint8Array(chunk));
    },
    close: async () => undefined,
  };
}

describe("ChunkedFileWriter", () => {
  it("writes chunks in arrival order even if appends finish out of order", async () => {
    const received: Uint8Array[] = [];
    const writer = new ChunkedFileWriter(delaySink(received, [30, 0, 10]));
    await Promise.all([
      writer.write(new Uint8Array([1, 1])),
      writer.write(new Uint8Array([2])),
      writer.write(new Uint8Array([3, 3, 3])),
    ]);
    const stats = await writer.close();
    expect(received.map((c) => [...c])).toEqual([[1, 1], [2], [3, 3, 3]]);
    expect(stats.chunkCount).toBe(3);
    expect(stats.bytesWritten).toBe(6);
  });

  it("ignores empty chunks", async () => {
    const received: Uint8Array[] = [];
    const writer = new ChunkedFileWriter(delaySink(received));
    await writer.write(new Uint8Array([]));
    await writer.write(new Uint8Array([9]));
    const stats = await writer.close();
    expect(stats.chunkCount).toBe(1);
    expect(stats.bytesWritten).toBe(1);
  });

  it("close() closes the sink exactly once and is idempotent", async () => {
    const sink: ChunkSink = { append: async () => undefined, close: vi.fn(async () => undefined) };
    const writer = new ChunkedFileWriter(sink);
    await writer.write(new Uint8Array([1]));
    const first = await writer.close();
    const second = await writer.close();
    expect(sink.close).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it("rejects writes after close", async () => {
    const writer = new ChunkedFileWriter(delaySink([]));
    await writer.close();
    await expect(writer.write(new Uint8Array([1]))).rejects.toThrow(/closed/i);
  });

  it("surfaces sink errors and keeps failing later writes instead of reordering or dropping silently", async () => {
    const boom = new Error("disk full");
    let calls = 0;
    const sink: ChunkSink = {
      append: async () => {
        calls += 1;
        if (calls === 1) throw boom;
      },
      close: async () => undefined,
    };
    const writer = new ChunkedFileWriter(sink);
    await expect(writer.write(new Uint8Array([1]))).rejects.toBe(boom);
    await expect(writer.write(new Uint8Array([2]))).rejects.toBe(boom);
    expect(calls).toBe(1); // second write never reaches the sink after failure
  });
});
