// PC side of the phone-microphone link.
// Signaling (SDP/ICE + control JSON) rides a WebSocket to the phone server;
// the microphone audio itself flows over WebRTC (Opus), which handles jitter
// and packet loss far better than raw socket streaming.

import { Peer, type DataConnection, type MediaConnection } from "peerjs";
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
  // Internet mode (PeerJS cloud broker): peer-to-peer data + media calls.
  private peer: Peer | null = null;
  private peerConn: DataConnection | null = null;
  private peerCall: MediaConnection | null = null;
  private sessionCode = "";
  private silentCtx: AudioContext | null = null;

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

  /**
   * Internet mode: register on the public PeerJS broker under
   * `avs-pc-<sessionCode>` and wait for the phone page to connect.
   * The phone must pass the same code in its auth message before any
   * audio is accepted (see handlePeerData).
   */
  connectInternet(sessionCode: string): void {
    this.disconnect();
    const code = sessionCode.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!code) {
      this.cb.onStatus("error:empty-session-code");
      return;
    }
    this.sessionCode = code;
    const peer = new Peer(`avs-pc-${code}`);
    this.peer = peer;
    this.cb.onStatus(`internet:waiting:${code}`);
    peer.on("open", () => this.cb.onStatus("internet:ready"));
    peer.on("error", (err) => this.cb.onStatus(`error:${err.type}`));
    peer.on("disconnected", () => {
      try { peer.reconnect(); } catch { /* still down */ }
    });
    peer.on("connection", (conn) => {
      this.peerConn = conn;
      conn.on("data", (data) => this.handlePeerData(conn, data));
      conn.on("close", () => {
        if (this.peerConn === conn) this.peerConn = null;
        this.cb.onStatus("disconnected");
      });
    });
    peer.on("call", (call) => {
      this.peerCall = call;
      // Answer with a silent stream so the phone's call completes; the
      // phone's microphone arrives on the call's remote 'stream' event.
      call.answer(this.silentStream());
      call.on("stream", (stream) => this.cb.onStream(stream));
      call.on("close", () => {
        if (this.peerCall === call) this.peerCall = null;
      });
    });
    this.startPingLoop();
  }

  private handlePeerData(conn: DataConnection, raw: unknown): void {
    let msg: Record<string, unknown> | null = null;
    if (typeof raw === "string") {
      try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    } else if (raw && typeof raw === "object") {
      msg = raw as Record<string, unknown>;
    }
    if (!msg) return;
    if (msg["type"] === "auth") {
      const given = String(msg["code"] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (given === this.sessionCode && this.sessionCode) {
        conn.send({ type: "auth-ok" });
        this.cb.onStatus("connected");
      } else {
        conn.send({ type: "auth-error", error: "invalid-code" });
        conn.close();
      }
      return;
    }
    if (msg["type"] === "pong" && typeof msg["ts"] === "number") {
      this.cb.onLatency(Math.max(0, Date.now() - msg["ts"]));
      return;
    }
    if (msg["type"] === "control") {
      const control = parsePhoneControl(msg);
      if (control) this.cb.onControl(control);
    }
  }

  /** Silent output stream used to answer internet-mode media calls. */
  private silentStream(): MediaStream {
    if (!this.silentCtx) this.silentCtx = new AudioContext();
    return this.silentCtx.createMediaStreamDestination().stream;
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
    if (this.peerConn && this.peerConn.open) {
      try {
        this.peerConn.send(obj);
        return;
      } catch { /* fall through to websocket */ }
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  disconnect(): void {
    this.stopPingLoop();
    try { this.ws?.close(); } catch { /* noop */ }
    try { this.pc?.close(); } catch { /* noop */ }
    try { this.peerConn?.close(); } catch { /* noop */ }
    try { this.peer?.destroy(); } catch { /* noop */ }
    this.ws = null;
    this.pc = null;
    this.peer = null;
    this.peerConn = null;
    this.peerCall = null;
    this.sessionCode = "";
    this.queue = [];
  }
}
