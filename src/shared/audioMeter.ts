// Audio level meter math (T3 groundwork): peak/RMS/clipping computed from
// time-domain samples, dBFS conversion for display, and attack/release
// ballistics so an on-screen meter reacts fast to peaks but falls slowly
// (typical VU/PPM behaviour: ~30 ms attack, ~250 ms release).

export interface LevelStats {
  /** Highest absolute sample value in the window (0..1 for normalized audio). */
  peak: number;
  /** Root-mean-square level of the window. */
  rms: number;
  /** True when the peak reaches (near) full scale. */
  clipped: boolean;
}

const CLIP_THRESHOLD = 0.999;

export function computeLevel(samples: ArrayLike<number>): LevelStats {
  let peak = 0;
  let sumSq = 0;
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }
  return {
    peak,
    rms: n > 0 ? Math.sqrt(sumSq / n) : 0,
    clipped: peak >= CLIP_THRESHOLD,
  };
}

/** Linear amplitude (0..1) to decibels relative to full scale. */
export function dbfs(linear: number): number {
  if (!(linear > 0)) return -Infinity;
  return 20 * Math.log10(linear);
}

export interface BallisticsOptions {
  attackMs: number;
  releaseMs: number;
}

/**
 * One-pole attack/release smoothing. Feed it instantaneous levels with
 * the elapsed time between frames; read back a steady meter value.
 */
export class MeterBallistics {
  private current = 0;

  constructor(private readonly opts: BallisticsOptions) {}

  update(level: number, dtMs: number): number {
    const target = Math.min(1, Math.max(0, level));
    if (!(dtMs > 0)) return this.current;
    const tau = target > this.current ? this.opts.attackMs : this.opts.releaseMs;
    const safeTau = tau > 0 ? tau : 1e-6;
    const k = 1 - Math.exp(-dtMs / safeTau);
    this.current += (target - this.current) * k;
    return this.current;
  }

  get value(): number {
    return this.current;
  }

  reset(): void {
    this.current = 0;
  }
}
