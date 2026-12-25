import { describe, expect, it } from "vitest";
import {
  EmotionController,
  findDuplicateHotkeys,
  resolveMedia,
  type AvatarStateDef,
} from "../src/shared/avatarState";

const img = (name: string) => ({ kind: "image" as const, url: `blob:${name}`, name });

function state(partial: Partial<AvatarStateDef>): AvatarStateDef {
  return {
    id: "happy",
    name: "Happy",
    idleMedia: img("happy-idle"),
    talkingMedia: img("happy-talk"),
    hotkeyMode: "press",
    ...partial,
  };
}

describe("resolveMedia", () => {
  it("uses idle media while silent", () => {
    expect(resolveMedia(state({}), false)?.name).toBe("happy-idle");
  });

  it("uses talking media while talking", () => {
    expect(resolveMedia(state({}), true)?.name).toBe("happy-talk");
  });

  it("falls back to idle media when no talking media is set", () => {
    const s = state({ talkingMedia: null });
    expect(resolveMedia(s, true)?.name).toBe("happy-idle");
  });

  it("returns null when the state has no media at all", () => {
    const s = state({ idleMedia: null, talkingMedia: null });
    expect(resolveMedia(s, false)).toBeNull();
  });
});

describe("EmotionController hotkey modes", () => {
  it("press: switches on key down and stays until another state is pressed", () => {
    const c = new EmotionController("calm");
    expect(c.handleHotkey("angry", "press", "down")).toBe("angry");
    expect(c.handleHotkey("angry", "press", "up")).toBe("angry");
    expect(c.currentId).toBe("angry");
  });

  it("hold: active while held, returns to base on key up", () => {
    const c = new EmotionController("calm");
    expect(c.handleHotkey("scared", "hold", "down")).toBe("scared");
    expect(c.handleHotkey("scared", "hold", "up")).toBe("calm");
  });

  it("toggle: second press returns to base", () => {
    const c = new EmotionController("calm");
    expect(c.handleHotkey("happy", "toggle", "down")).toBe("happy");
    expect(c.handleHotkey("happy", "toggle", "down")).toBe("calm");
  });

  it("hold overrides a toggled state, releasing hold returns to the toggle", () => {
    const c = new EmotionController("calm");
    c.handleHotkey("happy", "toggle", "down");
    expect(c.handleHotkey("angry", "hold", "down")).toBe("angry");
    expect(c.handleHotkey("angry", "hold", "up")).toBe("happy");
  });

  it("setBase changes the fallback state", () => {
    const c = new EmotionController("calm");
    c.setBase("happy");
    expect(c.handleHotkey("scared", "hold", "down")).toBe("scared");
    expect(c.handleHotkey("scared", "hold", "up")).toBe("happy");
  });
});

describe("findDuplicateHotkeys", () => {
  it("reports hotkeys used by more than one state (case/space-insensitive)", () => {
    const states = [
      state({ id: "a", hotkey: "F1" }),
      state({ id: "b", hotkey: " f1 " }),
      state({ id: "c", hotkey: "F2" }),
    ];
    const dups = findDuplicateHotkeys(states);
    expect(dups).toHaveLength(1);
    expect(dups[0].stateIds.sort()).toEqual(["a", "b"]);
  });

  it("returns empty when there are no duplicates", () => {
    const states = [state({ id: "a", hotkey: "F1" }), state({ id: "b", hotkey: "F2" })];
    expect(findDuplicateHotkeys(states)).toEqual([]);
  });
});
