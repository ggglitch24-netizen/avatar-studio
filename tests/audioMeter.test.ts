// Tests for the audio level meter math (T3 groundwork):
// peak/RMS/clipping from time-domain samples, dBFS conversion, and
// attack/release ballistics for a stable on-screen meter.
import { describe, it, expect } from "vitest";
import { computeLevel, dbfs, MeterBallistics } from "../src/shared/audioMeter";

describe("computeLevel", () => {
  it("silence gives zero peak/RMS and no clipping", () => {
    const r = computeLevel(new Float32Array([0, 0, 0, 0]));
    expect(r.peak).toBe(0);
    expect(r.rms).toBe(0);
    expect(r.clipped).toBe(false);
  });

  it("constant-amplitude signal: peak == RMS == amplitude", () => {
    const r = computeLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]));
    expect(r.peak).toBeCloseTo(0.5, 10);
    expect(r.rms).toBeCloseTo(0.5, 10);
    expect(r.clipped).toBe(false);
  });

  it("RMS of [1,-1,0,0] is sqrt(0.5) and the peak clips", () => {
    const r = computeLevel(new Float32Array([1, -1, 0, 0]));
    expect(r.peak).toBe(1);
    expect(r.rms).toBeCloseTo(Math.sqrt(0.5), 10);
    expect(r.clipped).toBe(true);
  });

  it("clipping threshold: 0.999 clips, 0.998 does not", () => {
    expect(computeLevel(new Float32Array([0.999])).clipped).toBe(true);
    expect(computeLevel(new Float32Array([0.998])).clipped).toBe(false);
  });

  it("empty input is zeros, never NaN", () => {
    const r = computeLevel(new Float32Array(0));
    expect(r.peak).toBe(0);
    expect(r.rms).toBe(0);
    expect(Number.isNaN(r.rms)).toBe(false);
  });
});

describe("dbfs", () => {
  it("converts linear amplitude to dBFS", () => {
    expect(dbfs(1)).toBeCloseTo(0, 10);
    expect(dbfs(0.5)).toBeCloseTo(-6.0206, 3);
    expect(dbfs(0.1)).toBeCloseTo(-20, 6);
    expect(dbfs(0.0001)).toBeCloseTo(-80, 6);
  });

  it("zero and negative input give -Infinity (no NaN)", () => {
    expect(dbfs(0)).toBe(-Infinity);
    expect(dbfs(-0.5)).toBe(-Infinity);
  });
});

describe("MeterBallistics", () => {
  it("attacks toward a loud signal with the attack time constant", () => {
    const m = new MeterBallistics({ attackMs: 30, releaseMs: 250 });
    const v = m.update(1, 30); // one tau of attack -> 1 - e^-1 ~= 0.632
    expect(v).toBeCloseTo(1 - Math.exp(-1), 2);
  });

  it("releases much slower than it attacks", () => {
    const m = new MeterBallistics({ attackMs: 30, releaseMs: 250 });
    m.update(1, 2000); // settle near full scale
    const after = m.update(0, 250); // one release tau -> e^-1 ~= 0.368
    expect(after).toBeGreaterThan(0.3);
    expect(after).toBeLessThan(0.45);
  });

  it("zero dt leaves the meter unchanged and never yields NaN", () => {
    const m = new MeterBallistics({ attackMs: 30, releaseMs: 250 });
    m.update(0.8, 100);
    const before = m.value;
    expect(m.update(0, 0)).toBe(before);
    expect(Number.isNaN(m.value)).toBe(false);
  });

  it("clamps input level into [0, 1]", () => {
    const m = new MeterBallistics({ attackMs: 30, releaseMs: 250 });
    expect(m.update(5, 2000)).toBeCloseTo(1, 3);
    expect(m.update(-3, 2000)).toBeCloseTo(0, 3);
  });

  it("reset() returns the meter to zero", () => {
    const m = new MeterBallistics({ attackMs: 30, releaseMs: 250 });
    m.update(1, 500);
    m.reset();
    expect(m.value).toBe(0);
  });
});
