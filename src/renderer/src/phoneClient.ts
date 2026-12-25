// PC side of the phone-microphone link.
// Signaling (SDP/ICE + control JSON) rides a WebSocket to the phone server;
// the microphone audio itself flows over WebRTC (Opus), which handles jitter
// and packet loss far better than raw socket streaming.

import { clampGain, clampPitch, clampTone } from "../../shared/audioPresets";
import type { PresetId } from "../../shared/audioPresets";

export type PhoneControl =
  | { action: "gain"; value: number }
  | { action: "mute"; value: boolean }
  | { action: "preset"; value: PresetId }
  | { action: "tone"; value: number }
  | { action: "pitch"; value: number }
  | { action: "emotion"; stateId: string }
  | { action: "noise"; value: boolean }
  | { action: "record"; value: "start" | "stop" | "toggle" };

export interface PhoneSessionCallbacks {
  onStream: (stream: MediaStream) => void;
  onControl: (control: PhoneControl) => void;
  onStatus: (status: string) => void;
  onLatency: (ms: number) => void;
}

export function toWsUrl(httpsOrHttpUrl: string): string {
  const u = new URL(httpsOrHttpUrl);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = "/signaling";
  u.search = "";
  u.hash = "";
  return u.toString();
}

export function parsePhoneControl(data: unknown): PhoneControl | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.action === "gain" && typeof m.value === "number") {
    return { action: "gain", value: clampGain(m.value) };
  }
  if (m.action === "mute" && typeof m.value === "boolean") {
    return { action: "mute", value: m.value };
  }
  if (m.action === "preset" && typeof m.value === "string") {
    return { action: "preset", value: m.value as PresetId };
  }
  if (m.action === "tone" && typeof m.value === "number") {
    return { action: "tone", value: clampTone(m.value) };
  }
  if (m.action === "pitch" && typeof m.value === "number") {
    return { action: "pitch", value: clampPitch(m.value) };
  }
  if (m.action === "emotion" && typeof m.stateId === "string") {
    return { action: "emotion", stateId: m.stateId };
  }
  if (m.action === "noise" && typeof m.value === "boolean") {
    return { action: "noise", value: m.value };
  }
  if (
    m.action === "record" &&
    (m.value === "start" || m.value === "stop" || m.value === "toggle")
  ) {
    return { action: "record", value: m.value };
  }
  return null;
}

export class PhoneSession {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private pingTimer: number | null = null;
  private queue: RTCIceCandidateInit[] = [];

  constructor(private readonly cb: PhoneSessionCallbacks) {}

  connect(url: string, code: string): void {
    this.disconnect();
    const wsUrl = toWsUrl(url);
    this.cb.onStatus(`connecting:${wsUrl}`);
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "hello", role: "pc" }));
      ws.send(JSON.stringify({ type: "auth", role: "pc", code }));
      this.cb.onStatus("signaling-open");
      this.startPingLoop();
    };
    ws.onerror = () => this.cb.onStatus("error:signaling");
    ws.onclose = () => {
      this.stopPingLoop();
      this.cb.onStatus("disconnected");
    };
    ws.onmessage = async (ev) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg["type"] === "auth-error") {
        this.cb.onStatus(`error:${String(msg["error"] ?? "auth")}`);
        return;
      }
      if (msg["type"] === "pong" && typeof msg["ts"] === "number") {
        this.cb.onLatency(Math.max(0, Date.now() - msg["ts"]));
        return;
      }
      if (msg["type"] === "control") {
        const control = parsePhoneControl(msg);
        if (control) this.cb.onControl(control);
        return;
      }
      await this.handleSignal(msg);
    };
  }

  private async handleSignal(msg: Record<string, unknown>): Promise<void> {
    if (msg["type"] === "offer" && typeof msg["sdp"] === "string") {
      const pc = this.ensurePc();
      await pc.setRemoteDescription({ type: "offer", sdp: msg["sdp"] });
      for (const c of this.queue.splice(0)) {
        try { await pc.addIceCandidate(c); } catch { /* stale candidate */ }
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.send({ type: "answer", sdp: pc.localDescription?.sdp ?? answer.sdp });
      this.cb.onStatus("connected");
    } else if (msg["type"] === "candidate" && msg["candidate"]) {
      const candidate = msg["candidate"] as RTCIceCandidateInit;
      const pc = this.pc;
      if (pc && pc.remoteDescription) {
        try { await pc.addIceCandidate(candidate); } catch { /* stale */ }
      } else {
        this.queue.push(candidate);
      }
    }
  }

  private ensurePc(): RTCPeerConnection {
    if (this.pc) return this.pc;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    this.pc = pc;
    pc.ontrack = (ev) => {
      if (ev.streams[0] && ev.track.kind === "audio") this.cb.onStream(ev.streams[0]);
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) this.send({ type: "candidate", candidate: ev.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => this.cb.onStatus(`pc:${pc.connectionState}`);
    return pc;
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: "ping", ts: Date.now() });
    }, 3000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  send(obj: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  disconnect(): void {
    this.stopPingLoop();
    try { this.ws?.close(); } catch { /* noop */ }
    try { this.pc?.close(); } catch { /* noop */ }
    this.ws = null;
    this.pc = null;
    this.queue = [];
  }
}
