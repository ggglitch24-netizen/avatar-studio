import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs server module tested as-is
import { PairingGate, routeMessage } from "../server/signaling.mjs";

describe("PairingGate", () => {
  it("accepts the correct pairing code", () => {
    const gate = new PairingGate("123456");
    expect(gate.authenticate("phone", "123456").ok).toBe(true);
  });

  it("rejects a wrong code", () => {
    const gate = new PairingGate("123456");
    const r = gate.authenticate("phone", "000000");
    expect(r.ok).toBe(false);
  });

  it("allows only one phone at a time", () => {
    const gate = new PairingGate("123456");
    expect(gate.authenticate("phone", "123456").ok).toBe(true);
    expect(gate.authenticate("phone", "123456").ok).toBe(false);
    gate.release("phone");
    expect(gate.authenticate("phone", "123456").ok).toBe(true);
  });

  it("routeMessage forwards signaling/control only to the other role", () => {
    expect(routeMessage("phone", { type: "offer", sdp: "x" })?.toRole).toBe("pc");
    expect(routeMessage("pc", { type: "answer", sdp: "x" })?.toRole).toBe("phone");
    expect(routeMessage("phone", { type: "control", gain: 1.5 })?.toRole).toBe("pc");
    expect(routeMessage("phone", { type: "unknown-thing" })).toBeNull();
    expect(routeMessage("phone", null)).toBeNull();
    expect(routeMessage("phone", "offer")).toBeNull();
  });
});
