// Speech activity gate for the avatar mouth state.
// Attack: level must stay at/above threshold for attackMs before "talking".
// Release: level must stay below threshold for releaseMs before going silent.
// Defaults follow the MASTER PROMPT (~30 ms attack, ~250 ms release) so the
// mouth does not flicker on short dips between words.

export interface SpeechGateOptions {
  threshold: number;
  attackMs?: number;
  releaseMs?: number;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export class SpeechGate {
  private readonly threshold: number;
  private readonly attackMs: number;
  private readonly releaseMs: number;
  private aboveSince: number | null = null;
  private lastAbove: number | null = null;
  private _talking = false;

  constructor(options: SpeechGateOptions) {
    this.threshold = clamp01(options.threshold);
    this.attackMs = Math.max(0, options.attackMs ?? 30);
    this.releaseMs = Math.max(0, options.releaseMs ?? 250);
  }

  get talking(): boolean {
    return this._talking;
  }

  update(level: number, nowMs: number): boolean {
    const above = clamp01(level) >= this.threshold;
    if (above) {
      if (this.aboveSince === null) this.aboveSince = nowMs;
      this.lastAbove = nowMs;
      if (nowMs - this.aboveSince >= this.attackMs) this._talking = true;
    } else {
      this.aboveSince = null;
      if (this._talking && this.lastAbove !== null && nowMs - this.lastAbove >= this.releaseMs) {
        this._talking = false;
      }
    }
    return this._talking;
  }

  reset(): void {
    this.aboveSince = null;
    this.lastAbove = null;
    this._talking = false;
  }
}
