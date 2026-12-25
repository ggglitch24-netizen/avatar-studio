// Avatar emotion states and hotkey-mode logic (pure, unit-tested).
// The UI layer feeds key down/up events here; this module decides which
// state is current. Priority: hold > toggle (top of stack) > press > base.

export type HotkeyMode = "press" | "hold" | "toggle";
export type HotkeyPhase = "down" | "up";

export interface MediaRef {
  kind: "image" | "video";
  url: string;
  name: string;
}

export interface AvatarStateDef {
  id: string;
  name: string;
  idleMedia: MediaRef | null;
  talkingMedia: MediaRef | null;
  hotkey?: string;
  hotkeyMode?: HotkeyMode;
}

/** While talking use the talking media; fall back to idle media. */
export function resolveMedia(state: AvatarStateDef, talking: boolean): MediaRef | null {
  if (talking && state.talkingMedia) return state.talkingMedia;
  return state.idleMedia ?? state.talkingMedia;
}

export class EmotionController {
  private baseId: string;
  private pressedId: string | null = null;
  private heldId: string | null = null;
  private toggleStack: string[] = [];

  constructor(baseStateId: string) {
    this.baseId = baseStateId;
  }

  get currentId(): string {
    if (this.heldId) return this.heldId;
    const top = this.toggleStack[this.toggleStack.length - 1];
    if (top) return top;
    return this.pressedId ?? this.baseId;
  }

  setBase(id: string): void {
    this.baseId = id;
  }

  handleHotkey(stateId: string, mode: HotkeyMode, phase: HotkeyPhase): string {
    if (mode === "press") {
      if (phase === "down") this.pressedId = stateId;
    } else if (mode === "hold") {
      if (phase === "down") this.heldId = stateId;
      else if (this.heldId === stateId) this.heldId = null;
    } else {
      // toggle
      if (phase === "down") {
        const i = this.toggleStack.indexOf(stateId);
        if (i >= 0) this.toggleStack.splice(i, 1);
        else this.toggleStack.push(stateId);
      }
    }
    return this.currentId;
  }
}

export interface DuplicateHotkey {
  hotkey: string;
  stateIds: string[];
}

/** Find normalized hotkeys assigned to more than one state. */
export function findDuplicateHotkeys(states: AvatarStateDef[]): DuplicateHotkey[] {
  const byKey = new Map<string, string[]>();
  for (const s of states) {
    const key = s.hotkey?.trim().toLowerCase();
    if (!key) continue;
    const list = byKey.get(key) ?? [];
    list.push(s.id);
    byKey.set(key, list);
  }
  return [...byKey.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([hotkey, stateIds]) => ({ hotkey, stateIds }));
}
