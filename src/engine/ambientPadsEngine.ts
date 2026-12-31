import { AmbientPadState, PadStyle, SixBandEqConfig } from '../types/audio';
import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { audioEngine } from './audioEngine';
import { createDefaultEq } from './eqPresets';

const KEY_TO_MIDI: Record<string, number> = {
  C: 48,
  'C#': 49,
  Db: 49,
  D: 50,
  'D#': 51,
  Eb: 51,
  E: 52,
  F: 53,
  'F#': 54,
  Gb: 54,
  G: 55,
  'G#': 56,
  Ab: 56,
  A: 57,
  'A#': 58,
  Bb: 58,
  B: 59,
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface PadVoice {
  key: string;
  gain: GainNode;
  filter: BiquadFilterNode;
  lowShelf: BiquadFilterNode;
  shimmerGain: GainNode;
  lfo: OscillatorNode;
  lfoDepth: GainNode;
  oscs: {
    osc: OscillatorNode;
    panner: StereoPannerNode;
    basePanSign: number;
    baseDetuneCents: number;
  }[];
  cleanupTimer: number | null;
}

/**
 * Multi-layer Worship Ambient Pads engine sharing the main AudioContext and
 * routing straight into audioEngine's masterGainNode so it obeys the Master fader,
 * EQ, safety limiter, live stereo VU meters, and selected audio interface.
 */
class AmbientPadsEngine {
  private ctx: AudioContext | null = null;
  private busOutput: GainNode | null = null;
  private panner: StereoPannerNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private eqPhaseGain: GainNode | null = null;
  private eqAnalyser: AnalyserNode | null = null;
  private eqConfig: SixBandEqConfig = createDefaultEq();
  private activeVoice: PadVoice | null = null;
  private receiverMuted = false;

  private currentState: AmbientPadState = {
    enabled: false,
    key: 'C',
    volume: 0.58,
    brightness: 0.45,
    crossfadeSec: 3.5,
    style: 'warm',
    shimmer: 0.35,
    warmth: 0.55,
    detune: 7,
    pan: 0,
    stereoWidth: 0.78,
    reverbMix: 0.52,
    resonance: 1.2,
    lfoRate: 0.08,
  };

  /** Procedural 5-second silky stereo cathedral/hall impulse response for Worship shimmer pads */
  private createHallImpulse(ctx: AudioContext, durationSec = 5.0, decay = 2.8): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const attack = Math.min(1, i / (ctx.sampleRate * 0.065));
        const env = Math.pow(1 - t, decay) * attack;
        // One-pole lowpass damped noise tail for silky non-metallic Worship hall reverb
        const white = (Math.random() * 2 - 1) * env;
        prev = prev * 0.72 + white * 0.28;
        data[i] = prev * 1.45;
      }
    }
    return impulse;
  }

  private ensureGraph(): AudioContext {
    const sharedCtx = audioEngine.getAudioContext();
    const sharedMaster = audioEngine.getMasterGainNode();

    if (this.ctx !== sharedCtx || !this.busOutput) {
      this.ctx = sharedCtx;
      this.dryGain = sharedCtx.createGain();
      this.wetGain = sharedCtx.createGain();
      this.convolver = sharedCtx.createConvolver();
      this.convolver.buffer = this.createHallImpulse(sharedCtx, 5.0, 2.8);

      this.panner = sharedCtx.createStereoPanner();
      this.busOutput = sharedCtx.createGain();
      this.busOutput.gain.value = this.receiverMuted || this.currentState.muted ? 0 : this.currentState.volume;

      this.eqPhaseGain = sharedCtx.createGain();
      this.eqPhaseGain.gain.value = 1;
      this.eqFilters = this.eqConfig.bands.map((band) => {
        const f = sharedCtx.createBiquadFilter();
        f.type = band.type;
        f.frequency.value = band.freq;
        f.Q.value = band.q;
        f.gain.value = band.gain;
        return f;
      });

      this.eqAnalyser = sharedCtx.createAnalyser();
      this.eqAnalyser.fftSize = 256;
      this.eqAnalyser.smoothingTimeConstant = 0.65;

      this.dryGain.connect(this.panner);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.panner);
      this.panner.connect(this.eqPhaseGain);

      let chainNode: AudioNode = this.eqPhaseGain;
      for (const f of this.eqFilters) {
        chainNode.connect(f);
        chainNode = f;
      }
      chainNode.connect(this.eqAnalyser);
      this.eqAnalyser.connect(this.busOutput);
      // Connect directly into audioEngine's masterGainNode!
      this.busOutput.connect(sharedMaster);
      this.applyEqNodes();
    }

    return this.ctx;
  }

  /** Explicitly unlock/resume the shared AudioContext from a user click gesture */
  public async resumeAudio(): Promise<void> {
    const ctx = await audioEngine.resumeAudioContext();
    this.ensureGraph();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  private applyEqNodes() {
    if (!this.ctx || this.eqFilters.length === 0) return;
    const now = this.ctx.currentTime;
    const bypassed = this.eqConfig.bypass;
    if (this.eqPhaseGain) {
      this.eqPhaseGain.gain.setTargetAtTime(this.eqConfig.phaseInvert && !bypassed ? -1 : 1, now, 0.015);
    }
    this.eqConfig.bands.forEach((band, idx) => {
      const f = this.eqFilters[idx];
      if (!f) return;
      if (bypassed || !band.enabled) {
        if (band.type === 'highpass') {
          f.frequency.setTargetAtTime(10, now, 0.02);
          f.Q.setTargetAtTime(0.5, now, 0.02);
        } else if (band.type === 'lowpass') {
          f.frequency.setTargetAtTime(22000, now, 0.02);
          f.Q.setTargetAtTime(0.5, now, 0.02);
        } else {
          f.gain.setTargetAtTime(0, now, 0.02);
        }
      } else {
        f.frequency.setTargetAtTime(Math.max(20, Math.min(22000, band.freq)), now, 0.02);
        f.Q.setTargetAtTime(Math.max(0.3, Math.min(15, band.q)), now, 0.02);
        if (band.type === 'peaking') {
          const deEssCut = this.eqConfig.deEsser && band.freq >= 5000 && band.freq <= 9500 ? -2.5 : 0;
          f.gain.setTargetAtTime(Math.max(-20, Math.min(20, band.gain + deEssCut)), now, 0.02);
        }
      }
    });
  }

  public setEq(eq: SixBandEqConfig) {
    this.eqConfig = eq;
    this.applyEqNodes();
  }

  public getEq(): SixBandEqConfig {
    return this.eqConfig;
  }

  public getRtaData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.eqAnalyser) return false;
    this.eqAnalyser.getByteFrequencyData(target);
    return true;
  }

  public setReceiverMute(muted: boolean) {
    this.receiverMuted = muted;
    if (this.ctx && this.busOutput) {
      const target = muted || this.currentState.muted ? 0 : this.currentState.volume;
      this.busOutput.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  /** Warm Tone / Brightness mapping strictly between 350 Hz and 2400 Hz */
  private getCutoff(brightness: number, style: PadStyle): number {
    const b = Math.max(0, Math.min(1, brightness));
    const offset = style === 'shimmer' ? 220 : style === 'organic' ? -60 : 0;
    return Math.max(350, Math.min(2400, 350 + Math.pow(b, 1.35) * 2050 + offset));
  }

  private buildWorshipVoice(state: AmbientPadState): PadVoice {
    const ctx = this.ensureGraph();
    const now = ctx.currentTime;
    const style = state.style;
    const detuneSpread = Math.max(1, state.detune ?? 7);
    const shimmerVal = Math.max(0, Math.min(1, state.shimmer ?? 0.35));
    const warmthVal = Math.max(0, Math.min(1, state.warmth ?? 0.55));
    const qVal = Math.max(0.4, Math.min(4.0, state.resonance ?? 1.2));
    const lfoFreq = Math.max(0.02, Math.min(0.6, state.lfoRate ?? 0.08));
    const stereoWidth = Math.max(0, Math.min(1, state.stereoWidth ?? 0.78));

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);

    // Analog warm body shelf
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 185;
    lowShelf.gain.value = (warmthVal - 0.3) * 10;

    // Warm dark lowpass filter (350 Hz – 2400 Hz, Q = 1.2 default)
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.getCutoff(state.brightness, style), now);
    filter.Q.setValueAtTime(qVal, now);

    // Subtle shimmer bus for crystalline octave / ninth sparkle
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = shimmerVal * 0.19;
    const shimmerHp = ctx.createBiquadFilter();
    shimmerHp.type = 'highpass';
    shimmerHp.frequency.value = 820;

    lowShelf.connect(filter);
    filter.connect(voiceGain);
    shimmerGain.connect(shimmerHp);
    shimmerHp.connect(voiceGain);

    voiceGain.connect(this.dryGain!);
    voiceGain.connect(this.convolver!);

    const rootMidi = KEY_TO_MIDI[state.key] ?? 48;
    const oscs: PadVoice['oscs'] = [];

    const addOsc = (
      midi: number,
      type: OscillatorType,
      gainVal: number,
      panSign: number,
      detuneCents: number,
      dest: AudioNode
    ) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(midiToFreq(midi), now);
      osc.detune.setValueAtTime(detuneCents, now);

      const g = ctx.createGain();
      g.gain.value = gainVal;
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(panSign * stereoWidth, now);

      osc.connect(g);
      g.connect(p);
      p.connect(dest);
      osc.start(now);
      oscs.push({ osc, panner: p, basePanSign: panSign, baseDetuneCents: detuneCents });
    };

    // 1. Sub-fundamental (-1 octave, pure sine, centered)
    addOsc(rootMidi - 12, 'sine', 0.34, 0, 0, lowShelf);

    // 2. Warm tonic (0 octave: triangle + soft sawtooth pair detuned ±7 cents stereo)
    addOsc(rootMidi, 'triangle', 0.22, -0.75, -detuneSpread, lowShelf);
    addOsc(rootMidi, 'sawtooth', style === 'shimmer' ? 0.11 : 0.085, 0.75, detuneSpread, lowShelf);

    // 3. Pure fifth (+7 semitones, warm wide stereo bed)
    addOsc(rootMidi + 7, 'triangle', 0.15, -0.55, -detuneSpread * 0.6, lowShelf);
    addOsc(rootMidi + 7, 'sine', 0.11, 0.55, detuneSpread * 0.6, lowShelf);

    // 4. Celestial octave (+12) and ninth (+14) at gentle level for Worship bloom
    addOsc(rootMidi + 12, 'sine', 0.12, -0.82, -detuneSpread * 0.9, shimmerGain);
    addOsc(rootMidi + 14, 'triangle', 0.065, 0.82, detuneSpread * 1.1, shimmerGain);

    // Subtle organic breathing LFO on filter cutoff
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = lfoFreq;
    lfoDepth.gain.value = style === 'shimmer' ? 160 : 90;
    lfo.connect(lfoDepth);
    lfoDepth.connect(filter.frequency);
    lfo.start(now);

    return {
      key: state.key,
      gain: voiceGain,
      filter,
      lowShelf,
      shimmerGain,
      lfo,
      lfoDepth,
      oscs,
      cleanupTimer: null,
    };
  }

  private fadeOutVoice(voice: PadVoice, durationSec: number) {
    if (!this.ctx) return;
    if (voice.cleanupTimer !== null) {
      window.clearTimeout(voice.cleanupTimer);
      voice.cleanupTimer = null;
    }
    const now = this.ctx.currentTime;
    const fade = Math.max(0.35, durationSec);
    try {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now);
      voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + fade);
    } catch {
      // ignore
    }
    voice.cleanupTimer = window.setTimeout(() => {
      voice.oscs.forEach((item) => {
        try {
          item.osc.stop();
          item.osc.disconnect();
          item.panner.disconnect();
        } catch {
          // already stopped
        }
      });
      try {
        voice.lfo.stop();
        voice.lfo.disconnect();
        voice.lfoDepth.disconnect();
        voice.gain.disconnect();
      } catch {
        // ignore
      }
    }, fade * 1000 + 220);
  }

  public applyState(next: AmbientPadState) {
    const prev = this.currentState;
    this.currentState = next;
    if (next.eq) {
      this.eqConfig = next.eq;
      this.applyEqNodes();
    }

    const xfade = Math.max(0.5, Number.isFinite(next.crossfadeSec) ? next.crossfadeSec : 3.5);

    if (!next.enabled) {
      if (nativeAudioBridge.isTauriNative()) {
        void nativeAudioBridge.setStemMix('ambient-pad', 0, next.pan ?? 0, true, false);
      }
      if (this.activeVoice) {
        this.fadeOutVoice(this.activeVoice, Math.min(2.8, xfade));
        this.activeVoice = null;
      }
      return;
    }

    const effectiveVol = this.receiverMuted || next.muted ? 0 : Math.max(0, Math.min(2.0, next.volume));
    if (nativeAudioBridge.isTauriNative()) {
      void nativeAudioBridge.setStemMix(
        'ambient-pad',
        effectiveVol,
        next.pan ?? 0,
        Boolean(this.receiverMuted || next.muted),
        false
      );
    }

    const ctx = this.ensureGraph();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;

    if (this.busOutput) {
      this.busOutput.gain.setTargetAtTime(effectiveVol, now, 0.045);
    }
    if (this.panner) {
      this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, next.pan ?? 0)), now, 0.06);
    }
    const revMix = Math.max(0, Math.min(1, next.reverbMix ?? 0.52));
    if (this.dryGain && this.wetGain) {
      this.dryGain.gain.setTargetAtTime(1 - revMix * 0.42, now, 0.08);
      this.wetGain.gain.setTargetAtTime(revMix * 0.95, now, 0.08);
    }

    const needsNewVoice = !this.activeVoice || prev.key !== next.key || prev.style !== next.style;

    if (needsNewVoice) {
      if (this.activeVoice) {
        this.fadeOutVoice(this.activeVoice, xfade);
      }
      const voice = this.buildWorshipVoice(next);
      voice.gain.gain.setValueAtTime(0.0001, now);
      voice.gain.gain.exponentialRampToValueAtTime(0.95, now + Math.max(0.6, xfade));
      this.activeVoice = voice;
    } else if (this.activeVoice) {
      const v = this.activeVoice;
      v.filter.frequency.setTargetAtTime(this.getCutoff(next.brightness, next.style), now, 0.08);
      v.filter.Q.setTargetAtTime(Math.max(0.4, Math.min(4.0, next.resonance ?? 1.2)), now, 0.08);
      v.lowShelf.gain.setTargetAtTime(((next.warmth ?? 0.55) - 0.3) * 10, now, 0.08);
      v.shimmerGain.gain.setTargetAtTime(Math.max(0, Math.min(1, next.shimmer ?? 0.35)) * 0.19, now, 0.08);
      v.lfo.frequency.setTargetAtTime(Math.max(0.02, Math.min(0.6, next.lfoRate ?? 0.08)), now, 0.1);
      const stereoWidth = Math.max(0, Math.min(1, next.stereoWidth ?? 0.78));
      v.oscs.forEach((item) => {
        item.panner.pan.setTargetAtTime(item.basePanSign * stereoWidth, now, 0.08);
      });
    }
  }
}

export const ambientPadsEngine = new AmbientPadsEngine();
