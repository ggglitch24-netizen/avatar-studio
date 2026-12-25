// Tests for microphone-list normalization (T3): enumerateDevices results
// must be filtered to audio inputs, de-duplicated, and given fallback
// labels before the user has granted mic permission (labels are empty
// until then in Chromium).
import { describe, it, expect } from "vitest";
import { listMicrophones, type DeviceLike } from "../src/shared/audioSources";

const unlabelled = (i: number) => `Mic ${i + 1}`;

const dev = (deviceId: string, kind: string, label = ""): DeviceLike => ({
  deviceId,
  kind,
  label,
});

describe("listMicrophones", () => {
  it("keeps only audioinput devices, in order", () => {
    const out = listMicrophones(
      [
        dev("cam", "videoinput", "Webcam"),
        dev("mic1", "audioinput", "USB Mic"),
        dev("spk", "audiooutput", "Speakers"),
        dev("mic2", "audioinput", "Headset Mic"),
      ],
      unlabelled,
    );
    expect(out).toEqual([
      { id: "mic1", label: "USB Mic" },
      { id: "mic2", label: "Headset Mic" },
    ]);
  });

  it("de-duplicates repeated deviceIds (keeps the first)", () => {
    const out = listMicrophones(
      [
        dev("mic1", "audioinput", "USB Mic"),
        dev("mic1", "audioinput", "USB Mic (duplicate listing)"),
      ],
      unlabelled,
    );
    expect(out).toEqual([{ id: "mic1", label: "USB Mic" }]);
  });

  it("does NOT collapse devices with empty deviceId (pre-permission state)", () => {
    const out = listMicrophones(
      [dev("", "audioinput"), dev("", "audioinput"), dev("", "audioinput")],
      unlabelled,
    );
    expect(out).toEqual([
      { id: "", label: "Mic 1" },
      { id: "", label: "Mic 2" },
      { id: "", label: "Mic 3" },
    ]);
  });

  it("falls back to generated labels for empty/whitespace labels, indexed among mics only", () => {
    const out = listMicrophones(
      [
        dev("spk", "audiooutput", "Speakers"),
        dev("mic1", "audioinput", "   "),
        dev("mic2", "audioinput", "  Padded Label  "),
        dev("mic3", "audioinput", ""),
      ],
      unlabelled,
    );
    expect(out).toEqual([
      { id: "mic1", label: "Mic 1" },
      { id: "mic2", label: "Padded Label" },
      { id: "mic3", label: "Mic 3" },
    ]);
  });

  it("empty device list gives an empty option list", () => {
    expect(listMicrophones([], unlabelled)).toEqual([]);
  });
});
