// Web Audio engine: one active input (mic / system / phone) -> fixed chain
// (input gain -> high-pass -> lowpass/tone -> compressor -> pitch stage ->
// effect (ring-mod/delay) -> analyser -> recorder destination
// (+ optional own-voice monitor)).
// The pitch stage is a SoundTouch AudioWorklet node
// (@soundtouchjs/audio-worklet, MPL-2.0): the processor module is
// registered once per AudioContext, and the node is inserted into the
// graph only when the effective pitch ratio differs from 1, so neutral
// presets pay no extra latency. Effective ratio = preset ratio x the
// user multiplier from the phone page / Audio tab pitch buttons.

import {
  clampGain,
  clampPitch,
  clampTone,
  getPreset,
  type PresetId,
} from "../../shared/audioPresets";
import { SoundTouchNode } from "@soundtouchjs/audio-worklet";
import processorUrl from "@soundtouchjs/audio-worklet/processor?url";

export type AudioInputKind = "mic" | "system" | "phone";

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private inputNode: GainNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private analyser: AnalyserNode | null = null;
  private monitor = false;

  private lowpass: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ringGain: GainNode | null = null;
  private ringOsc: OscillatorNode | null = null;
  private ringOscGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private wetGain: GainNode | null = null;
  private presetId: PresetId = "normal";
  private userGain = 1;

  // Tone (timbre) multiplier on the low-pass stage: <1 warmer, >1 sharper.
  private toneMult = 1;
  // User pitch multiplier (phone page pitch buttons), on top of the preset.
  private pitchUser = 1;
  private pitchNode: SoundTouchNode | null = null;
  private pitchRouted = false;
  private pitchRegistered = false;
  private pitchAvailable = true;

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.recordDest);
    }
    return this.ctx;
  }

  /** preset pitchRatio x user multiplier, clamped to [0.5, 2]. */
  private effectivePitch(): number {
    return clampPitch(getPreset(this.presetId).pitchRatio * this.pitchUser);
  }

  private toneFrequency(): number {
    const base = getPreset(this.presetId).lowpassHz ?? 16000;
    return Math.min(16000, Math.max(300, base * this.toneMult));
  }

  /** Register the SoundTouch processor once and create the node lazily. */
  private async ensurePitchNode(): Promise<boolean> {
    if (!this.pitchAvailable) return false;
    const ctx = this.ensureCtx();
    if (!this.pitchRegistered) {
      try {
        await SoundTouchNode.register(ctx, processorUrl);
        this.pitchRegistered = true;
      } catch {
        // Worklet unavailable (very old browser / blocked module): the
        // chain keeps working without pitch instead of failing outright.
        this.pitchAvailable = false;
        return false;
      }
    }
    if (!this.pitchNode) {
      this.pitchNode = new SoundTouchNode({ context: ctx });
      this.pitchNode.playbackRate.value = 1; // live input: no tempo change
    }
    return true;
  }

  /**
   * Inserts/removes the pitch node between compressor and ring gain so
   * the delay/ring effects downstream process the already-shifted voice.
   */
  private applyPitchRouting(): void {
    if (!this.ctx || !this.compressor || !this.ringGain) return;
    const ratio = this.effectivePitch();
    const want =
      this.pitchAvailable && Math.abs(ratio - 1) > 0.001 && !!this.pitchNode;
    if (want && this.pitchNode) {
      this.pitchNode.pitch.value = ratio;
      if (!this.pitchRouted) {
        try { this.compressor.disconnect(this.ringGain); } catch { /* not connected */ }
        this.compressor.connect(this.pitchNode);
        this.pitchNode.connect(this.ringGain);
        this.pitchRouted = true;
      }
    } else if (this.pitchRouted) {
      try { this.pitchNode?.disconnect(); } catch { /* not connected */ }
      try { this.compressor.disconnect(this.ringGain); } catch { /* not connected */ }
      this.compressor.connect(this.ringGain);
      this.pitchRouted = false;
    }
  }

  async startInput(kind: AudioInputKind, stream: MediaStream): Promise<void> {
    const ctx = this.ensureCtx();
    await ctx.resume();
    this.teardownChain();
    const preset = getPreset(this.presetId);

    this.sourceNode = ctx.createMediaStreamSource(stream);
    this.inputNode = ctx.createGain();
    this.inputNode.gain.value = clampGain(this.userGain) * preset.gain;

    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 80;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = "lowpass";
    this.lowpass.frequency.value = this.toneFrequency();

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = preset.compressor ? -18 : 0;
    this.compressor.ratio.value = preset.compressor ? 4 : 1;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.18;

    // Ring modulation: an LFO rides on a gain stage (AM). Base 0.5 with an
    // LFO of 0.5 gives full ring-mod character; bypassed when ringModHz=0.
    this.ringGain = ctx.createGain();
    this.ringGain.gain.value = preset.ringModHz > 0 ? 0.5 : 1;
    if (preset.ringModHz > 0) {
      this.ringOsc = ctx.createOscillator();
      this.ringOsc.type = "sine";
      this.ringOsc.frequency.value = preset.ringModHz;
      this.ringOscGain = ctx.createGain();
      this.ringOscGain.gain.value = 0.5;
      this.ringOsc.connect(this.ringOscGain).connect(this.ringGain.gain);
      this.ringOsc.start();
    }

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1;

    this.sourceNode.connect(this.inputNode);
    this.inputNode.connect(highpass);
    highpass.connect(this.lowpass);
    this.lowpass.connect(this.compressor);
    this.compressor.connect(this.ringGain);
    this.ringGain.connect(this.dryGain);
    this.dryGain.connect(this.analyser!);

    if (preset.delayMs > 0) {
      this.delayNode = ctx.createDelay(1);
      this.delayNode.delayTime.value = preset.delayMs / 1000;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.32;
      this.wetGain = ctx.createGain();
      this.wetGain.gain.value = 0.35;
      this.ringGain.connect(this.delayNode);
      this.delayNode.connect(feedback).connect(this.delayNode);
      this.delayNode.connect(this.wetGain).connect(this.analyser!);
    }

    // Pitch stage: only touches the graph when the ratio moves off 1.
    if (Math.abs(this.effectivePitch() - 1) > 0.001) {
      await this.ensurePitchNode();
      this.applyPitchRouting();
    }

    void kind; // kind is kept by the UI for labelling; the graph is identical.
    this.applyMonitor();
  }

  private applyMonitor(): void {
    if (!this.ctx || !this.analyser) return;
    // Monitor tap is rebuilt by connect/disconnect on the analyser output;
    // simplest correct approach: analyser -> destination when enabled.
    try {
      if (this.monitor) this.analyser.connect(this.ctx.destination);
      else this.analyser.disconnect(this.ctx.destination);
    } catch {
      // disconnect of a non-connected node throws in some browsers; ignore.
    }
  }

  setMonitor(on: boolean): void {
    this.monitor = on;
    this.applyMonitor();
  }

  setGain(gain: number): void {
    this.userGain = clampGain(gain);
    const preset = getPreset(this.presetId);
    if (this.inputNode && this.ctx) {
      this.inputNode.gain.setTargetAtTime(this.userGain * preset.gain, this.ctx.currentTime, 0.03);
    }
  }

  /** Tone (نبرة) multiplier: <1 warmer/darker, >1 brighter/sharper. */
  setTone(mult: number): void {
    this.toneMult = clampTone(mult);
    if (this.lowpass && this.ctx) {
      this.lowpass.frequency.setTargetAtTime(this.toneFrequency(), this.ctx.currentTime, 0.03);
    }
  }

  getTone(): number {
    return this.toneMult;
  }

  /**
   * User pitch multiplier (درجة الصوت) from the phone page buttons.
   * Stored even before an input runs; applied on top of the preset's
   * own pitch ratio once a chain exists.
   */
  async setPitchMultiplier(mult: number): Promise<void> {
    this.pitchUser = clampPitch(mult);
    if (!this.ctx) return;
    if (Math.abs(this.effectivePitch() - 1) > 0.001) {
      await this.ensurePitchNode();
    }
    this.applyPitchRouting();
  }

  getPitchMultiplier(): number {
    return this.pitchUser;
  }

  getEffectivePitch(): number {
    return this.effectivePitch();
  }

  async applyPreset(id: PresetId, stream: MediaStream | null): Promise<void> {
    this.presetId = id;
    this.pitchUser = 1; // manual pitch steps reset with the preset
    if (stream) await this.startInput("mic", stream); // rebuild chain with new preset
  }

  getPresetId(): PresetId {
    return this.presetId;
  }

  getLevel(): number {
    if (!this.analyser) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    return Math.min(1, Math.sqrt(sum / data.length) * 3);
  }

  getOutputStream(): MediaStream | null {
    return this.recordDest?.stream ?? null;
  }

  private teardownChain(): void {
    try { this.ringOsc?.stop(); } catch { /* already stopped */ }
    for (const n of [this.sourceNode, this.inputNode, this.lowpass, this.compressor, this.ringGain, this.ringOscGain, this.dryGain, this.delayNode, this.wetGain, this.pitchNode]) {
      try { n?.disconnect(); } catch { /* not connected */ }
    }
    this.sourceNode = null;
    this.inputNode = null;
    this.ringOsc = null;
    this.pitchRouted = false;
  }

  stop(): void {
    this.teardownChain();
    if (this.ctx && this.analyser && this.monitor) {
      try { this.analyser.disconnect(this.ctx.destination); } catch { /* noop */ }
      this.monitor = false;
    }
  }
}
