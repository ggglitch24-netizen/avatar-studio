import { describe, expect, it } from "vitest";
import { SpeechGate } from "../src/shared/speechGate";

describe("SpeechGate", () => {
  it("stays silent below threshold", () => {
    const gate = new SpeechGate({ threshold: 0.1 });
    expect(gate.update(0.05, 0)).toBe(false);
    expect(gate.update(0.09, 1000)).toBe(false);
  });

  it("needs the attack time above threshold before talking", () => {
    const gate = new SpeechGate({ threshold: 0.1, attackMs: 30, releaseMs: 250 });
    expect(gate.update(0.5, 0)).toBe(false);
    expect(gate.update(0.5, 29)).toBe(false);
    expect(gate.update(0.5, 30)).toBe(true);
  });

  it("keeps talking during a short dip shorter than the release time", () => {
    const gate = new SpeechGate({ threshold: 0.1, attackMs: 30, releaseMs: 250 });
    gate.update(0.5, 0);
    expect(gate.update(0.5, 30)).toBe(true);
    // Dip below threshold at t=100: last above-threshold sample was t=30,
    // so the release elapses at t=280 (30 + 250 ms release).
    expect(gate.update(0.01, 100)).toBe(true);
    expect(gate.update(0.01, 279)).toBe(true);
    expect(gate.update(0.01, 280)).toBe(false);
  });

  it("resets the attack timer when the level drops before attack completes", () => {
    const gate = new SpeechGate({ threshold: 0.1, attackMs: 30, releaseMs: 250 });
    gate.update(0.5, 0);
    gate.update(0.01, 20); // blip too short
    expect(gate.update(0.5, 25)).toBe(false);
    expect(gate.update(0.5, 54)).toBe(false);
    expect(gate.update(0.5, 55)).toBe(true);
  });

  it("reset() returns to silent", () => {
    const gate = new SpeechGate({ threshold: 0.1, attackMs: 30 });
    gate.update(0.5, 0);
    gate.update(0.5, 30);
    expect(gate.talking).toBe(true);
    gate.reset();
    expect(gate.talking).toBe(false);
  });
});
