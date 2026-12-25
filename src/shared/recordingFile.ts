// Sequential chunk writer for streamed recordings.
// MediaRecorder emits a chunk about every second; each chunk is appended
// to disk as it arrives so long recordings never accumulate in memory.
// Writes are chained through one promise queue, so on-disk order always
// matches arrival order even if individual appends would finish unevenly.
// A sink failure (e.g. disk full) is sticky: later writes reject with the
// same error instead of silently dropping or reordering data.

export interface ChunkSink {
  append(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface RecordingStats {
  bytesWritten: number;
  chunkCount: number;
}

export class ChunkedFileWriter {
  private queue: Promise<void> = Promise.resolve();
  private failure: Error | null = null;
  private closed = false;
  private closePromise: Promise<RecordingStats> | null = null;
  private bytesWritten = 0;
  private chunkCount = 0;

  constructor(private readonly sink: ChunkSink) {}

  write(chunk: Uint8Array): Promise<RecordingStats> {
    if (this.closed) return Promise.reject(new Error("writer closed"));
    if (chunk.byteLength === 0) return Promise.resolve(this.stats());
    const copy = new Uint8Array(chunk);
    const task = this.queue.then(async () => {
      if (this.failure) throw this.failure;
      try {
        await this.sink.append(copy);
      } catch (err) {
        this.failure = err instanceof Error ? err : new Error(String(err));
        throw this.failure;
      }
      this.bytesWritten += copy.byteLength;
      this.chunkCount += 1;
      return this.stats();
    });
    // Keep the chain alive for later tasks while still rejecting this one.
    this.queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  close(): Promise<RecordingStats> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    this.closePromise = (async () => {
      await this.queue;
      await this.sink.close();
      return this.stats();
    })();
    return this.closePromise;
  }

  private stats(): RecordingStats {
    return { bytesWritten: this.bytesWritten, chunkCount: this.chunkCount };
  }
}
