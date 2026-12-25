import { describe, expect, it } from "vitest";
import { AUDIO_PRESETS, clampGain, getPreset } from "../src/shared/audioPresets";

describe("audio presets", () => {
  it("defines the required preset ids", () => {
    for (const id of ["normal", "studio", "robot", "echo", "deep", "child", "oldman"]) {
      expect(AUDIO_PRESETS[id as keyof typeof AUDIO_PRESETS]).toBeDefined();
    }
  });

  it("child preset raises pitch and oldman lowers it", () => {
    expect(AUDIO_PRESETS.child.pitchRatio).toBeGreaterThan(1);
    expect(AUDIO_PRESETS.oldman.pitchRatio).toBeLessThan(1);
    expect(AUDIO_PRESETS.normal.pitchRatio).toBe(1);
  });

  it("falls back to normal for unknown ids", () => {
    expect(getPreset("nope").id).toBe("normal");
    expect(getPreset(undefined).id).toBe("normal");
  });

  it("clampGain keeps gain in a safe range and handles NaN", () => {
    expect(clampGain(0.5)).toBe(0.5);
    expect(clampGain(-1)).toBe(0);
    expect(clampGain(99)).toBe(2);
    expect(clampGain(Number.NaN)).toBe(1);
  });
});
