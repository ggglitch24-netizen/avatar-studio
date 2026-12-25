// Tests for the phone -> PC voice-control protocol additions:
// tone (نبرة) and pitch (درجة الصوت) actions, their clamps in the shared
// preset module, and the record action parsing.
import { describe, it, expect } from "vitest";
import { clampGain, clampTone, clampPitch } from "../src/shared/audioPresets";
import { parsePhoneControl } from "../src/renderer/src/phoneClient";

describe("clampTone", () => {
  it("passes through values inside [0.4, 2.5]", () => {
    expect(clampTone(1)).toBe(1);
    expect(clampTone(0.4)).toBe(0.4);
    expect(clampTone(2.5)).toBe(2.5);
    expect(clampTone(1.8)).toBeCloseTo(1.8, 10);
  });

  it("clamps out-of-range values", () => {
    expect(clampTone(0)).toBe(0.4);
    expect(clampTone(99)).toBe(2.5);
    expect(clampTone(-3)).toBe(0.4);
  });

  it("non-finite input becomes 1 (neutral)", () => {
    expect(clampTone(NaN)).toBe(1);
    expect(clampTone(Infinity)).toBe(1);
  });
});

describe("clampPitch", () => {
  it("passes through values inside [0.5, 2]", () => {
    expect(clampPitch(1)).toBe(1);
    expect(clampPitch(0.5)).toBe(0.5);
    expect(clampPitch(2)).toBe(2);
    expect(clampPitch(1.45)).toBeCloseTo(1.45, 10);
  });

  it("clamps out-of-range values", () => {
    expect(clampPitch(0.1)).toBe(0.5);
    expect(clampPitch(9)).toBe(2);
  });

  it("non-finite input becomes 1 (neutral)", () => {
    expect(clampPitch(NaN)).toBe(1);
    expect(clampPitch(-Infinity)).toBe(1);
  });
});

describe("parsePhoneControl: tone / pitch / record", () => {
  it("tone action passes through and clamps", () => {
    expect(parsePhoneControl({ action: "tone", value: 1.8 })).toEqual({
      action: "tone",
      value: 1.8,
    });
    expect(parsePhoneControl({ action: "tone", value: 99 })).toEqual({
      action: "tone",
      value: 2.5,
    });
    expect(parsePhoneControl({ action: "tone", value: "x" })).toBeNull();
  });

  it("pitch action passes through and clamps", () => {
    expect(parsePhoneControl({ action: "pitch", value: 1.45 })).toEqual({
      action: "pitch",
      value: 1.45,
    });
    expect(parsePhoneControl({ action: "pitch", value: 0.1 })).toEqual({
      action: "pitch",
      value: 0.5,
    });
    expect(parsePhoneControl({ action: "pitch" })).toBeNull();
  });

  it("record action accepts start/stop/toggle only", () => {
    expect(parsePhoneControl({ action: "record", value: "start" })).toEqual({
      action: "record",
      value: "start",
    });
    expect(parsePhoneControl({ action: "record", value: "stop" })).toEqual({
      action: "record",
      value: "stop",
    });
    expect(parsePhoneControl({ action: "record", value: "toggle" })).toEqual({
      action: "record",
      value: "toggle",
    });
    expect(parsePhoneControl({ action: "record", value: "explode" })).toBeNull();
  });

  it("existing actions still parse (regression)", () => {
    expect(parsePhoneControl({ action: "gain", value: 5 })).toEqual({
      action: "gain",
      value: clampGain(5),
    });
    expect(parsePhoneControl({ action: "preset", value: "child" })).toEqual({
      action: "preset",
      value: "child",
    });
    expect(parsePhoneControl({ action: "emotion", stateId: "happy" })).toEqual({
      action: "emotion",
      stateId: "happy",
    });
    expect(parsePhoneControl(null)).toBeNull();
    expect(parsePhoneControl({ action: "nope", value: 1 })).toBeNull();
  });
});
