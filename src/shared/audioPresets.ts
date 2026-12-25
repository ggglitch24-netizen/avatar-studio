// Voice-effect preset definitions (pure data + clamping).
// The Web Audio layer (T7) applies these: gain/EQ/compressor/delay/ring-mod
// are plain Web Audio nodes; pitchRatio != 1 additionally needs a pitch
// worklet (SoundTouch) — marked via requiresPitchWorklet so the UI never
// silently pretends a pitch preset is fully applied without it.

export type PresetId = "normal" | "studio" | "robot" | "echo" | "deep" | "child" | "oldman";

export interface AudioPreset {
  id: PresetId;
  labelAr: string;
  labelEn: string;
  gain: number;
  pitchRatio: number;
  formantRatio: number;
  delayMs: number;
  ringModHz: number;
  lowpassHz: number | null;
  compressor: boolean;
  requiresPitchWorklet: boolean;
}

export const AUDIO_PRESETS: Record<PresetId, AudioPreset> = {
  normal: {
    id: "normal", labelAr: "طبيعي", labelEn: "Normal",
    gain: 1, pitchRatio: 1, formantRatio: 1, delayMs: 0, ringModHz: 0,
    lowpassHz: null, compressor: false, requiresPitchWorklet: false,
  },
  studio: {
    id: "studio", labelAr: "استوديو", labelEn: "Studio",
    gain: 1.1, pitchRatio: 1, formantRatio: 1, delayMs: 0, ringModHz: 0,
    lowpassHz: null, compressor: true, requiresPitchWorklet: false,
  },
  robot: {
    id: "robot", labelAr: "روبوت", labelEn: "Robot",
    gain: 1, pitchRatio: 1, formantRatio: 1, delayMs: 90, ringModHz: 28,
    lowpassHz: 3800, compressor: true, requiresPitchWorklet: false,
  },
  echo: {
    id: "echo", labelAr: "صدى", labelEn: "Echo",
    gain: 1, pitchRatio: 1, formantRatio: 1, delayMs: 260, ringModHz: 0,
    lowpassHz: null, compressor: false, requiresPitchWorklet: false,
  },
  deep: {
    id: "deep", labelAr: "صوت عميق", labelEn: "Deep voice",
    gain: 1.05, pitchRatio: 0.88, formantRatio: 0.9, delayMs: 0, ringModHz: 0,
    lowpassHz: 2400, compressor: true, requiresPitchWorklet: true,
  },
  child: {
    id: "child", labelAr: "طفل صغير", labelEn: "Little child",
    gain: 1, pitchRatio: 1.45, formantRatio: 1.3, delayMs: 0, ringModHz: 0,
    lowpassHz: null, compressor: false, requiresPitchWorklet: true,
  },
  oldman: {
    id: "oldman", labelAr: "رجل عجوز", labelEn: "Old man",
    gain: 0.95, pitchRatio: 0.82, formantRatio: 0.95, delayMs: 0, ringModHz: 5,
    lowpassHz: 2600, compressor: true, requiresPitchWorklet: true,
  },
};

export function getPreset(id: string | undefined | null): AudioPreset {
  if (id && id in AUDIO_PRESETS) return AUDIO_PRESETS[id as PresetId];
  return AUDIO_PRESETS.normal;
}

/** Gain multiplier clamped to [0, 2]; NaN/non-finite becomes 1. */
export function clampGain(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(2, Math.max(0, v));
}

/**
 * Tone (timbre) multiplier for the low-pass stage, clamped to
 * [0.4, 2.5]; below 1 sounds warmer/darker, above 1 brighter/sharper.
 * Non-finite input becomes 1 (neutral).
 */
export function clampTone(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(2.5, Math.max(0.4, v));
}

/**
 * Pitch ratio multiplier clamped to [0.5, 2] (one octave down/up);
 * non-finite input becomes 1 (neutral). Applied on top of the active
 * preset's own pitchRatio by the pitch worklet stage.
 */
export function clampPitch(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(2, Math.max(0.5, v));
}
