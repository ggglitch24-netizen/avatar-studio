import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  EmotionController,
  findDuplicateHotkeys,
  resolveMedia,
  type AvatarStateDef,
  type HotkeyMode,
  type MediaRef,
} from "../../shared/avatarState";
import { SpeechGate } from "../../shared/speechGate";
import { AUDIO_PRESETS, clampGain, getPreset, type PresetId } from "../../shared/audioPresets";
import { parseUpdateManifest, type UpdateCheckResult } from "../../shared/updateCheck";
import { AudioEngine, type AudioInputKind } from "./audioEngine";
import { PhoneSession, type PhoneControl } from "./phoneClient";
// Structural mirrors of the preload bridge (src/preload/index.ts). Kept local
// so the web tsconfig does not pull the Electron preload project in.
interface DesktopSourceInfo { id: string; name: string; isScreen: boolean; thumbnailDataUrl: string }
interface UpdaterCheckResult { status: "dev" | "available" | "latest" | "error"; version?: string | null; message?: string }
interface RecordingStartResult { ok: boolean; error?: string }
interface RecordingStopResult { bytesWritten: number; chunkCount: number; filePath: string }
interface PhoneHostState { running: boolean; url?: string; lanUrl?: string; code?: string; port?: number; qrDataUrl?: string; error?: string }
interface AvatarStudioApi {
  getSources: () => Promise<DesktopSourceInfo[]>;
  setNextSource: (sourceId: string) => Promise<boolean>;
  checkForUpdates: () => Promise<UpdaterCheckResult>;
  downloadUpdate: () => Promise<{ ok: boolean; message?: string }>;
  installUpdate: () => Promise<{ ok: boolean }>;
  onUpdateProgress: (cb: (percent: number) => void) => () => void;
  chooseRecordingPath: (defaultName: string) => Promise<string | null>;
  startRecordingFile: (filePath: string) => Promise<RecordingStartResult>;
  appendRecordingChunk: (chunk: ArrayBuffer) => Promise<boolean>;
  stopRecordingFile: () => Promise<RecordingStopResult | null>;
  startPhoneHost: () => Promise<PhoneHostState>;
  stopPhoneHost: () => Promise<PhoneHostState>;
  phoneHostStatus: () => Promise<PhoneHostState>;
}

declare global {
  interface Window {
    api?: AvatarStudioApi;
  }
}

// Keep in sync with package.json "version".
const APP_VERSION = "0.2.2";
// Static updates site (Vercel). Artifacts themselves live on GitHub Releases;
// this manifest is what the in-app "Check for updates" button reads first.
// NOTE: currently a temporary Vercel deployment — after the owner claims it
// (or deploys the site permanently), point this at the permanent domain.
const UPDATE_MANIFEST_URL = "https://brisk-flurry-gu67w1m-cook-6d36.vercel.app/updates/latest.json";
// Public phone-control website (Vercel). The phone page served from here
// uses internet mode (PeerJS broker + WebRTC) instead of the LAN server.
const PHONE_SITE_URL = "https://swift-neon-11fvam8-cook-6d36.vercel.app";

type Tab = "record" | "character" | "audio" | "phone" | "settings";
type Lang = "ar" | "en";

const T = {
  ar: {
    record: "تسجيل", character: "الشخصية", audio: "الصوت", phone: "الموبايل", settings: "الإعدادات",
    appName: "استوديو الأفاتار", tagline: "شاشة + صوت + شخصية في برنامج واحد",
  },
  en: {
    record: "Record", character: "Character", audio: "Audio", phone: "Phone", settings: "Settings",
    appName: "Avatar Studio", tagline: "Screen + audio + character in one app",
  },
} as const;

function initialStates(): AvatarStateDef[] {
  return [
    { id: "calm", name: "طبيعي", idleMedia: null, talkingMedia: null, hotkey: "F1", hotkeyMode: "press" },
    { id: "happy", name: "سعيد", idleMedia: null, talkingMedia: null, hotkey: "F2", hotkeyMode: "press" },
    { id: "angry", name: "غاضب", idleMedia: null, talkingMedia: null, hotkey: "F3", hotkeyMode: "hold" },
    { id: "scared", name: "خائف", idleMedia: null, talkingMedia: null, hotkey: "F4", hotkeyMode: "toggle" },
  ];
}

function mediaFromFile(file: File): MediaRef {
  return {
    kind: file.type.startsWith("video/") ? "video" : "image",
    url: URL.createObjectURL(file),
    name: file.name,
  };
}

function normalizeHotkey(key: string): string {
  return key.trim().toLowerCase();
}

const SETTINGS_KEY = "avatar-studio-settings-v1";
function loadSavedSettings(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
function numSetting(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
function boolSetting(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}
function strSetting(v: unknown, fallback: string): string {
  return typeof v === "string" && v ? v : fallback;
}

export default function App() {
  const saved = useRef(loadSavedSettings()).current;
  const [tab, setTab] = useState<Tab>("record");
  const [lang, setLang] = useState<Lang>(() => (saved.lang === "en" ? "en" : "ar"));
  const t = T[lang];

  // ---- character state -------------------------------------------------
  const [states, setStates] = useState<AvatarStateDef[]>(initialStates);
  const [selectedStateId, setSelectedStateId] = useState("calm");
  const [currentStateId, setCurrentStateId] = useState("calm");
  const [talking, setTalking] = useState(false);
  const [manualTalk, setManualTalk] = useState(false);
  const [threshold, setThreshold] = useState(() => numSetting(saved.threshold, 0.08));
  const [capturingHotkeyFor, setCapturingHotkeyFor] = useState<string | null>(null);
  const [newStateName, setNewStateName] = useState("");
  const [avatarX, setAvatarX] = useState(() => numSetting(saved.avatarX, 72));
  const [avatarY, setAvatarY] = useState(() => numSetting(saved.avatarY, 78));
  const [avatarScale, setAvatarScale] = useState(() => numSetting(saved.avatarScale, 38));
  const [avatarFlip, setAvatarFlip] = useState(() => boolSetting(saved.avatarFlip, false));
  const [dragSlot, setDragSlot] = useState<string | null>(null);

  const statesRef = useRef(states);
  statesRef.current = states;
  const controllerRef = useRef(new EmotionController("calm"));
  const gateRef = useRef(new SpeechGate({ threshold: 0.08, attackMs: 30, releaseMs: 250 }));
  const talkingRef = useRef(false);
  const manualTalkRef = useRef(false);
  manualTalkRef.current = manualTalk;

  const selectedState = states.find((s) => s.id === selectedStateId) ?? states[0];
  const currentState = states.find((s) => s.id === currentStateId) ?? states[0];
  const effectiveTalking = talking || manualTalk;
  const currentMedia = resolveMedia(currentState, effectiveTalking);
  const duplicateHotkeys = findDuplicateHotkeys(states);

  // ---- screen / recording ---------------------------------------------
  const [sources, setSources] = useState<DesktopSourceInfo[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [fps, setFps] = useState(() => numSetting(saved.fps, 30));
  const [cropEnabled, setCropEnabled] = useState(false);
  const [crop, setCrop] = useState({ x: 10, y: 10, w: 70, h: 70 });
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [savedInfo, setSavedInfo] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const avatarImgRef = useRef<HTMLImageElement>(null);
  const avatarVideoRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingRef = useRef(false);
  recordingRef.current = recording;
  const startRecordingRef = useRef<(() => Promise<void> | void) | null>(null);
  const stopRecordingRef = useRef<(() => Promise<void> | void) | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const chunkChainRef = useRef<Promise<void>>(Promise.resolve());
  const recordingFilePathRef = useRef<string | null>(null);
  const recordingWriteFailedRef = useRef(false);
  const rafRef = useRef<number>(0);
  const frameRef = useRef(0);

  // ---- audio ------------------------------------------------------------
  const engineRef = useRef<AudioEngine | null>(null);
  if (!engineRef.current) engineRef.current = new AudioEngine();
  const [audioKind, setAudioKind] = useState<AudioInputKind>(() => (saved.audioKind === "system" || saved.audioKind === "phone" ? saved.audioKind : "mic"));
  const [audioOn, setAudioOn] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState("");
  const [gain, setGain] = useState(() => numSetting(saved.gain, 1));
  const [muted, setMuted] = useState(false);
  const [noiseOn, setNoiseOn] = useState(() => boolSetting(saved.noiseOn, true));
  const [monitorOn, setMonitorOn] = useState(() => boolSetting(saved.monitorOn, false));
  const [presetId, setPresetId] = useState<PresetId>(() => (typeof saved.presetId === "string" ? (saved.presetId as PresetId) : "normal"));
  const [audioError, setAudioError] = useState<string | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);

  // ---- phone --------------------------------------------------------------
  const defaultPhoneUrl =
    typeof window !== "undefined" && window.location.protocol.startsWith("http")
      ? `${window.location.protocol}//${window.location.hostname}:8443`
      : "https://localhost:8443";
  const [phoneUrl, setPhoneUrl] = useState(() => strSetting(saved.phoneUrl, defaultPhoneUrl));
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneStatus, setPhoneStatus] = useState("—");
  const [phoneLatency, setPhoneLatency] = useState<number | null>(null);
  const [hostState, setHostState] = useState<PhoneHostState | null>(null);
  const [hostBusy, setHostBusy] = useState(false);
  const [netCode, setNetCode] = useState("");
  const [netQr, setNetQr] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [phoneStreamActive, setPhoneStreamActive] = useState(false);
  const [lastPhoneControl, setLastPhoneControl] = useState<string>("—");
  const phoneSessionRef = useRef<PhoneSession | null>(null);

  // ---- settings / updates -------------------------------------------------
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | string | null>(null);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  const applyCurrentFromController = () => setCurrentStateId(controllerRef.current.currentId);

  const applyPhoneControl = (control: PhoneControl) => {
    const engine = engineRef.current!;
    if (control.action === "gain") {
      setGain(control.value);
      engine.setGain(muted ? 0 : control.value);
      setLastPhoneControl(`gain=${control.value.toFixed(2)}`);
    } else if (control.action === "mute") {
      setMuted(control.value);
      engine.setGain(control.value ? 0 : gain);
      setLastPhoneControl(`mute=${control.value}`);
    } else if (control.action === "preset") {
      const preset = getPreset(control.value);
      setPresetId(preset.id);
      void engine.applyPreset(preset.id, activeStreamRef.current);
      setLastPhoneControl(`preset=${preset.id}`);
    } else if (control.action === "tone") {
      engine.setTone(control.value);
      setLastPhoneControl(`tone=×${control.value.toFixed(2)}`);
    } else if (control.action === "pitch") {
      void engine.setPitchMultiplier(control.value);
      setLastPhoneControl(`pitch=×${control.value.toFixed(2)}`);
    } else if (control.action === "emotion") {
      controllerRef.current.handleHotkey(control.stateId, "press", "down");
      applyCurrentFromController();
      setLastPhoneControl(`emotion=${control.stateId}`);
    } else if (control.action === "noise") {
      setNoiseOn(control.value);
      setLastPhoneControl(`noise=${control.value} (يُطبق عند بدء المايك/الموبايل)`);
    } else if (control.action === "record") {
      const isRecording = recordingRef.current;
      if (control.value === "start" || (control.value === "toggle" && !isRecording)) {
        if (screenStream) startRecordingRef.current?.();
        else setLastPhoneControl("record ignored: no screen preview is running");
      } else {
        stopRecordingRef.current?.();
      }
      setLastPhoneControl(`record=${control.value}`);
    }
  };
  const applyPhoneControlRef = useRef(applyPhoneControl);
  applyPhoneControlRef.current = applyPhoneControl;

  // Speech gate follows the threshold slider.
  useEffect(() => {
    gateRef.current = new SpeechGate({ threshold, attackMs: 30, releaseMs: 250 });
  }, [threshold]);

  // Hotkeys (only while this app window has focus; the global hook that also
  // works while a game is focused arrives with the native module in T5).
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName);
    };
    const comboOf = (e: KeyboardEvent) => {
      const parts: string[] = [];
      if (e.ctrlKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
      return parts.join("+");
    };
    const onDown = (e: KeyboardEvent) => {
      if (capturingHotkeyFor) {
        if (e.key === "Escape") { setCapturingHotkeyFor(null); return; }
        const combo = comboOf(e);
        setStates((prev) => prev.map((s) => (s.id === capturingHotkeyFor ? { ...s, hotkey: combo } : s)));
        setCapturingHotkeyFor(null);
        return;
      }
      if (isTyping(e)) return;
      const key = normalizeHotkey(e.key);
      for (const s of statesRef.current) {
        if (s.hotkey && normalizeHotkey(s.hotkey) === key) {
          controllerRef.current.handleHotkey(s.id, s.hotkeyMode ?? "press", "down");
          applyCurrentFromController();
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (capturingHotkeyFor || isTyping(e)) return;
      const key = normalizeHotkey(e.key);
      for (const s of statesRef.current) {
        if (s.hotkey && normalizeHotkey(s.hotkey) === key) {
          controllerRef.current.handleHotkey(s.id, s.hotkeyMode ?? "press", "up");
          applyCurrentFromController();
        }
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [capturingHotkeyFor]);

  // Level + speech-gate loop: runs from mount, independent of the screen
  // preview, so the Audio tab meter and avatar talking react to the mic
  // on every tab (the composite draw loop below only runs with preview).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      frameRef.current += 1;
      if (frameRef.current % 6 === 0) {
        const level = engineRef.current?.getLevel() ?? 0;
        setAudioLevel(level);
        const now = performance.now();
        const nowTalking = gateRef.current.update(activeStreamRef.current ? level : 0, now) || manualTalkRef.current;
        if (nowTalking !== talkingRef.current) {
          talkingRef.current = nowTalking;
          setTalking(nowTalking && !manualTalkRef.current);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Composite preview/recording loop: screen (optionally cropped) + avatar.
  useEffect(() => {
    if (!screenStream) return;
    const video = screenVideoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    video.srcObject = screenStream;
    void video.play().catch(() => undefined);

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (ctx && video.videoWidth > 0) {
        const W = canvas.width;
        const H = canvas.height;
        let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
        if (cropEnabled) {
          sx = (crop.x / 100) * video.videoWidth;
          sy = (crop.y / 100) * video.videoHeight;
          sw = Math.max(2, (crop.w / 100) * video.videoWidth);
          sh = Math.max(2, (crop.h / 100) * video.videoHeight);
        }
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, H);
        // cover-fit the (cropped) source into the canvas
        const scale = Math.max(W / sw, H / sh);
        const dw = sw * scale;
        const dh = sh * scale;
        ctx.drawImage(video, sx, sy, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);

        const media = resolveMedia(
          statesRef.current.find((s) => s.id === controllerRef.current.currentId) ?? statesRef.current[0],
          talkingRef.current || manualTalkRef.current,
        );
        const el = media?.kind === "video" ? avatarVideoRef.current : avatarImgRef.current;
        if (media && el) {
          const natW = media.kind === "video" ? (el as HTMLVideoElement).videoWidth : (el as HTMLImageElement).naturalWidth;
          const natH = media.kind === "video" ? (el as HTMLVideoElement).videoHeight : (el as HTMLImageElement).naturalHeight;
          if (natW > 0 && natH > 0) {
            const tw = (W * avatarScale) / 100;
            const th = tw * (natH / natW);
            const cx = (W * avatarX) / 100;
            const cy = (H * avatarY) / 100;
            ctx.save();
            if (avatarFlip) {
              ctx.translate(cx, 0);
              ctx.scale(-1, 1);
              ctx.translate(-cx, 0);
            }
            ctx.drawImage(el, cx - tw / 2, cy - th / 2, tw, th);
            ctx.restore();
          }
        }

      }
      rafRef.current = requestAnimationFrame(draw);
    };
    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenStream, cropEnabled, crop, avatarX, avatarY, avatarScale, avatarFlip]);

  useEffect(() => {
    if (!recording) return;
    const iv = window.setInterval(() => setRecordSecs((s) => s + 1), 1000);
    return () => window.clearInterval(iv);
  }, [recording]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      phoneSessionRef.current?.disconnect();
      micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  // ---- record actions -----------------------------------------------------
  const refreshSources = async () => {
    setRecordError(null);
    if (!window.api) return;
    try {
      setSources(await window.api.getSources());
    } catch (err) {
      setRecordError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (tab === "record") void refreshSources();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const startScreen = async (sourceId?: string) => {
    setRecordError(null);
    try {
      if (window.api && sourceId) await window.api.setNextSource(sourceId);
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: fps } },
        audio: true,
      });
      setScreenStream(stream);
    } catch (err) {
      setRecordError(
        err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      );
    }
  };

  const stopScreen = () => {
    if (recording) stopRecording();
    screenStream?.getTracks().forEach((tr) => tr.stop());
    setScreenStream(null);
  };

  const pickMime = () => {
    const candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    return candidates.find((c) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) ?? "";
  };

  const startRecording = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !screenStream) return;
    setRecordError(null);
    setSavedInfo(null);

    // Electron: stream chunks straight to the chosen file on disk as they
    // arrive (once per second), so long recordings stay flat in memory.
    // Browser preview (no Electron bridge): fall back to one in-memory
    // Blob that downloads at the end — fine for short tests only.
    let filePath: string | null = null;
    if (window.api) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      filePath = await window.api.chooseRecordingPath(`avatar-studio-${stamp}.webm`);
      if (!filePath) {
        setRecordError("اتلغى اختيار مكان حفظ التسجيل — التسجيل ما بدأش.");
        return;
      }
      const started = await window.api.startRecordingFile(filePath);
      if (!started.ok) {
        setRecordError(`مش قادر أفتح ملف الحفظ: ${started.error ?? ""}`);
        return;
      }
    }
    recordingFilePathRef.current = filePath;
    recordingWriteFailedRef.current = false;
    chunkChainRef.current = Promise.resolve();

    const canvasStream = canvas.captureStream(fps);
    const audioStream = engineRef.current?.getOutputStream();
    const combined = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...(audioStream ? audioStream.getAudioTracks() : []),
    ]);
    const mime = pickMime();
    const recorder = new MediaRecorder(combined, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size <= 0) return;
      const api = window.api;
      if (recordingFilePathRef.current && api) {
        chunkChainRef.current = chunkChainRef.current.then(async () => {
          if (recordingWriteFailedRef.current) return;
          try {
            await api.appendRecordingChunk(await e.data.arrayBuffer());
          } catch (err) {
            recordingWriteFailedRef.current = true;
            setRecordError(
              `فشل الكتابة على الهارد أثناء التسجيل: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        });
      } else {
        chunksRef.current.push(e.data);
      }
    };
    recorder.onstop = async () => {
      const path = recordingFilePathRef.current;
      const api = window.api;
      if (path && api) {
        try {
          await chunkChainRef.current;
          const stats = await api.stopRecordingFile();
          if (stats) {
            setSavedInfo(
              `اتسجل على الهارد: ${stats.filePath} (${(stats.bytesWritten / 1048576).toFixed(1)} MB · ${stats.chunkCount} مقطع/ثانية)`,
            );
          }
          if (recordingWriteFailedRef.current) {
            setRecordError("التسجيل توقف عن الكتابة بسبب خطأ أعلاه — الجزء المكتوب حتى الخطأ محفوظ في المسار المعروض.");
          }
        } catch (err) {
          setRecordError(
            `مشكلة في إنهاء ملف التسجيل (${err instanceof Error ? err.message : String(err)}) — المسار: ${path}`,
          );
          try { await api.stopRecordingFile(); } catch { /* already closed/failed */ }
        } finally {
          recordingFilePathRef.current = null;
        }
        return;
      }
      const blob = new Blob(chunksRef.current, { type: mime || "video/webm" });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      const a = document.createElement("a");
      a.href = url;
      a.download = `avatar-studio-${new Date().toISOString().replace(/[:.]/g, "-")}.webm`;
      a.click();
    };
    recorder.start(1000);
    recorderRef.current = recorder;
    setRecordSecs(0);
    setRecording(true);
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
  };
  startRecordingRef.current = startRecording;
  stopRecordingRef.current = stopRecording;

  // ---- audio actions --------------------------------------------------------
  const attachStream = async (kind: AudioInputKind, stream: MediaStream, owned = true) => {
    const engine = engineRef.current!;
    await engine.startInput(kind, stream);
    engine.setGain(muted ? 0 : gain);
    activeStreamRef.current = stream;
    setAudioKind(kind);
    setAudioOn(true);
    if (owned && kind === "mic") micStreamRef.current = stream;
  };

  const startMic = async () => {
    setAudioError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
          echoCancellation: true,
          noiseSuppression: noiseOn,
          autoGainControl: false,
        },
      });
      await attachStream("mic", stream);
      await listMics();
    } catch (err) {
      setAudioError(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    }
  };

  const startSystemAudio = async () => {
    setAudioError(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const audioTracks = stream.getAudioTracks();
      stream.getVideoTracks().forEach((tr) => tr.stop());
      if (audioTracks.length === 0) {
        throw new Error("لم يصل مسار صوت من النظام — في Electron لازم مصدر فيديو مع audio: 'loopback'، وفي المتصفح فعّل «مشاركة صوت التبويب/الشاشة».");
      }
      await attachStream("system", new MediaStream(audioTracks));
    } catch (err) {
      setAudioError(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    }
  };

  const listMics = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setMicDevices(devices.filter((d) => d.kind === "audioinput"));
    } catch {
      setMicDevices([]);
    }
  };
  useEffect(() => {
    if (tab === "audio") void listMics();
  }, [tab]);

  useEffect(() => {
    if (tab === "phone") void refreshHostStatus();
  }, [tab]);

  const stopAudio = () => {
    engineRef.current?.stop();
    micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    micStreamRef.current = null;
    activeStreamRef.current = null;
    setAudioOn(false);
    setAudioLevel(0);
    setPhoneStreamActive(false);
  };

  const applyPreset = (id: PresetId) => {
    setPresetId(id);
    void engineRef.current?.applyPreset(id, activeStreamRef.current);
  };

  // ---- character actions -----------------------------------------------------
  const addState = () => {
    const name = newStateName.trim();
    if (!name) return;
    const id = `state-${Date.now().toString(36)}`;
    setStates((prev) => [...prev, { id, name, idleMedia: null, talkingMedia: null, hotkeyMode: "press" }]);
    setSelectedStateId(id);
    setNewStateName("");
  };

  const deleteSelectedState = () => {
    if (states.length <= 1) return;
    const remaining = states.filter((s) => s.id !== selectedStateId);
    setStates(remaining);
    const nextBase = remaining[0].id;
    controllerRef.current.setBase(nextBase);
    setSelectedStateId(nextBase);
    applyCurrentFromController();
  };

  const setSelectedMedia = (slot: "idleMedia" | "talkingMedia", file: File | undefined) => {
    if (!file) return;
    const media = mediaFromFile(file);
    setStates((prev) => prev.map((s) => (s.id === selectedState.id ? { ...s, [slot]: media } : s)));
  };

  // ---- phone actions ------------------------------------------------------------
  const ensurePhoneSession = () => {
    if (!phoneSessionRef.current) {
      phoneSessionRef.current = new PhoneSession({
        onStream: (stream) => {
          void attachStream("phone", stream, false);
          setPhoneStreamActive(true);
          setPhoneStatus("audio-streaming");
        },
        onControl: (control) => applyPhoneControlRef.current(control),
        onStatus: setPhoneStatus,
        onLatency: setPhoneLatency,
      });
    }
    return phoneSessionRef.current;
  };

  const connectPhone = () => {
    ensurePhoneSession().connect(phoneUrl, phoneCode);
  };

  const startInternetSession = async () => {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    setNetCode(code);
    ensurePhoneSession().connectInternet(code);
    try { setNetQr(await QRCode.toDataURL(PHONE_SITE_URL, { width: 512, margin: 2 })); } catch { setNetQr(null); }
  };

  // Show the numeric pairing code automatically the first time the
  // Phone tab opens — type it into the phone website and it connects.
  const didAutoNetRef = useRef(false);
  useEffect(() => {
    if (tab === "phone" && !didAutoNetRef.current) {
      didAutoNetRef.current = true;
      void startInternetSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const refreshHostStatus = async () => {
    if (!window.api) return;
    try { setHostState(await window.api.phoneHostStatus()); } catch { /* status is best-effort */ }
  };

  const startHostedServer = async () => {
    if (!window.api) return;
    setHostBusy(true);
    try {
      const st = await window.api.startPhoneHost();
      setHostState(st);
      if (st.running) {
        if (st.url) setPhoneUrl(st.url.replace(/\/phone$/, ""));
        if (st.code) setPhoneCode(st.code);
      }
    } catch (err) {
      setHostState({ running: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      setHostBusy(false);
    }
  };

  const stopHostedServer = async () => {
    if (!window.api) return;
    setHostBusy(true);
    try { setHostState(await window.api.stopPhoneHost()); } finally { setHostBusy(false); }
  };

  const disconnectPhone = () => {
    phoneSessionRef.current?.disconnect();
    setPhoneStatus("disconnected");
    setPhoneLatency(null);
  };

  const makeQr = async () => {
    try {
      const target = `${phoneUrl.replace(/\/$/, "")}/phone`;
      setQrDataUrl(await QRCode.toDataURL(target, { width: 512, margin: 2 }));
    } catch (err) {
      setRecordError(err instanceof Error ? err.message : String(err));
    }
  };

  const sendPhoneEmotion = (stateId: string) => {
    controllerRef.current.handleHotkey(stateId, "press", "down");
    applyCurrentFromController();
    phoneSessionRef.current?.send({ type: "control", action: "emotion", stateId });
  };

  // ---- updates -------------------------------------------------------------------
  const downloadAndStageUpdate = async () => {
    const api = window.api;
    if (!api?.downloadUpdate) return;
    setUpdateDownloading(true);
    setUpdateProgress(0);
    try {
      const r = await api.downloadUpdate();
      if (r.ok) {
        setUpdateReady(true);
        setUpdateProgress(100);
      } else if (r.message) {
        setUpdateResult(r.message);
      }
    } catch (err) {
      setUpdateResult(
        lang === "ar"
          ? `تعذّر تحميل التحديث: ${err instanceof Error ? err.message : String(err)}`
          : `Could not download the update: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setUpdateDownloading(false);
    }
  };

  const checkUpdates = async (silent = false) => {
    if (!silent) {
      setUpdateChecking(true);
      setUpdateResult(null);
      setUpdateReady(false);
      setUpdateProgress(null);
    }
    // Preferred path in the installed app: electron-updater (GitHub feed).
    // Pressing the button checks, downloads, and stages the update;
    // the banner then offers restart-and-install.
    const api = window.api;
    if (api?.checkForUpdates) {
      try {
        const r = await api.checkForUpdates();
        if (r.status === "available") {
          setUpdateResult({ status: "update-available", latestVersion: r.version ?? "", downloadUrl: "", notes: "" });
          if (!silent) {
            setUpdateChecking(false);
            void downloadAndStageUpdate();
          }
          return;
        }
        if (r.status === "latest") {
          setUpdateResult({ status: "up-to-date", latestVersion: r.version ?? APP_VERSION });
          if (!silent) setUpdateChecking(false);
          return;
        }
        // dev/error: fall through to the manifest check below
      } catch {
        // fall through to the manifest check below
      }
    }
    try {
      const res = await fetch(UPDATE_MANIFEST_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: unknown = await res.json();
      setUpdateResult(parseUpdateManifest(json, APP_VERSION));
    } catch (err) {
      if (!silent) {
        setUpdateResult(
          lang === "ar"
            ? `تعذّر التحقق من التحديثات: ${err instanceof Error ? err.message : String(err)}`
            : `Could not check for updates: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } finally {
      if (!silent) setUpdateChecking(false);
    }
  };

  // Auto-check once per launch: updates surface inside the app itself
  // (banner below) instead of needing a manual visit to Settings.
  const didAutoCheckRef = useRef(false);
  useEffect(() => {
    if (didAutoCheckRef.current) return;
    didAutoCheckRef.current = true;
    void checkUpdates(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const off = window.api?.onUpdateProgress?.((pct) => setUpdateProgress(pct));
    return () => { off?.(); };
  }, []);

  // Persist everyday preferences across restarts.
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        lang, threshold, avatarX, avatarY, avatarScale, avatarFlip, fps,
        audioKind, gain, noiseOn, monitorOn, presetId, phoneUrl,
      }));
    } catch { /* storage unavailable */ }
  }, [lang, threshold, avatarX, avatarY, avatarScale, avatarFlip, fps, audioKind, gain, noiseOn, monitorOn, presetId, phoneUrl]);

  const formatTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const navItems: { id: Tab; label: string; icon: string }[] = [
    { id: "record", label: t.record, icon: "⏺" },
    { id: "character", label: t.character, icon: "🎭" },
    { id: "audio", label: t.audio, icon: "🎙" },
    { id: "phone", label: t.phone, icon: "📱" },
    { id: "settings", label: t.settings, icon: "⚙" },
  ];

  return (
    <div className="layout" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      <aside className="sidebar">
        <div className="brand">{t.appName}</div>
        <div className="brand-sub">{t.tagline}</div>
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`nav-btn${tab === item.id ? " active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            <span className="nav-ico" aria-hidden>{item.icon}</span>
            {item.label}
          </button>
        ))}
        <div className="sidebar-foot">
          {lang === "ar" ? "الإصدار" : "Version"} <span className="mono">{APP_VERSION}</span>
          <br />
          {window.api ? "Electron" : lang === "ar" ? "نسخة متصفح (تجربة)" : "Browser preview"}
        </div>
      </aside>

      <main className="main">
        {updateResult && typeof updateResult === "object" && updateResult.status === "update-available" && (
          <div className="notice notice-ok" style={{ marginBottom: 16 }}>
            🎉 {lang === "ar" ? "في تحديث جديد للبرنامج" : "A new program update is available"}:{" "}
            <span className="mono">{updateResult.latestVersion}</span>
            {updateResult.notes && <div>{updateResult.notes}</div>}
            {updateReady ? (
              <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => void window.api?.installUpdate()}>
                {lang === "ar" ? "إعادة تشغيل وتثبيت التحديث الآن" : "Restart and install the update now"}
              </button>
            ) : updateDownloading ? (
              <div className="small" style={{ marginTop: 8 }}>
                ⏳ {lang === "ar" ? "بيحمّل التحديث" : "Downloading update"}… {updateProgress ?? 0}%
              </div>
            ) : window.api?.downloadUpdate ? (
              <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => void downloadAndStageUpdate()}>
                {lang === "ar" ? "تحميل التحديث وتثبيته" : "Download and install update"}
              </button>
            ) : updateResult.downloadUrl ? (
              <a href={updateResult.downloadUrl} target="_blank" rel="noreferrer">
                {lang === "ar" ? "تحميل التحديث" : "Download update"}
              </a>
            ) : (
              <span className="small">
                {lang === "ar"
                  ? "التحميل من موقع البرنامج — الرابط في تاب الإعدادات."
                  : "Download from the program website — link is in the Settings tab."}
              </span>
            )}
          </div>
        )}
        {tab === "record" && (
          <section>
            <h1>{t.record}</h1>
            <p className="sub">
              {lang === "ar"
                ? "اختر شاشة أو نافذة، شغّل المعاينة، وبعدين سجّل — الشخصية هتظهر فوق التسجيل وتتحرك مع صوتك."
                : "Pick a screen or window, start the preview, then record — the avatar is drawn over the recording and reacts to your voice."}
            </p>

            {!window.api && (
              <div className="notice notice-info" style={{ marginBottom: 16 }}>
                {lang === "ar"
                  ? "دي نسخة المتصفح التجريبية: اختيار الشاشة هيكون من منتقي المتصفح نفسه، والتسجيل بيتحفظ كملف WebM في الذاكرة وينزل آخر التسجيل. في نسخة Electron التسجيل بيتكتب على الهارد أول بأول أثناء التسجيل."
                  : "This is the browser preview: the browser's own picker chooses the source, and recording is one in-memory WebM downloaded at the end. In the Electron app, recording streams to disk chunk by chunk."}
              </div>
            )}

            {window.api && sources.length > 0 && (
              <>
                <h2>{lang === "ar" ? "اختر المصدر" : "Choose a source"}</h2>
                <div className="source-grid" style={{ marginBottom: 16 }}>
                  {sources.map((s) => (
                    <button
                      key={s.id}
                      className={`source-card${selectedSourceId === s.id ? " selected" : ""}`}
                      onClick={() => setSelectedSourceId(s.id)}
                    >
                      {s.thumbnailDataUrl && <img src={s.thumbnailDataUrl} alt="" />}
                      <div className="source-name">{s.isScreen ? "🖥 " : "🪟 "}{s.name}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="card">
              <div className="row">
                <button className="btn" onClick={() => void refreshSources()}>{lang === "ar" ? "تحديث المصادر" : "Refresh sources"}</button>
                <button className="btn btn-primary" onClick={() => void startScreen(selectedSourceId ?? undefined)}>
                  {lang === "ar" ? "بدء المعاينة" : "Start preview"}
                </button>
                <button className="btn" onClick={stopScreen} disabled={!screenStream}>{lang === "ar" ? "إيقاف المعاينة" : "Stop preview"}</button>
                <span style={{ flex: 1 }} />
                <label className="field">
                  {lang === "ar" ? "فريم" : "FPS"}
                  <select value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                    <option value={30}>30</option>
                    <option value={60}>60</option>
                  </select>
                </label>
                <label className="field">
                  <input type="checkbox" checked={cropEnabled} onChange={(e) => setCropEnabled(e.target.checked)} />
                  {lang === "ar" ? "قصّ منطقة" : "Crop region"}
                </label>
              </div>
              {cropEnabled && (
                <div className="row" style={{ marginTop: 12 }}>
                  {(["x", "y", "w", "h"] as const).map((k) => (
                    <label key={k} className="field">
                      {k.toUpperCase()} %
                      <input
                        type="number" min={0} max={100} value={crop[k]}
                        onChange={(e) => setCrop((c) => ({ ...c, [k]: Math.min(100, Math.max(0, Number(e.target.value))) }))}
                        style={{ width: 70 }}
                      />
                    </label>
                  ))}
                </div>
              )}
              {recordError && <div className="notice notice-err" style={{ marginTop: 12 }}>{recordError}</div>}
            </div>

            <div className="preview-wrap">
              <canvas ref={canvasRef} width={1280} height={720} />
              {!screenStream && (
                <div className="preview-empty">
                  {lang === "ar"
                    ? "لسه مفيش معاينة — دوس «بدء المعاينة» واختر الشاشة أو النافذة اللي عايز تسجلها."
                    : "No preview yet — press “Start preview” and choose the screen or window to record."}
                </div>
              )}
              {recording && (
                <div className="rec-badge"><span className="rec-dot" />REC {formatTime(recordSecs)}</div>
              )}
            </div>

            <div className="row" style={{ marginTop: 16 }}>
              {!recording ? (
                <button className="btn btn-record" onClick={() => void startRecording()} disabled={!screenStream}>
                  ⏺ {lang === "ar" ? "ابدأ التسجيل" : "Start recording"}
                </button>
              ) : (
                <button className="btn btn-record" onClick={stopRecording}>⏹ {lang === "ar" ? "أوقف التسجيل واحفظ" : "Stop & save"}</button>
              )}
              {downloadUrl && (
                <a className="btn" href={downloadUrl} download="avatar-studio-recording.webm">
                  {lang === "ar" ? "تحميل آخر تسجيل" : "Download last recording"}
                </a>
              )}
              <span className="small">
                {lang === "ar"
                  ? "الصوت المسجل هو مصدر الصوت المختار من تبويب «الصوت» (مايك/نظام/موبايل). من غير صوت شغال، التسجيل فيديو بس."
                  : "Recorded audio is the source chosen in the Audio tab (mic/system/phone). With no audio running, the recording is video-only."}
              </span>
            </div>

            {savedInfo && <div className="notice notice-ok" style={{ marginTop: 12 }}>✓ {savedInfo}</div>}
            <video ref={screenVideoRef} className="hidden-media" muted playsInline />
          </section>
        )}

        {tab === "character" && (
          <section>
            <h1>{t.character}</h1>
            <p className="sub">
              {lang === "ar"
                ? "كل حالة (مشاعر) ليها ملفين: صامت بيتكرر وانت ساكت، وملف كلام بيتحرك وانت بتتكلم. GIF أو WebP أو فيديو — وكل حالة ليها اختصار لوحدها."
                : "Each state (emotion) has two files: a silent loop while you're quiet and a talking loop while you speak. GIF, WebP or video — each with its own hotkey."}
            </p>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "الحالات" : "States"}</h2>
              <div className="state-list">
                {states.map((s) => (
                  <button
                    key={s.id}
                    className={`state-chip${s.id === selectedStateId ? " active" : ""}`}
                    onClick={() => setSelectedStateId(s.id)}
                  >
                    {s.name}
                    {s.id === currentStateId ? " ●" : ""}
                  </button>
                ))}
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <input
                  type="text"
                  placeholder={lang === "ar" ? "اسم حالة جديدة (مثلاً: متحمس)" : "New state name"}
                  value={newStateName}
                  onChange={(e) => setNewStateName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") addState(); }}
                />
                <button className="btn btn-primary" onClick={addState}>{lang === "ar" ? "إضافة حالة" : "Add state"}</button>
                <button className="btn btn-danger-ghost" onClick={deleteSelectedState} disabled={states.length <= 1}>
                  {lang === "ar" ? "حذف الحالة المختارة" : "Delete selected state"}
                </button>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <label className="field">
                  {lang === "ar" ? "اسم الحالة" : "State name"}
                  <input
                    type="text"
                    value={selectedState.name}
                    onChange={(e) => setStates((prev) => prev.map((s) => (s.id === selectedState.id ? { ...s, name: e.target.value } : s)))}
                  />
                </label>
                <button className="btn" onClick={() => controllerRef.current.setBase(selectedState.id)}>
                  {lang === "ar" ? "اجعلها الحالة الأساسية" : "Make it the base state"}
                </button>
              </div>
              <p className="small">
                {lang === "ar" ? "● = الحالة المعروضة دلوقتي." : "● = currently shown state."}{" "}
                {currentState.name} — {effectiveTalking ? (lang === "ar" ? "بتتكلم" : "talking") : (lang === "ar" ? "ساكت" : "silent")}
              </p>
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? `ملفات حالة: ${selectedState.name}` : `Media for: ${selectedState.name}`}</h2>
              <div className="row" style={{ alignItems: "stretch" }}>
                {([["idleMedia", lang === "ar" ? "وأنت ساكت (صامت)" : "While silent (idle)"], ["talkingMedia", lang === "ar" ? "وأنت بتتكلم" : "While talking"]] as const).map(([slot, label]) => {
                  const media = selectedState[slot];
                  return (
                    <div
                      key={slot}
                      className={`media-slot${dragSlot === slot ? " drag" : ""}`}
                      onDragOver={(e) => { e.preventDefault(); setDragSlot(slot); }}
                      onDragLeave={() => setDragSlot(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragSlot(null);
                        setSelectedMedia(slot, e.dataTransfer.files[0]);
                      }}
                    >
                      <strong>{label}</strong>
                      {media ? (
                        media.kind === "video"
                          ? <video src={media.url} autoPlay loop muted playsInline />
                          : <img src={media.url} alt={media.name} />
                      ) : (
                        <span className="small">{lang === "ar" ? "اسحب GIF أو صورة أو فيديو هنا، أو اختر من الجهاز." : "Drag a GIF, image or video here, or pick from your device."}</span>
                      )}
                      <span className="small">{media ? media.name : "—"}</span>
                      <input
                        type="file"
                        accept="image/gif,image/png,image/webp,image/jpeg,video/webm,video/mp4"
                        onChange={(e) => setSelectedMedia(slot, e.target.files?.[0])}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "الموضع والحجم" : "Position & size"}</h2>
              <div className="row">
                <label className="field">X % <input type="range" min={0} max={100} value={avatarX} onChange={(e) => setAvatarX(Number(e.target.value))} /></label>
                <label className="field">Y % <input type="range" min={0} max={100} value={avatarY} onChange={(e) => setAvatarY(Number(e.target.value))} /></label>
                <label className="field">{lang === "ar" ? "الحجم" : "Scale"} % <input type="range" min={5} max={100} value={avatarScale} onChange={(e) => setAvatarScale(Number(e.target.value))} /></label>
                <label className="field"><input type="checkbox" checked={avatarFlip} onChange={(e) => setAvatarFlip(e.target.checked)} /> {lang === "ar" ? "عكس أفقي" : "Flip"}</label>
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <label className="field">
                  {lang === "ar" ? "حساسية الصوت (العتبة)" : "Voice threshold"}: {threshold.toFixed(2)}
                  <input type="range" min={0.01} max={0.5} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
                </label>
                <button
                  className="btn"
                  onPointerDown={() => setManualTalk(true)}
                  onPointerUp={() => setManualTalk(false)}
                  onPointerLeave={() => setManualTalk(false)}
                >
                  {lang === "ar" ? "جرّب الكلام (دوس وسيب)" : "Test talking (hold)"}
                </button>
              </div>
              <p className="small">{lang === "ar" ? "زمن الاستجابة ~30ms والرجوع للصمت ~250ms عشان الشخصية متفضلش تنط مع كل وقفة بين الكلمات." : "Attack ~30 ms and release ~250 ms so the avatar doesn't flicker between words."}</p>
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "اختصار الحالة المختارة" : "Hotkey for selected state"}</h2>
              <div className="row">
                <span className="mono">{selectedState.hotkey ?? "—"}</span>
                <button className="btn" onClick={() => setCapturingHotkeyFor(selectedState.id)}>
                  {capturingHotkeyFor === selectedState.id
                    ? (lang === "ar" ? "دوس أي زرار دلوقتي… (Esc للإلغاء)" : "Press a key now… (Esc to cancel)")
                    : (lang === "ar" ? "تعيين اختصار" : "Set hotkey")}
                </button>
                <select
                  value={selectedState.hotkeyMode ?? "press"}
                  onChange={(e) => setStates((prev) => prev.map((s) => (s.id === selectedState.id ? { ...s, hotkeyMode: e.target.value as HotkeyMode } : s)))}
                >
                  <option value="press">{lang === "ar" ? "ضغطة (ثابتة)" : "Press (sticky)"}</option>
                  <option value="hold">{lang === "ar" ? "دوس مستمر" : "Hold"}</option>
                  <option value="toggle">{lang === "ar" ? "تبديل" : "Toggle"}</option>
                </select>
              </div>
              {duplicateHotkeys.length > 0 && (
                <div className="notice notice-warn" style={{ marginTop: 12 }}>
                  ⚠ {duplicateHotkeys.map((d) => `"${d.hotkey}" ${lang === "ar" ? "مكرر في" : "used by"}: ${d.stateIds.join(", ")}`).join(" — ")}
                </div>
              )}
              <p className="small">
                {lang === "ar"
                  ? "ملحوظة: الاختصارات الحالية تعمل والبرنامج في المقدمة؛ الالتقاط العالمي وهي لعبة في المقدمة بييجي مع موديول الهوك الأصلي في مرحلة T5 الكاملة."
                  : "Note: hotkeys currently work while this app is focused; the global hook (works with a game in front) comes with the native hook module in the full T5."}
              </p>
              <div style={{ marginTop: 10 }}>
                {currentMedia ? (
                  currentMedia.kind === "video"
                    ? <video src={currentMedia.url} autoPlay loop muted playsInline style={{ maxWidth: 260, borderRadius: 12, background: "#000" }} />
                    : <img src={currentMedia.url} alt="" style={{ maxWidth: 260, borderRadius: 12, background: "#000" }} />
                ) : (
                  <span className="small">{lang === "ar" ? "الحالة الحالية مفيهاش ملفات بعد — استورد ملفاتها فوق." : "The current state has no media yet — import its files above."}</span>
                )}
              </div>
            </div>
          </section>
        )}

        {tab === "audio" && (
          <section>
            <h1>{t.audio}</h1>
            <p className="sub">
              {lang === "ar"
                ? "ده الصوت اللي هيتسجل وهيحرّك بق الشخصية. اختر مايك أو صوت النظام أو الموبايل من تبويب «الموبايل»."
                : "This is the audio that gets recorded and drives the avatar's mouth. Choose mic, system sound, or the phone from the Phone tab."}
            </p>

            <div className="card">
              <div className="row">
                <button className="btn btn-primary" onClick={() => void startMic()}>{lang === "ar" ? "تشغيل المايك" : "Start microphone"}</button>
                <button className="btn" onClick={() => void startSystemAudio()}>{lang === "ar" ? "صوت النظام (من منتقي الشاشة)" : "System sound (via screen picker)"}</button>
                <button className="btn" onClick={stopAudio} disabled={!audioOn}>{lang === "ar" ? "إيقاف الصوت" : "Stop audio"}</button>
                <button className="btn btn-ghost" onClick={() => void listMics()}>{lang === "ar" ? "تحديث أجهزة المايك" : "Refresh mic devices"}</button>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <label className="field">
                  {lang === "ar" ? "المايك" : "Microphone"}
                  <select value={selectedMicId} onChange={(e) => setSelectedMicId(e.target.value)}>
                    <option value="">{lang === "ar" ? "الافتراضي" : "Default"}</option>
                    {micDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>{d.label || `${lang === "ar" ? "مايك" : "Mic"} ${i + 1}`}</option>
                    ))}
                  </select>
                </label>
                <span className="small">{lang === "ar" ? "المصدر الحالي:" : "Current source:"} <strong>{audioOn ? audioKind : "—"}</strong></span>
              </div>
              {audioError && <div className="notice notice-err" style={{ marginTop: 12 }}>{audioError}</div>}
              <div className="row" style={{ marginTop: 14 }}>
                <span className="small">{lang === "ar" ? "المستوى" : "Level"}</span>
                <div className="meter"><div className="meter-fill" style={{ width: `${Math.round(audioLevel * 100)}%` }} /></div>
                <span className="mono">{audioLevel.toFixed(2)}</span>
              </div>
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "تحكم الصوت والمؤثرات" : "Volume & effects"}</h2>
              <div className="row">
                <label className="field">
                  {lang === "ar" ? "قوة الصوت" : "Gain"}: {Math.round(gain * 100)}%
                  <input
                    type="range" min={0} max={200} value={Math.round(gain * 100)}
                    onChange={(e) => { const v = clampGain(Number(e.target.value) / 100); setGain(v); engineRef.current?.setGain(muted ? 0 : v); }}
                  />
                </label>
                <label className="field"><input type="checkbox" checked={muted} onChange={(e) => { setMuted(e.target.checked); engineRef.current?.setGain(e.target.checked ? 0 : gain); }} /> {lang === "ar" ? "كتم" : "Mute"}</label>
                <label className="field"><input type="checkbox" checked={noiseOn} onChange={(e) => setNoiseOn(e.target.checked)} /> {lang === "ar" ? "إزالة ضوضاء (عند بدء المايك)" : "Noise removal (on mic start)"}</label>
                <label className="field"><input type="checkbox" checked={monitorOn} onChange={(e) => { setMonitorOn(e.target.checked); engineRef.current?.setMonitor(e.target.checked); }} /> {lang === "ar" ? "اسمع نفسي (سماعات بس!)" : "Hear myself (headphones!)"}</label>
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <label className="field">
                  {lang === "ar" ? "المؤثر" : "Effect"}
                  <select value={presetId} onChange={(e) => applyPreset(e.target.value as PresetId)}>
                    {Object.values(AUDIO_PRESETS).map((p) => (
                      <option key={p.id} value={p.id}>{lang === "ar" ? p.labelAr : p.labelEn}</option>
                    ))}
                  </select>
                </label>
              </div>
              {getPreset(presetId).requiresPitchWorklet && (
                <div className="notice notice-info" style={{ marginTop: 12 }}>
                  {lang === "ar"
                    ? "المؤثر ده بيغيّر درجة الصوت (pitch) فعليًا عبر محرك SoundTouch (AudioWorklet) — وتقدر ترفع أو توطي الدرجة أكتر من زرار «درجة الصوت» في صفحة الموبايل أو تبويب الموبايل هنا."
                    : "This preset really shifts pitch via the SoundTouch worklet — raise or lower it further with the Pitch controls on the phone page."}
                </div>
              )}
              <p className="small">
                {lang === "ar"
                  ? "سلسلة الصوت: Gain ← High-Pass ← Low-Pass/EQ ← Compressor ← المؤثر ← مخرج التسجيل. صوت برنامج واحد بالظبط (WASAPI process loopback) محتاج اختبار على ويندوز في مرحلة T3 — Electron لوحده بيدي صوت النظام كله بس."
                  : "Chain: Gain → High-Pass → Low-Pass/EQ → Compressor → Effect → recording output. Exact single-app audio (WASAPI process loopback) needs testing on Windows in stage T3 — Electron alone only gives full system sound."}
              </p>
            </div>
          </section>
        )}

        {tab === "phone" && (
          <section>
            <h1>{t.phone}</h1>
            <p className="sub">
              {lang === "ar"
                ? "الموبايل يبقى مايك: شغّل السيرفر من الزرار اللي تحت (من جوه البرنامج)، امسح الـ QR بالموبايل على نفس الواي فاي، اكتب كود الاقتران، والصوت هيوصل هنا ويتسجل — وتقدر تتحكم في علو الصوت والنبرة ودرجة الصوت والمؤثر والمشاعر من صفحة الموبايل نفسها."
                : "Your phone becomes the mic: start the server with the button below (built into the app), scan the QR on the same Wi-Fi, enter the pairing code, and the audio arrives here to be recorded — volume, tone, pitch, effect and emotions are controllable from the phone page itself."}
            </p>

            <div className="notice notice-warn" style={{ marginBottom: 16 }}>
              {lang === "ar"
                ? "متصفحات الموبايل بتطلب HTTPS عشان المايك يشتغل. السيرفر بيستخدم شهادة موقّعة ذاتيًا، فالموبايل هيطلّع تحذير أمان أول مرة — دوس «متقدم» ثم «المتابعة» (الشهادة للشبكة المحلية فقط)."
                : "Phone browsers require HTTPS for the microphone. The server uses a self-signed certificate, so the phone will warn the first time — choose Advanced → Proceed (the cert is for local-network use only)."}
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "ربط الموبايل برقم — اكتبه في الموقع" : "Connect phone with a number — type it in the website"}</h2>
              <p className="small">{lang === "ar" ? "افتح موقع الموبايل من التليفون (لينك ثابت على النت)، واكتب كود الجلسة اللي هيظهر هنا بعد ما تبدأ الجلسة. الصوت بيعدّي مباشرة بين التليفون والكمبيوتر (WebRTC) والإشارات عبر سيرفر PeerJS عام." : "Open the phone website on your phone (a fixed internet link), then enter the session code shown here after you start a session. Audio flows directly between phone and PC (WebRTC); signaling rides the public PeerJS broker."}</p>
              <div className="row">
                <button className="btn btn-primary" onClick={() => void startInternetSession()}>{lang === "ar" ? "بدء جلسة إنترنت" : "Start internet session"}</button>
                <span className="mono small">{PHONE_SITE_URL}</span>
              </div>
              {netCode && (
                <div style={{ marginTop: 14 }}>
                  <div className="row">
                    {netQr && <img className="qr" src={netQr} alt="QR" />}
                    <div className="grow">
                      <p className="small">{lang === "ar" ? "اكتب الرقم الكبير ده في موقع التليفون زي ما هو وهيتصل لوحده — أو امسح الـ QR:" : "Type this big number into the phone website exactly as shown and it connects by itself — or scan the QR:"}</p>
                      <p className="mono" style={{ fontSize: 42, fontWeight: 800, letterSpacing: 4 }}>{netCode}</p>
                      <p className="small">{lang === "ar" ? "كل جلسة ليها كود جديد، وهو اللي بيأمّن الربط — ما تشاركهوش مع حد." : "Every session gets a fresh code, and it secures the link — don't share it."}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "سيرفر الموبايل (داخل البرنامج)" : "Phone server (built into the app)"}</h2>
              {!window.api ? (
                <p className="small">{lang === "ar" ? "تشغيل السيرفر من داخل البرنامج متاح في نسخة الويندوز (.exe). في معاينة المتصفح دي شغّل السيرفر المستقل بأمر npm run phone ووصّل بيه من الكارت اللي تحت." : "Hosting the server in-app is available in the Windows build. In this browser preview, run the standalone server (npm run phone) and connect with the card below."}</p>
              ) : hostState?.running ? (
                <div>
                  <div className="row">
                    {hostState.qrDataUrl && <img className="qr" src={hostState.qrDataUrl} alt="QR" />}
                    <div className="grow">
                      <p className="small">{lang === "ar" ? "امسح الـ QR بالموبايل (نفس الواي فاي) أو افتح الرابط، واكتب كود الاقتران ده:" : "Scan with your phone (same Wi-Fi) or open the URL, then enter this pairing code:"}</p>
                      <p className="mono">{hostState.lanUrl}</p>
                      <p className="mono" style={{ fontSize: 26, fontWeight: 800 }}>{hostState.code}</p>
                      <p className="small">{lang === "ar" ? "الكود والعنوان اتكتبوا تلقائيًا في الخانات تحت — دوس «اتصال بالموبايل» وشغّل المايك من صفحة التليفون." : "URL and code were filled in below automatically — press “Connect phone” and start the mic on the phone page."}</p>
                    </div>
                  </div>
                  <div className="row" style={{ marginTop: 12 }}>
                    <button className="btn" disabled={hostBusy} onClick={() => void stopHostedServer()}>{lang === "ar" ? "إيقاف السيرفر" : "Stop server"}</button>
                  </div>
                </div>
              ) : (
                <div>
                  <p className="small">{lang === "ar" ? "شغّل الـ QR وكود الاقتران من هنا مباشرة — من غير Node ولا أوامر." : "Start the QR + pairing code right here — no Node or commands needed."}</p>
                  {hostState?.error && <div className="notice notice-err" style={{ marginBottom: 12 }}>{hostState.error}</div>}
                  <button className="btn btn-primary" disabled={hostBusy} onClick={() => void startHostedServer()}>{lang === "ar" ? "تشغيل سيرفر الموبايل" : "Start phone server"}</button>
                </div>
              )}
            </div>

            <div className="card">
              <div className="row">
                <label className="field stacked grow">
                  {lang === "ar" ? "عنوان سيرفر الموبايل" : "Phone server URL"}
                  <input type="text" className="mono" value={phoneUrl} onChange={(e) => setPhoneUrl(e.target.value)} style={{ width: "100%" }} />
                </label>
                <label className="field stacked">
                  {lang === "ar" ? "كود الاقتران" : "Pairing code"}
                  <input type="text" className="mono" value={phoneCode} onChange={(e) => setPhoneCode(e.target.value)} placeholder="123456" style={{ width: 120 }} />
                </label>
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <button className="btn btn-primary" onClick={connectPhone}>{lang === "ar" ? "اتصال بالموبايل" : "Connect phone"}</button>
                <button className="btn" onClick={disconnectPhone}>{lang === "ar" ? "قطع الاتصال" : "Disconnect"}</button>
                <button className="btn" onClick={() => void makeQr()}>{lang === "ar" ? "إنشاء QR Code" : "Make QR code"}</button>
                <span className="small">
                  {lang === "ar" ? "الحالة:" : "Status:"} <span className="mono">{phoneStatus}</span>
                  {phoneLatency !== null && <> · {lang === "ar" ? "تأخير الإشارة" : "signaling latency"} <span className="mono">{phoneLatency}ms</span></>}
                  {phoneStreamActive && <> · 🎙 {lang === "ar" ? "الصوت شغال وبيتسجل" : "audio streaming & recording"}</>}
                </span>
              </div>
              {qrDataUrl && (
                <div style={{ marginTop: 16 }}>
                  <img className="qr" src={qrDataUrl} alt="QR" />
                  <p className="small">{lang === "ar" ? "امسح الكود بالموبايل، اكتب كود الاقتران اللي ظهر في تيرمينال السيرفر، وخلي شاشة الموبايل شغالة وانت بتسجل." : "Scan with your phone, enter the pairing code shown in the server terminal, and keep the phone screen on while recording."}</p>
                </div>
              )}
              <p className="small" style={{ marginTop: 12 }}>
                {lang === "ar" ? "آخر تحكم وصل من الموبايل:" : "Last control from phone:"} <span className="mono">{lastPhoneControl}</span>
              </p>
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "تجربة تحكم للموبايل (نفس اللي هيظهر عنده)" : "Phone-control test (same controls the phone gets)"}</h2>
              <div className="row">
                {states.map((s) => (
                  <button key={s.id} className="btn" onClick={() => sendPhoneEmotion(s.id)}>{s.name}</button>
                ))}
              </div>
              <p className="small">
                {lang === "ar"
                  ? "الأزرار دي بتبعت أمر مشاعر للبرنامج فورًا وبتظهر كمان في صفحة الموبايل. التحكم الشامل (جين/كتم/مؤثر/ضوضاء) بييجي من سلايدرز صفحة الموبايل نفسها أثناء الاتصال."
                  : "These buttons apply the emotion instantly here and also show on the phone page. Full control (gain/mute/effect/noise) comes from the phone page's own sliders while connected."}
              </p>
            </div>
          </section>
        )}

        {tab === "settings" && (
          <section>
            <h1>{t.settings}</h1>
            <p className="sub">
              {lang === "ar"
                ? "اللغة، وفحص التحديثات من موقع التحديثات. لما ينزل إصدار جديد هنا، البرنامج هيقولك وتقدر تنزّله."
                : "Language and update checking from the updates site. When a new version is published there, the app will tell you and you can download it."}
            </p>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "اللغة" : "Language"}</h2>
              <div className="row">
                <button className={`btn${lang === "ar" ? " selected" : ""}`} onClick={() => setLang("ar")}>العربية (RTL)</button>
                <button className={`btn${lang === "en" ? " selected" : ""}`} onClick={() => setLang("en")}>English (LTR)</button>
              </div>
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>{lang === "ar" ? "التحديثات" : "Updates"}</h2>
              <p className="small">
                {lang === "ar" ? "الإصدار الحالي:" : "Current version:"} <span className="mono">{APP_VERSION}</span>
                {" · "}{lang === "ar" ? "مصدر التحديثات:" : "Update feed:"}{" "}
                <span className="mono">{UPDATE_MANIFEST_URL}</span>
              </p>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn btn-primary" onClick={() => void checkUpdates()} disabled={updateChecking}>
                  {updateChecking
                    ? (lang === "ar" ? "بيتحقق…" : "Checking…")
                    : (lang === "ar" ? "التحقق من التحديثات" : "Check for updates")}
                </button>
              </div>
              {updateResult && typeof updateResult === "object" && updateResult.status === "update-available" && (
                <div className="notice notice-ok" style={{ marginTop: 14 }}>
                  🎉 {lang === "ar" ? "في إصدار جديد" : "New version available"}: <span className="mono">{updateResult.latestVersion}</span>
                  {updateResult.notes && <div>{updateResult.notes}</div>}
                  {updateReady ? (
                    <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => void window.api?.installUpdate()}>
                      {lang === "ar" ? "إعادة تشغيل وتثبيت التحديث الآن" : "Restart and install the update now"}
                    </button>
                  ) : updateDownloading ? (
                    <div className="small" style={{ marginTop: 8 }}>⏳ {lang === "ar" ? "بيحمّل التحديث" : "Downloading update"}… {updateProgress ?? 0}%</div>
                  ) : window.api?.downloadUpdate ? (
                    <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => void downloadAndStageUpdate()}>
                      {lang === "ar" ? "تحميل التحديث وتثبيته في البرنامج" : "Download and install in the app"}
                    </button>
                  ) : updateResult.downloadUrl ? (
                    <a href={updateResult.downloadUrl} target="_blank" rel="noreferrer">{lang === "ar" ? "تحميل الإصدار الجديد" : "Download the new version"}</a>
                  ) : null}
                </div>
              )}
              {updateResult && typeof updateResult === "object" && updateResult.status === "up-to-date" && (
                <div className="notice notice-ok" style={{ marginTop: 14 }}>
                  ✓ {lang === "ar" ? "أنت على أحدث إصدار" : "You are up to date"} (<span className="mono">{updateResult.latestVersion}</span>)
                </div>
              )}
              {updateResult && typeof updateResult === "object" && updateResult.status === "invalid" && (
                <div className="notice notice-err" style={{ marginTop: 14 }}>{updateResult.error}</div>
              )}
              {typeof updateResult === "string" && (
                <div className="notice notice-warn" style={{ marginTop: 14 }}>{updateResult}</div>
              )}
              <p className="small" style={{ marginTop: 12 }}>
                {lang === "ar"
                  ? "آلية النشر: كل إصدار جديد بيتبني كـ Setup.exe وبيترفع مع ملف latest.yml على GitHub Releases. دوس «التحقق من التحديثات» والبرنامج هيحمّل التحديث لوحده ويجهّزه — وبعدين دوس «إعادة تشغيل وتثبيت» وهو هيتثبّت ويفتح على النسخة الجديدة. (في نسخة المتصفح التحقق بيتم عبر بيان الموقع ولينك التحميل.)"
                  : "How publishing works: each release is built as Setup.exe with latest.yml on GitHub Releases. Press “Check for updates” and the app downloads the update itself, then “Restart and install” applies it. (In the browser preview, checking uses the website manifest + download link.)"}
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
