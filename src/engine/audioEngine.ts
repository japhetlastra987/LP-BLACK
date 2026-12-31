import {
  AutomationEvent,
  BusGroupId,
  ClickSoundStyle,
  ClickSubdivision,
  CustomBandCue,
  FreeStylerConfig,
  GuideLanguage,
  JumpQuantize,
  LoopMode,
  MedleySegment,
  MeterReading,
  MidiDmxCue,
  MixerBusState,
  SixBandEqConfig,
  SlideCue,
  Song,
  SongSection,
  StemRole,
  StemTrack,
} from '../types/audio';
import { createDefaultEq } from './eqPresets';
import { sendFreeStylerTapBeat } from './freestylerBridge';
import { nativeAudioBridge, NativeEngineTelemetry } from '../bridge/nativeAudioBridge';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NOTE_SEMITONE_MAP: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

function keyDeltaSemitones(fromKey?: string, toKey?: string): number {
  if (!fromKey || !toKey) return 0;
  const f = NOTE_SEMITONE_MAP[fromKey.replace(/m$/, '')];
  const t = NOTE_SEMITONE_MAP[toKey.replace(/m$/, '')];
  if (f === undefined || t === undefined) return 0;
  let d = t - f;
  if (d > 6) d -= 12;
  if (d < -6) d += 12;
  return d;
}

interface StemNodes {
  gain: GainNode;
  panner: StereoPannerNode;
  eqPhase: GainNode;
  eqFilters: BiquadFilterNode[];
  splitter: ChannelSplitterNode;
  gainL: GainNode;
  gainR: GainNode;
  merger: ChannelMergerNode;
  analyser: AnalyserNode;
  meterBuf: Float32Array;
  peakHold: number;
  clipped: boolean;
  lastPeakTime: number;
}

export interface EngineTickSnapshot {
  isPlaying: boolean;
  currentBar: number;
  displayBar: number;
  displayBeat: number;
  beatProgress: number;
  elapsedSeconds: number;
  totalSeconds: number;
  activeSectionId: string | null;
  pendingJumpSectionId: string | null;
  pendingJumpBarsLeft: number;
  loopSectionId: string | null;
  loopMode: LoopMode;
  meters: Record<string, MeterReading>;
  busMeters: Record<BusGroupId, MeterReading>;
  masterMeter: MeterReading;
  masterPeakL: number;
  masterPeakR: number;
  lastTriggeredCue: MidiDmxCue | null;
  fadeOutRemainingSec: number;
  effectiveBpm: number;
}

const DB_FLOOR = -60;
const EMPTY_METER: MeterReading = {
  rms: 0,
  peak: 0,
  peakHold: 0,
  rmsDb: DB_FLOOR,
  peakDb: DB_FLOOR,
  peakHoldDb: DB_FLOOR,
  clipped: false,
};

export class MultitrackAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterEqPhase: GainNode | null = null;
  private masterEqFilters: BiquadFilterNode[] = [];
  private masterEqConfig: SixBandEqConfig = createDefaultEq();
  private stemEqConfigs: Map<string, SixBandEqConfig> = new Map();
  private masterAnalyser: AnalyserNode | null = null;
  private masterAnalyserL: AnalyserNode | null = null;
  private masterAnalyserR: AnalyserNode | null = null;
  private masterMeterBuf: Float32Array = new Float32Array(256);
  private masterBufL: Float32Array = new Float32Array(256);
  private masterBufR: Float32Array = new Float32Array(256);
  private masterPeakHold = 0;
  private masterLastPeakTime = 0;
  private masterClipped = false;
  private masterVolume = 1.0;
  private meterPeakHoldMs = 1500;
  private nativeTelemetry: NativeEngineTelemetry | null = null;
  private telemetryUnsub: (() => void) | null = null;
  private telemetryListeners: Set<(snap: EngineTickSnapshot) => void> = new Set();

  public isNativeDesktop(): boolean {
    return nativeAudioBridge.isTauriNative();
  }

  public applyNativeTelemetry(telemetry: NativeEngineTelemetry): void {
    this.nativeTelemetry = telemetry;
    this.isPlaying = telemetry.isPlaying;
    if (this.song) {
      const spb = this.getSixteenthsPerBar();
      const beatZero = Math.max(0, (telemetry.displayBeat || 1) - 1) + (telemetry.beatProgress || 0);
      this.currentSixteenth = Math.max(
        0,
        Math.floor(((telemetry.displayBar || 1) - 1) * spb + beatZero * 4)
      );
    }
    const snap = this.getSnapshot();
    this.telemetryListeners.forEach((cb) => cb(snap));
  }

  public subscribeTelemetry(listener: (snap: EngineTickSnapshot) => void): () => void {
    this.telemetryListeners.add(listener);
    if (this.isNativeDesktop() && !this.telemetryUnsub) {
      void nativeAudioBridge
        .listenEvent<NativeEngineTelemetry>('pulso://telemetry', (payload) => {
          this.applyNativeTelemetry(payload);
        })
        .then((unsub) => {
          this.telemetryUnsub = unsub;
        });
    }
    return () => {
      this.telemetryListeners.delete(listener);
      if (this.telemetryListeners.size === 0 && this.telemetryUnsub) {
        this.telemetryUnsub();
        this.telemetryUnsub = null;
      }
    };
  }

  public setMeterPeakHoldMs(ms: number) {
    this.meterPeakHoldMs = Math.max(0, ms);
    if (this.isNativeDesktop() && this.song) {
      void nativeAudioBridge.setClockConfig(
        this.song.bpm,
        this.song.timeSignatureNumerator || 4,
        this.song.timeSignatureDenominator || 4,
        this.meterPeakHoldMs
      );
    }
  }

  private stemNodes: Map<string, StemNodes> = new Map();
  private customBuffers: Map<string, AudioBuffer> = new Map();
  private medleyBuffersBySong: Map<string, Partial<Record<StemRole, AudioBuffer>>> = new Map();
  private activeCustomSources: Map<string, AudioBufferSourceNode> = new Map();
  private activeCustomGains: Map<string, GainNode> = new Map();
  private activeMedleySegmentId: string | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private song: Song | null = null;
  private mixerBuses: MixerBusState[] = [];
  private guideLanguage: GuideLanguage = 'es';
  private clickSubdivision: ClickSubdivision = '1/4';
  private clickAccentEnabled = true;
  private clickSoundStyle: ClickSoundStyle = 'rim';
  private countInEnabled = false;
  private receiverMuted = false;
  private clickSub18Volume = 0.0; // independent 1/8 note click gain
  private clickSub16Volume = 0.0; // independent 1/16 note click gain
  private vampMode = false;
  private mdTalkbackActive = false;
  private mdTalkbackDeviceId = '';
  private mdTalkbackDuckDb = -8;
  private autoGainEnabled = true;
  private mdStream: MediaStream | null = null;
  private mdSource: MediaStreamAudioSourceNode | null = null;
  private mdGain: GainNode | null = null;

  private isPlaying = false;
  private schedulerTimer: number | null = null;
  private quantizeMode: JumpQuantize = '1bar';
  private loopSectionId: string | null = null;
  private loopMode: LoopMode = 'off';
  private loopRemainingRepeats = 0;

  private pendingJumpSectionId: string | null = null;
  private pendingJumpTargetBar: number | null = null;
  private pendingJumpAtBarBoundary = 0; // target bar where jump executes

  private lastTriggeredCue: MidiDmxCue | null = null;
  private lastEnteredSectionId: string | null = null;
  private freeStylerConfig: FreeStylerConfig | null = null;
  private firedCueKeys: Set<string> = new Set();
  private firedAutoKeys: Set<string> = new Set();
  private firedCustomCueKeys: Set<string> = new Set();
  private firedSlideCueKeys: Set<string> = new Set();
  private fadeOutEndTimeMs: number | null = null;
  private fadeOutTimer: number | null = null;

  private currentSixteenth = 0;
  private nextNoteTime = 0;
  private lookaheadMs = 20;
  private scheduleAheadSec = 0.14;
  private playbackAnchorCtxTime = 0;
  private playbackAnchorOffsetSec = 0;
  private loadedTrackDurationSec = 0;

  private onCueTriggered?: (cue: MidiDmxCue) => void;
  private onAutomationTriggered?: (ev: AutomationEvent) => void;
  private onCustomCueTriggered?: (cue: CustomBandCue) => void;
  private onSlideCueTriggered?: (cue: SlideCue) => void;
  private onSectionEntered?: (
    section: SongSection,
    reason: 'playback' | 'jump' | 'loop'
  ) => void;
  private onSongFinished?: () => void;
  private onBeatPulse?: (beat: number, isDownbeat: boolean) => void;

  private smoothRms: Record<string, number> = {};
  private smoothPeak: Record<string, number> = {};

  public maxHardwareChannels = 2;

  public setFreeStylerConfig(cfg: FreeStylerConfig | null) {
    this.freeStylerConfig = cfg;
  }

  public setCallbacks(callbacks: {
    onCueTriggered?: (cue: MidiDmxCue) => void;
    onAutomationTriggered?: (ev: AutomationEvent) => void;
    onCustomCueTriggered?: (cue: CustomBandCue) => void;
    onSlideCueTriggered?: (cue: SlideCue) => void;
    onSectionEntered?: (
      section: SongSection,
      reason: 'playback' | 'jump' | 'loop'
    ) => void;
    onSongFinished?: () => void;
    onBeatPulse?: (beat: number, isDownbeat: boolean) => void;
  }) {
    this.onCueTriggered = callbacks.onCueTriggered;
    this.onAutomationTriggered = callbacks.onAutomationTriggered;
    this.onCustomCueTriggered = callbacks.onCustomCueTriggered;
    this.onSlideCueTriggered = callbacks.onSlideCueTriggered;
    this.onSectionEntered = callbacks.onSectionEntered;
    this.onSongFinished = callbacks.onSongFinished;
    this.onBeatPulse = callbacks.onBeatPulse;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.maxHardwareChannels = this.ctx.destination.maxChannelCount || 2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 512;
      this.masterAnalyser.smoothingTimeConstant = 0.35;
      this.masterMeterBuf = new Float32Array(this.masterAnalyser.fftSize);

      const masterSplitter = this.ctx.createChannelSplitter(2);
      this.masterAnalyserL = this.ctx.createAnalyser();
      this.masterAnalyserL.fftSize = 256;
      this.masterAnalyserL.smoothingTimeConstant = 0.35;
      this.masterBufL = new Float32Array(this.masterAnalyserL.fftSize);
      this.masterAnalyserR = this.ctx.createAnalyser();
      this.masterAnalyserR.fftSize = 256;
      this.masterAnalyserR.smoothingTimeConstant = 0.35;
      this.masterBufR = new Float32Array(this.masterAnalyserR.fftSize);

      this.masterEqPhase = this.ctx.createGain();
      this.masterEqPhase.gain.value = 1;
      this.masterEqFilters = this.masterEqConfig.bands.map((band) => {
        const f = this.ctx!.createBiquadFilter();
        f.type = band.type;
        f.frequency.value = band.freq;
        f.Q.value = band.q;
        f.gain.value = band.gain;
        return f;
      });

      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 3;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.12;

      this.masterGain.connect(this.masterEqPhase);
      let mChain: AudioNode = this.masterEqPhase;
      for (const f of this.masterEqFilters) {
        mChain.connect(f);
        mChain = f;
      }
      mChain.connect(limiter);
      limiter.connect(this.masterAnalyser);
      limiter.connect(masterSplitter);
      masterSplitter.connect(this.masterAnalyserL, 0);
      masterSplitter.connect(this.masterAnalyserR, 1);
      this.masterAnalyser.connect(this.ctx.destination);
      this.applyEqToChain(this.masterEqFilters, this.masterEqPhase, this.masterEqConfig);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.masterGain && this.fadeOutEndTimeMs === null) {
      const target = this.receiverMuted ? 0 : this.masterVolume;
      if (Number.isFinite(target) && this.ctx.state !== 'running') {
        this.masterGain.gain.value = target;
      }
    }
    return this.ctx;
  }

  /** Shared AudioContext for companion engines (e.g. AmbientPads) */
  public getAudioContext(): AudioContext {
    return this.ensureContext();
  }

  /** Shared Master GainNode so AmbientPads obey Master fader, EQ, limiter, and output device */
  public getMasterGainNode(): GainNode {
    this.ensureContext();
    return this.masterGain!;
  }

  /** Explicitly resume AudioContext from user gesture handlers */
  public async resumeAudioContext(): Promise<AudioContext> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public loadSong(song: Song, resetPosition = true) {
    this.song = song;
    if (resetPosition) {
      this.stopCustomSources();
      const startBar = Math.max(1, song.trimStartBar ?? 1);
      this.currentSixteenth = (startBar - 1) * this.getSixteenthsPerBar();
      this.loopSectionId = null;
      this.loopMode = 'off';
      this.loopRemainingRepeats = 0;
      this.pendingJumpSectionId = null;
      this.pendingJumpTargetBar = null;
      this.pendingJumpAtBarBoundary = 0;
      this.firedCueKeys.clear();
      this.firedAutoKeys.clear();
      this.firedCustomCueKeys.clear();
      this.firedSlideCueKeys.clear();
      this.lastEnteredSectionId = null;
      this.activeMedleySegmentId = null;
      this.loadedTrackDurationSec = this.computeMaxCustomDurationSec(song);
    } else if (song.durationSec && song.durationSec > 0) {
      this.loadedTrackDurationSec = song.durationSec;
    }
    if (this.ctx) {
      this.syncStemNodes(song.stems);
      if (this.masterGain && this.fadeOutEndTimeMs === null) {
        const safeMaster = Number.isFinite(this.masterVolume) ? Math.max(0, Math.min(2, this.masterVolume)) : 1.0;
        const target = this.receiverMuted ? 0 : safeMaster;
        if (this.ctx.state === 'running') {
          this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
        } else {
          this.masterGain.gain.value = target;
        }
      }
    }
  }

  private computeMaxCustomDurationSec(song: Song): number {
    let maxDur = song.durationSec ?? 0;
    for (const st of song.stems) {
      const buf = this.customBuffers.get(st.id);
      if (buf && buf.duration > maxDur) maxDur = buf.duration;
    }
    return maxDur;
  }

  /** Converts musical time signature to quarter-note beat count (matches Rust engine exactly) */
  private getBeatsPerBar(num: number, den: number): number {
    const safeNum = Math.max(1, num || 4);
    const safeDen = Math.max(2, den || 4);
    if (safeDen === 8 && (safeNum === 6 || safeNum === 9 || safeNum === 12)) {
      return safeNum / 3;
    }
    return safeNum * (4 / safeDen);
  }

  /** Resolves active time signature at a given 1-indexed bar (supports Medley segment changes) */
  private getMeterAtBar(bar: number): { numerator: number; denominator: number } {
    if (!this.song) return { numerator: 4, denominator: 4 };
    if (this.song.isMedley) {
      const seg = this.resolveMedleySegmentAtBar(bar);
      if (seg?.sourceMeterNumerator && seg?.sourceMeterDenominator) {
        return {
          numerator: seg.sourceMeterNumerator,
          denominator: seg.sourceMeterDenominator,
        };
      }
      const sec = this.getSectionAtBar(bar);
      if (sec?.sourceMeterNumerator && sec?.sourceMeterDenominator) {
        return {
          numerator: sec.sourceMeterNumerator,
          denominator: sec.sourceMeterDenominator,
        };
      }
    }
    return {
      numerator: this.song.timeSignatureNumerator || 4,
      denominator: this.song.timeSignatureDenominator || 4,
    };
  }

  /** Returns exact bar duration using active BPM and meter (sample-accurate grid, compound meters included) */
  private getExactBarDurationSec(bpmOverride?: number, barOverride?: number): number {
    if (!this.song) return 2;
    const bpm = bpmOverride ?? this.song.originalBpm;
    const meter =
      typeof barOverride === 'number'
        ? this.getMeterAtBar(barOverride)
        : {
            numerator: this.song.timeSignatureNumerator || 4,
            denominator: this.song.timeSignatureDenominator || 4,
          };
    const beatsPerBar = Math.max(1, this.getBeatsPerBar(meter.numerator, meter.denominator));
    return (60 / Math.max(30, bpm)) * beatsPerBar;
  }

  /** Exact offset in seconds from 0.000s for any 1-indexed bar */
  private getBarStartSeconds(bar: number): number {
    if (!this.song || bar <= 1) return 0;
    const hasTempoMap = Array.isArray(this.song.tempoMap) && this.song.tempoMap.length > 0;
    if (!this.song.isMedley && !hasTempoMap) {
      return Math.max(0, (bar - 1) * this.getExactBarDurationSec(this.song.originalBpm, 1));
    }
    let acc = 0;
    for (let b = 1; b < bar; b++) {
      acc += this.getExactBarDurationSec(this.getEffectiveBpmAtBar(b), b);
    }
    return Math.max(0, acc);
  }

  /** Returns exact offset in seconds for a section (prefers quantized startTimeSec) */
  private getSectionStartSeconds(sec: SongSection): number {
    if (typeof sec.startTimeSec === 'number' && sec.startTimeSec >= 0) {
      return sec.startTimeSec;
    }
    return this.getBarStartSeconds(sec.startBar);
  }

  public updateSongParams(song: Song) {
    this.song = song;
    if (this.isNativeDesktop()) {
      const anyBusSolo = this.mixerBuses.some((b) => b.solo);
      for (const stem of song.stems) {
        const bus = this.mixerBuses.find((b) => b.id === stem.busGroupId);
        const busMuted = bus ? (anyBusSolo ? !bus.solo : bus.muted) : false;
        const effectiveMuted = stem.muted || busMuted;
        const busVol = bus ? bus.volume : 1.0;
        void nativeAudioBridge.setStemMix(
          stem.id,
          Math.max(0, Math.min(2, stem.volume * busVol)),
          stem.pan,
          effectiveMuted,
          stem.solo
        );
      }
      void nativeAudioBridge.setClockConfig(
        song.bpm,
        song.timeSignatureNumerator || 4,
        song.timeSignatureDenominator || 4,
        this.meterPeakHoldMs
      );
      void nativeAudioBridge.setPitchSemitones(song.id, song.transposeSemitones);
    }
    if (this.ctx) {
      this.syncStemNodes(song.stems);
      for (const stem of song.stems) {
        const src = this.activeCustomSources.get(stem.id);
        if (src) {
          const isUnityTempo = Math.abs(song.bpm - song.originalBpm) < 0.05;
          const rate = isUnityTempo
            ? 1.0
            : Math.max(0.5, Math.min(2, song.bpm / song.originalBpm));
          src.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.02);
          src.detune.setTargetAtTime(song.transposeSemitones * 100, this.ctx.currentTime, 0.02);
        }
      }
    }
  }

  public setMixerBuses(buses: MixerBusState[]) {
    this.mixerBuses = buses;
    if (this.isNativeDesktop() && this.song) {
      const anyBusSolo = buses.some((b) => b.solo);
      for (const stem of this.song.stems) {
        const bus = buses.find((b) => b.id === stem.busGroupId);
        const busMuted = bus ? (anyBusSolo ? !bus.solo : bus.muted) : false;
        const busVol = bus ? bus.volume : 1.0;
        void nativeAudioBridge.setStemMix(
          stem.id,
          Math.max(0, Math.min(2, stem.volume * busVol)),
          stem.pan,
          stem.muted || busMuted,
          stem.solo
        );
      }
    }
    if (this.ctx && this.song) {
      this.syncStemNodes(this.song.stems);
    }
  }

  public setGuideLanguage(lang: GuideLanguage) {
    this.guideLanguage = lang;
    if (this.ctx && this.song) {
      this.syncStemNodes(this.song.stems);
    }
  }

  public setClickConfig(
    subdivision: ClickSubdivision,
    accentEnabled: boolean,
    sub18Vol = 0,
    sub16Vol = 0,
    style: ClickSoundStyle = 'rim'
  ) {
    this.clickSubdivision = subdivision;
    this.clickAccentEnabled = accentEnabled;
    this.clickSub18Volume = Math.max(0, Math.min(1, sub18Vol));
    this.clickSub16Volume = Math.max(0, Math.min(1, sub16Vol));
    this.clickSoundStyle = style;
  }

  public setCountInEnabled(enabled: boolean) {
    this.countInEnabled = enabled;
  }

  public setReceiverMute(muted: boolean) {
    this.receiverMuted = muted;
    if (this.ctx && this.masterGain) {
      const target = muted ? 0 : this.masterVolume;
      if (this.ctx.state === 'running') {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
      } else {
        this.masterGain.gain.value = target;
      }
    }
  }

  public previewClickSound(style: ClickSoundStyle) {
    const ctx = this.ensureContext();
    const prev = this.clickSoundStyle;
    this.clickSoundStyle = style;
    const now = ctx.currentTime + 0.02;
    const dest = this.masterGain ?? ctx.destination;
    this.playClick(dest, now, true, false, 0.9);
    this.playClick(dest, now + 0.35, false, false, 0.85);
    this.clickSoundStyle = prev;
  }

  /**
   * Plays a 4-beat audition click routed strictly by pan (-1 L, 0 center, +1 R)
   * for the Onboarding Wizard sound check. Runs cleanly via Web Audio without
   * touching the native Rust `mix_block_f32` callback.
   */
  public playOnboardingClickTest(
    style: ClickSoundStyle,
    pan: number,
    onBeat?: (beat: number) => void
  ): { stop: () => void } {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const prev = this.clickSoundStyle;
    this.clickSoundStyle = style;

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const gain = ctx.createGain();
    gain.gain.value = 0.9;
    panner.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);

    const now = ctx.currentTime + 0.03;
    const beatMs = 500; // 120 BPM
    const beatSec = beatMs / 1000;
    const timers: number[] = [];

    for (let i = 0; i < 4; i++) {
      this.playClick(panner, now + i * beatSec, i === 0, false, i === 0 ? 1.0 : 0.85);
      if (onBeat) {
        const tId = window.setTimeout(() => onBeat(i + 1), Math.max(0, Math.round(i * beatMs + 30)));
        timers.push(tId);
      }
    }
    this.clickSoundStyle = prev;

    const cleanupTimer = window.setTimeout(() => {
      try {
        panner.disconnect();
        gain.disconnect();
      } catch {
        // ignore disconnect races
      }
      if (onBeat) onBeat(0);
    }, Math.round(4 * beatMs + 220));
    timers.push(cleanupTimer);

    return {
      stop: () => {
        timers.forEach((id) => window.clearTimeout(id));
        try {
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          panner.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
        if (onBeat) onBeat(0);
      },
    };
  }

  /**
   * Plays a warm Cmaj9 ambient pad swell (~3s) routed strictly by pan (-1 L, 0 center, +1 R)
   * for the Onboarding Wizard sound check.
   */
  public playOnboardingPadTest(pan: number, onDone?: () => void): { stop: () => void } {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime + 0.02;
    const duration = 2.9;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 1.1);
    filter.frequency.exponentialRampToValueAtTime(520, now + duration);
    filter.Q.value = 0.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.45);
    env.gain.setValueAtTime(0.24, now + duration - 0.85);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));

    filter.connect(env);
    env.connect(panner);
    panner.connect(this.masterGain ?? ctx.destination);

    // Warm Cmaj9 chord voicing
    const freqs = [130.81, 196.0, 246.94, 293.66, 329.63];
    const oscs: OscillatorNode[] = [];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime((idx - 2) * 5.5, now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + duration + 0.06);
      oscs.push(osc);
    });

    const cleanupTimer = window.setTimeout(() => {
      try {
        filter.disconnect();
        env.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
      onDone?.();
    }, Math.round((duration + 0.12) * 1000));

    return {
      stop: () => {
        window.clearTimeout(cleanupTimer);
        oscs.forEach((osc) => {
          try {
            osc.stop();
            osc.disconnect();
          } catch {
            // ignore already stopped
          }
        });
        try {
          env.gain.setValueAtTime(0.0001, ctx.currentTime);
          filter.disconnect();
          env.disconnect();
          panner.disconnect();
        } catch {
          // ignore
        }
        onDone?.();
      },
    };
  }

  public setVampMode(enabled: boolean) {
    this.vampMode = enabled;
    if (this.isNativeDesktop()) {
      void nativeAudioBridge.setVampMode(enabled);
    }
    if (this.ctx && this.song) {
      this.syncStemNodes(this.song.stems);
    }
  }

  public setAutoGainEnabled(enabled: boolean) {
    this.autoGainEnabled = enabled;
    if (this.ctx && this.song) {
      this.syncStemNodes(this.song.stems);
    }
  }

  public setMdTalkbackConfig(deviceId?: string, duckDb = -8) {
    const nextDev = deviceId ?? '';
    if (nextDev !== this.mdTalkbackDeviceId) {
      this.mdTalkbackDeviceId = nextDev;
      // Release old stream so next activation opens the newly selected mic
      if (this.mdStream) {
        this.mdStream.getTracks().forEach((tr) => tr.stop());
        this.mdStream = null;
        this.mdSource?.disconnect();
        this.mdSource = null;
      }
    }
    this.mdTalkbackDuckDb = Math.max(-24, Math.min(-1, Number(duckDb) || -8));
    if (this.isNativeDesktop() && this.mdTalkbackActive) {
      void nativeAudioBridge.setTalkbackDuck(true, this.mdTalkbackDuckDb);
    }
    if (this.ctx && this.song && this.mdTalkbackActive) {
      this.syncStemNodes(this.song.stems);
    }
  }

  public async setMdTalkback(
    active: boolean,
    deviceIdOverride?: string
  ): Promise<{ active: boolean; micConnected: boolean }> {
    if (deviceIdOverride !== undefined && deviceIdOverride !== this.mdTalkbackDeviceId) {
      this.setMdTalkbackConfig(deviceIdOverride, this.mdTalkbackDuckDb);
    }
    this.mdTalkbackActive = active;
    if (this.isNativeDesktop()) {
      void nativeAudioBridge.setTalkbackDuck(active, this.mdTalkbackDuckDb);
    }
    if (!active) {
      if (this.mdGain && this.ctx) {
        this.mdGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      }
      if (this.ctx && this.song) this.syncStemNodes(this.song.stems);
      return { active: false, micConnected: Boolean(this.mdStream) };
    }

    const ctx = this.ensureContext();
    let micConnected = false;
    if (!this.mdStream && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const audioConstraints: MediaTrackConstraints | boolean = this.mdTalkbackDeviceId
          ? {
              deviceId: { exact: this.mdTalkbackDeviceId },
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: false,
            }
          : {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: false,
            };
        this.mdStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        this.mdSource = ctx.createMediaStreamSource(this.mdStream);
        this.mdGain = ctx.createGain();
        this.mdGain.gain.value = 0;
        const panner = ctx.createStereoPanner();
        // Route MD talkback strictly to L (In-Ear/Cue bus) so it never leaks to PA R
        panner.pan.value = -1.0;
        this.mdSource.connect(this.mdGain);
        this.mdGain.connect(panner);
        panner.connect(ctx.destination);
        micConnected = true;
      } catch {
        micConnected = false;
      }
    } else if (this.mdStream) {
      micConnected = true;
    }

    if (this.mdGain) {
      this.mdGain.gain.setTargetAtTime(0.92, ctx.currentTime, 0.02);
    }
    if (this.ctx && this.song) this.syncStemNodes(this.song.stems);
    return { active: this.mdTalkbackActive, micConnected };
  }

  public setMasterVolume(vol: number) {
    const numeric = Number(vol);
    if (!Number.isFinite(numeric)) return;
    const safeGain = Math.max(0, Math.min(2, numeric));
    this.masterVolume = safeGain;
    if (this.isNativeDesktop()) {
      void nativeAudioBridge.setMasterVolume(this.receiverMuted ? 0 : safeGain);
    }
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.fadeOutEndTimeMs === null) {
        const target = this.receiverMuted ? 0 : safeGain;
        if (this.ctx.state === 'running') {
          this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
          this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
        } else {
          this.masterGain.gain.value = target;
        }
      }
    }
  }

  public fadeOut(durationSec = 3) {
    if (!this.isPlaying) return;
    const dur = Math.max(0.5, Math.min(12, durationSec));
    if (this.isNativeDesktop()) {
      this.fadeOutEndTimeMs = performance.now() + dur * 1000;
      void nativeAudioBridge.triggerFadeOut(dur);
      this.fadeOutTimer = window.setTimeout(() => {
        this.fadeOutEndTimeMs = null;
        this.fadeOutTimer = null;
        this.isPlaying = false;
      }, dur * 1000 + 80);
      return;
    }
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    this.cancelFadeOut(false);
    const now = ctx.currentTime;
    this.fadeOutEndTimeMs = performance.now() + dur * 1000;

    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + dur);
    } catch {
      // ignore
    }

    this.fadeOutTimer = window.setTimeout(() => {
      this.fadeOutEndTimeMs = null;
      this.fadeOutTimer = null;
      this.pause();
      if (this.ctx && this.masterGain) {
        const target = this.receiverMuted ? 0 : this.masterVolume;
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        if (this.ctx.state === 'running') {
          this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
        } else {
          this.masterGain.gain.value = target;
        }
      }
    }, dur * 1000 + 30);
  }

  public cancelFadeOut(restoreGain = true) {
    if (this.fadeOutTimer !== null) {
      window.clearTimeout(this.fadeOutTimer);
      this.fadeOutTimer = null;
    }
    this.fadeOutEndTimeMs = null;
    if (restoreGain && this.ctx && this.masterGain) {
      const target = this.receiverMuted ? 0 : this.masterVolume;
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      if (this.ctx.state === 'running') {
        this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
      } else {
        this.masterGain.gain.value = target;
      }
    }
  }

  private padFadeInterval: number | null = null;

  /**
   * Smoothly fades out all non-pad musical stems over `durationSec` (default 3.5s)
   * while keeping Ambient Pad stems (`isPad === true || role === 'pads'`) untouched.
   * Works identically on Web Audio and native Tauri desktop without modifying `mix_block_f32`.
   */
  public fadeMusicalStemsToPad(
    durationSec = 3.5,
    onProgress?: (factor: number) => void
  ): void {
    if (!this.song) return;
    if (this.padFadeInterval !== null) {
      window.clearInterval(this.padFadeInterval);
      this.padFadeInterval = null;
    }
    const durMs = Math.max(400, Math.min(10000, durationSec * 1000));
    const startMs = performance.now();
    const targetStems = this.song.stems.filter(
      (s) => !s.isPad && s.role !== 'pads' && s.role !== 'click' && s.role !== 'guide'
    );
    const startVolumes = new Map<string, number>();
    targetStems.forEach((s) => startVolumes.set(s.id, s.volume));

    if (this.ctx && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      const durSec = durMs / 1000;
      targetStems.forEach((s) => {
        const node = this.stemNodes.get(s.id)?.gain.gain;
        if (node) {
          try {
            node.cancelScheduledValues(now);
            node.setValueAtTime(Math.max(0.0001, node.value), now);
            node.linearRampToValueAtTime(0.0001, now + durSec);
          } catch {
            // ignore Web Audio scheduling warnings
          }
        }
      });
    }

    const nativeMode = this.isNativeDesktop();
    this.padFadeInterval = window.setInterval(() => {
      const elapsed = performance.now() - startMs;
      const t = Math.min(1, elapsed / durMs);
      const factor = Math.max(0, 1 - t);
      if (nativeMode) {
        targetStems.forEach((s) => {
          const base = startVolumes.get(s.id) ?? s.volume;
          void nativeAudioBridge.setStemMix(s.id, base * factor, s.pan, s.muted, s.solo);
        });
      }
      onProgress?.(factor);
      if (t >= 1 && this.padFadeInterval !== null) {
        window.clearInterval(this.padFadeInterval);
        this.padFadeInterval = null;
      }
    }, 65);
  }

  public cancelPadFade(): void {
    if (this.padFadeInterval !== null) {
      window.clearInterval(this.padFadeInterval);
      this.padFadeInterval = null;
    }
    if (this.song) {
      this.syncStemNodes(this.song.stems);
    }
  }

  public getCustomBuffer(stemId: string): AudioBuffer | undefined {
    return this.customBuffers.get(stemId);
  }

  public async decodeFileForAnalysis(file: File): Promise<{
    buffer: AudioBuffer;
    peaks: number[];
  }> {
    const ctx = this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(arrayBuffer);
    return { buffer, peaks: extractBufferPeaks(buffer, 320) };
  }

  public setQuantizeMode(mode: JumpQuantize) {
    this.quantizeMode = mode;
  }

  /** Cycles section loop mode: off -> once (1x) -> infinite (∞) -> off */
  public cycleLoopSection(sectionId: string | null) {
    if (!sectionId) {
      this.loopSectionId = null;
      this.loopMode = 'off';
      this.loopRemainingRepeats = 0;
      if (this.isNativeDesktop()) {
        void nativeAudioBridge.setSectionLoop(false, 0, 0);
      }
      return;
    }
    if (this.loopSectionId !== sectionId) {
      this.loopSectionId = sectionId;
      this.loopMode = 'once';
      this.loopRemainingRepeats = 1;
    } else if (this.loopMode === 'once') {
      this.loopMode = 'infinite';
      this.loopRemainingRepeats = 999;
    } else {
      this.loopSectionId = null;
      this.loopMode = 'off';
      this.loopRemainingRepeats = 0;
    }
    this.syncNativeLoop();
  }

  public setLoopMode(sectionId: string | null, mode: LoopMode) {
    if (!sectionId || mode === 'off') {
      this.loopSectionId = null;
      this.loopMode = 'off';
      this.loopRemainingRepeats = 0;
      if (this.isNativeDesktop()) {
        void nativeAudioBridge.setSectionLoop(false, 0, 0);
      }
      return;
    }
    this.loopSectionId = sectionId;
    this.loopMode = mode;
    this.loopRemainingRepeats = mode === 'once' ? 1 : 999;
    this.syncNativeLoop();
  }

  private syncNativeLoop() {
    if (!this.isNativeDesktop()) return;
    if (!this.loopSectionId || this.loopMode === 'off' || !this.song) {
      void nativeAudioBridge.setSectionLoop(false, 0, 0);
      return;
    }
    const sec = this.song.sections.find((s) => s.id === this.loopSectionId);
    if (!sec) {
      void nativeAudioBridge.setSectionLoop(false, 0, 0);
      return;
    }
    const startSec = this.getSectionStartSeconds(sec);
    const endSec = this.getBarStartSeconds(sec.startBar + sec.lengthBars);
    void nativeAudioBridge.setSectionLoop(true, startSec, Math.max(startSec + 0.25, endSec));
  }

  public toggleLoopSection(sectionId: string | null) {
    this.cycleLoopSection(sectionId);
  }

  public clearClips() {
    this.masterClipped = false;
    this.masterPeakHold = 0;
    for (const node of this.stemNodes.values()) {
      node.clipped = false;
      node.peakHold = 0;
    }
    if (this.isNativeDesktop()) {
      void nativeAudioBridge.resetClips();
    }
  }

  private syncStemNodes(stems: StemTrack[]) {
    if (!this.ctx || !this.masterGain) return;
    const anyStemSolo = stems.some((s) => s.solo);
    const anyBusSolo = this.mixerBuses.some((b) => b.solo);
    const now = this.ctx.currentTime;

    for (const stem of stems) {
      let node = this.stemNodes.get(stem.id);
      if (!node) {
        const gain = this.ctx.createGain();
        const panner = this.ctx.createStereoPanner();
        const eqCfg = stem.eq ?? this.stemEqConfigs.get(stem.id) ?? createDefaultEq();
        this.stemEqConfigs.set(stem.id, eqCfg);
        const eqPhase = this.ctx.createGain();
        const eqFilters = eqCfg.bands.map((band) => {
          const f = this.ctx!.createBiquadFilter();
          f.type = band.type;
          f.frequency.value = band.freq;
          f.Q.value = band.q;
          f.gain.value = band.gain;
          return f;
        });
        const splitter = this.ctx.createChannelSplitter(2);
        const gainL = this.ctx.createGain();
        const gainR = this.ctx.createGain();
        const merger = this.ctx.createChannelMerger(2);
        const analyser = this.ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;

        gain.connect(eqPhase);
        let chain: AudioNode = eqPhase;
        for (const f of eqFilters) {
          chain.connect(f);
          chain = f;
        }
        chain.connect(panner);
        panner.connect(splitter);
        splitter.connect(gainL, 0);
        splitter.connect(gainR, 1);
        gainL.connect(merger, 0, 0);
        gainR.connect(merger, 0, 1);
        merger.connect(analyser);
        analyser.connect(this.masterGain);

        node = {
          gain,
          panner,
          eqPhase,
          eqFilters,
          splitter,
          gainL,
          gainR,
          merger,
          analyser,
          meterBuf: new Float32Array(analyser.fftSize),
          peakHold: 0,
          clipped: false,
          lastPeakTime: 0,
        };
        this.stemNodes.set(stem.id, node);
        this.applyEqToChain(eqFilters, eqPhase, eqCfg);
      } else if (stem.eq) {
        this.stemEqConfigs.set(stem.id, stem.eq);
        this.applyEqToChain(node.eqFilters, node.eqPhase, stem.eq);
      }

      const bus = this.mixerBuses.find((b) => b.id === stem.busGroupId);
      const busVol = bus && Number.isFinite(bus.volume) ? Math.max(0, Math.min(2, bus.volume)) : 1;
      const stemVol = Number.isFinite(stem.volume) ? Math.max(0, Math.min(2, stem.volume)) : 0;
      const busAudible = anyBusSolo ? Boolean(bus?.solo) : !(bus?.muted ?? false);
      const stemAudible = anyStemSolo ? stem.solo : !stem.muted;
      const langAllowed =
        stem.role !== 'guide' || !stem.language || stem.language === 'all' || stem.language === this.guideLanguage;

      // Vamp / Espontáneo mode smoothly fades out all music tracks over 2.5s
      // leaving only Click and Ambient Pads active
      const isClickOrPad = stem.role === 'click' || stem.role === 'pads';
      const vampMultiplier = this.vampMode ? (isClickOrPad ? 1.0 : 0.001) : 1.0;

      // MD Talkback applies smooth -8 dB (configurable) Auto-Ducking on music bus
      const duckLinear = Math.pow(10, this.mdTalkbackDuckDb / 20); // ~0.398 at -8 dB
      const mdDuck =
        this.mdTalkbackActive && stem.role !== 'click' && stem.role !== 'guide'
          ? duckLinear
          : 1;

      // Auto-Gain song trim (only applied to musical tracks, keeping Click steady)
      const useAutoGain =
        this.autoGainEnabled &&
        (this.song?.autoGainEnabled ?? true) &&
        stem.role !== 'click';
      const songTrim =
        useAutoGain && Number.isFinite(this.song?.trimGain)
          ? Math.max(0.35, Math.min(1.8, this.song!.trimGain!))
          : 1;

      const targetGain =
        busAudible && stemAudible && langAllowed
          ? stemVol * busVol * vampMultiplier * mdDuck * songTrim
          : 0;
      // 2.5s smooth 95% exponential fade corresponds to timeConstant ~ 0.83s
      const smoothTc = this.vampMode && !isClickOrPad ? 0.83 : this.mdTalkbackActive ? 0.06 : 0.015;
      node.gain.gain.setTargetAtTime(targetGain, now, smoothTc);
      node.panner.pan.setTargetAtTime(stem.pan, now, 0.015);
      node.gainL.gain.setTargetAtTime(stem.muteL ? 0 : 1, now, 0.012);
      node.gainR.gain.setTargetAtTime(stem.muteR ? 0 : 1, now, 0.012);
    }
  }

  public async loadCustomAudioFile(stemId: string, file: File): Promise<{
    duration: number;
    sampleRate: number;
    channels: number;
    peaks: number[];
  }> {
    return this.loadCustomAudioBlob(stemId, file);
  }

  /** Decodes a persisted Blob/File (from IndexedDB or upload) into the stem AudioBuffer cache */
  public async loadCustomAudioBlob(stemId: string, blob: Blob): Promise<{
    duration: number;
    sampleRate: number;
    channels: number;
    peaks: number[];
  }> {
    const ctx = this.ensureContext();
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    this.customBuffers.set(stemId, audioBuffer);

    const peaks = extractBufferPeaks(audioBuffer, 280);
    return {
      duration: audioBuffer.duration,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
      peaks,
    };
  }

  public hasCustomBuffer(stemId: string): boolean {
    return this.customBuffers.has(stemId);
  }

  public getCustomBuffersForStems(stemIds: string[]): AudioBuffer[] {
    const out: AudioBuffer[] = [];
    for (const id of stemIds) {
      const buf = this.customBuffers.get(id);
      if (buf) out.push(buf);
    }
    return out;
  }

  /** Groups decoded AudioBuffers of every song referenced in a Medley by StemRole */
  public hydrateMedleyBuffers(medleySong: Song, availableSongs: Song[]): number {
    if (!medleySong.isMedley) return 0;
    const songIds = new Set<string>();
    (medleySong.medleySegments ?? []).forEach((seg) => songIds.add(seg.sourceSongId));
    medleySong.sections.forEach((sec) => {
      if (sec.sourceSongId) songIds.add(sec.sourceSongId);
    });

    let mappedSongs = 0;
    for (const songId of songIds) {
      const srcSong = availableSongs.find((s) => s.id === songId);
      if (!srcSong) continue;
      const byRole: Partial<Record<StemRole, AudioBuffer>> = {};
      for (const st of srcSong.stems) {
        const buf = this.customBuffers.get(st.id);
        if (buf && !byRole[st.role]) {
          byRole[st.role] = buf;
        }
      }
      if (Object.keys(byRole).length > 0) {
        this.medleyBuffersBySong.set(songId, byRole);
        mappedSongs++;
      }
    }
    return mappedSongs;
  }

  public resolveMedleySegmentAtBar(bar: number): MedleySegment | null {
    if (!this.song?.isMedley) return null;
    const segs = this.song.medleySegments;
    if (segs && segs.length > 0) {
      for (const seg of segs) {
        if (bar >= seg.startBar && bar < seg.startBar + seg.lengthBars) {
          return seg;
        }
      }
      return segs[segs.length - 1] ?? null;
    }
    return null;
  }

  private resolveBufferForMedleyStem(
    stem: StemTrack,
    segment: MedleySegment | null,
    section: SongSection | null
  ): AudioBuffer | undefined {
    const mappedId =
      segment?.sourceStemMap?.[stem.role] ?? section?.sourceStemMap?.[stem.role];
    if (mappedId) {
      const direct = this.customBuffers.get(mappedId);
      if (direct) return direct;
    }
    const sourceSongId = segment?.sourceSongId ?? section?.sourceSongId;
    if (sourceSongId) {
      const byRole = this.medleyBuffersBySong.get(sourceSongId)?.[stem.role];
      if (byRole) return byRole;
    }
    return this.customBuffers.get(stem.id);
  }

  public play() {
    if (!this.song) return;
    if (this.isNativeDesktop()) {
      this.isPlaying = true;
      void nativeAudioBridge.setMasterVolume(this.receiverMuted ? 0 : this.masterVolume);
      void nativeAudioBridge.setClockConfig(
        this.song.bpm,
        this.song.timeSignatureNumerator || 4,
        this.song.timeSignatureDenominator || 4,
        this.meterPeakHoldMs
      );
      void nativeAudioBridge.play();
      return;
    }
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    this.syncStemNodes(this.song.stems);

    if (this.isPlaying) return;
    this.isPlaying = true;
    const startBar = Math.max(1, this.song.trimStartBar ?? 1);
    const spb = this.getSixteenthsPerBar();
    const isAtStart = this.currentSixteenth <= (startBar - 1) * spb;
    const safeMaster = Number.isFinite(this.masterVolume) ? Math.max(0, Math.min(2, this.masterVolume)) : 1.0;

    let leadInDelaySec = 0.05;
    if (isAtStart && this.countInEnabled && !this.receiverMuted) {
      const beatsPerBar = Math.max(2, this.song.timeSignatureNumerator || 4);
      const secPerBeat = 60 / Math.max(40, this.song.bpm);
      const dest = this.masterGain ?? ctx.destination;
      for (let b = 0; b < beatsPerBar; b++) {
        this.playClick(dest, ctx.currentTime + 0.05 + b * secPerBeat, b === 0, false, 0.95);
      }
      leadInDelaySec = 0.05 + beatsPerBar * secPerBeat;
    }

    this.nextNoteTime = ctx.currentTime + leadInDelaySec;

    // Explicitly synchronize masterGain before audio starts (never stuck at 0 after fade-out/init)
    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
      if (this.receiverMuted) {
        this.masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
      } else if (isAtStart && this.song.fadeInSeconds > 0) {
        this.masterGain.gain.setValueAtTime(0.0001, this.nextNoteTime);
        this.masterGain.gain.linearRampToValueAtTime(
          safeMaster,
          this.nextNoteTime + this.song.fadeInSeconds
        );
      } else {
        this.masterGain.gain.setTargetAtTime(safeMaster, ctx.currentTime, 0.012);
      }
    }

    this.startCustomBuffersFromCurrentPosition();

    this.schedulerTimer = window.setInterval(() => {
      this.scheduler();
    }, this.lookaheadMs);
  }

  public pause() {
    if (this.isNativeDesktop()) {
      this.isPlaying = false;
      void nativeAudioBridge.pause();
      return;
    }
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.stopCustomSources();
  }

  public stopAndRewind() {
    this.cancelFadeOut(true);
    if (this.isNativeDesktop()) {
      this.isPlaying = false;
      void nativeAudioBridge.stop();
    } else {
      this.pause();
    }
    const startBar = Math.max(1, this.song?.trimStartBar ?? 1);
    const spb = this.getSixteenthsPerBar();
    this.currentSixteenth = (startBar - 1) * spb;
    this.pendingJumpSectionId = null;
    this.pendingJumpTargetBar = null;
    this.pendingJumpAtBarBoundary = 0;
    this.firedCueKeys.clear();
    this.firedAutoKeys.clear();
    this.firedCustomCueKeys.clear();
    this.firedSlideCueKeys.clear();
    this.lastEnteredSectionId = null;
  }

  public seekToBar(targetBar: number, exactOffsetOverrideSec?: number) {
    if (!this.song) return;
    const clampedBar = Math.max(1, Math.min(this.song.totalBars, targetBar));
    const sixteenthsPerBar = this.getSixteenthsPerBar();
    this.currentSixteenth = Math.floor((clampedBar - 1) * sixteenthsPerBar);
    this.pendingJumpSectionId = null;
    this.pendingJumpTargetBar = null;
    this.pendingJumpAtBarBoundary = 0;
    this.firedCueKeys.clear();
    this.firedAutoKeys.clear();
    this.firedCustomCueKeys.clear();
    this.firedSlideCueKeys.clear();

    const offsetSec =
      typeof exactOffsetOverrideSec === 'number'
        ? exactOffsetOverrideSec
        : this.getBarStartSeconds(clampedBar);

    if (this.isNativeDesktop()) {
      void nativeAudioBridge.seekSeconds(offsetSec);
      const jumpedSec = this.getSectionAtBar(clampedBar);
      if (jumpedSec && this.isPlaying) {
        this.lastEnteredSectionId = jumpedSec.id;
        this.onSectionEntered?.(jumpedSec, 'jump');
      } else {
        this.lastEnteredSectionId = null;
      }
      return;
    }

    const jumpedSec = this.getSectionAtBar(clampedBar);
    if (jumpedSec && this.isPlaying) {
      this.lastEnteredSectionId = jumpedSec.id;
      this.onSectionEntered?.(jumpedSec, 'jump');
    } else {
      this.lastEnteredSectionId = null;
    }

    if (this.isPlaying && this.ctx) {
      const hardwareTime = this.ctx.currentTime + 0.025;
      this.nextNoteTime = hardwareTime;
      this.restartCustomBuffersAtHardwareTime(hardwareTime, offsetSec);
    }
  }

  public requestSectionJump(sectionId: string) {
    if (!this.song) return;
    const sec = this.song.sections.find((s) => s.id === sectionId);
    if (!sec) return;

    if (!this.isPlaying || this.quantizeMode === 'instant') {
      this.seekToBar(sec.startBar);
      if (!this.isPlaying) {
        this.onSectionEntered?.(sec, 'jump');
      }
      return;
    }

    const spb = this.getSixteenthsPerBar();
    const currBar = Math.floor(this.currentSixteenth / spb) + 1;
    this.pendingJumpSectionId = sec.id;
    this.pendingJumpTargetBar = sec.startBar;

    if (this.quantizeMode === '1bar') {
      this.pendingJumpAtBarBoundary = currBar + 1;
    } else if (this.quantizeMode === '2bars') {
      this.pendingJumpAtBarBoundary = currBar + 2;
    } else {
      const currSec = this.getSectionAtBar(currBar);
      this.pendingJumpAtBarBoundary = currSec
        ? currSec.startBar + currSec.lengthBars
        : currBar + 1;
    }
  }

  public cancelPendingJump() {
    this.pendingJumpSectionId = null;
    this.pendingJumpTargetBar = null;
    this.pendingJumpAtBarBoundary = 0;
  }

  private applyEqToChain(
    filters: BiquadFilterNode[],
    phaseNode: GainNode | null,
    eq: SixBandEqConfig
  ) {
    if (!this.ctx || filters.length === 0) return;
    const now = this.ctx.currentTime;
    const bypassed = eq.bypass;
    if (phaseNode) {
      phaseNode.gain.setTargetAtTime(eq.phaseInvert && !bypassed ? -1 : 1, now, 0.015);
    }
    eq.bands.forEach((band, idx) => {
      const f = filters[idx];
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
          const deEssCut = eq.deEsser && band.freq >= 5000 && band.freq <= 9500 ? -2.5 : 0;
          f.gain.setTargetAtTime(Math.max(-20, Math.min(20, band.gain + deEssCut)), now, 0.02);
        }
      }
    });
  }

  public setStemEq(stemId: string, eq: SixBandEqConfig) {
    this.stemEqConfigs.set(stemId, eq);
    const node = this.stemNodes.get(stemId);
    if (node) {
      this.applyEqToChain(node.eqFilters, node.eqPhase, eq);
    }
  }

  public setMasterEq(eq: SixBandEqConfig) {
    this.masterEqConfig = eq;
    this.applyEqToChain(this.masterEqFilters, this.masterEqPhase, eq);
  }

  public getRtaData(target: 'master' | string, out: Uint8Array<ArrayBuffer>): boolean {
    if (target === 'master') {
      if (!this.masterAnalyser) return false;
      this.masterAnalyser.getByteFrequencyData(out);
      return true;
    }
    const node = this.stemNodes.get(target);
    if (!node) return false;
    node.analyser.getByteFrequencyData(out);
    return true;
  }

  private getSixteenthsPerBar(barOverride?: number): number {
    if (!this.song) return 16;
    const meter =
      typeof barOverride === 'number'
        ? this.getMeterAtBar(barOverride)
        : {
            numerator: this.song.timeSignatureNumerator || 4,
            denominator: this.song.timeSignatureDenominator || 4,
          };
    const num = Math.max(1, meter.numerator || 4);
    const den = meter.denominator || 4;
    if (den === 8) return num * 2;
    if (den === 2) return num * 8;
    return num * 4;
  }

  private startCustomBuffersFromCurrentPosition() {
    if (!this.ctx || !this.song) return;
    const offsetBeats = this.currentSixteenth / 4;
    const offsetSeconds = offsetBeats * (60 / Math.max(40, this.song.originalBpm));
    this.restartCustomBuffersAtHardwareTime(this.nextNoteTime, offsetSeconds);
  }

  /**
   * Sample-accurate atomic stop + relaunch of ALL custom AudioBufferSourceNodes
   * at the exact same Web Audio hardware timestamp (`hardwareCtxTime`).
   * In Medley mode, dynamically swaps each stem's AudioBuffer from Song A to Song B
   * with an optional equal-power style crossfade while keeping Click and AUX buses intact.
   */
  private restartCustomBuffersAtHardwareTime(
    hardwareCtxTime: number,
    offsetSecondsFromZero: number,
    sectionOverride?: SongSection | null,
    segmentOverride?: MedleySegment | null
  ) {
    if (!this.ctx || !this.song) return;
    const spb = this.getSixteenthsPerBar();
    const currentBar = Math.floor(this.currentSixteenth / spb) + 1;
    const activeSec =
      sectionOverride ?? (this.song.isMedley ? this.getSectionAtBar(currentBar) : null);
    const activeSeg =
      segmentOverride ?? (this.song.isMedley ? this.resolveMedleySegmentAtBar(currentBar) : null);
    const isMedleySwap = Boolean(
      this.song.isMedley && (activeSeg || activeSec?.sourceStemMap || activeSec?.sourceSongId)
    );
    const xfadeSec = isMedleySwap
      ? Math.max(0.05, Math.min(6, activeSeg?.crossfadeSec ?? activeSec?.crossfadeSec ?? 0.6))
      : 0;

    const srcBpm =
      isMedleySwap && (activeSeg?.sourceBpm ?? activeSec?.sourceBpm)
        ? (activeSeg?.sourceBpm ?? activeSec?.sourceBpm)!
        : this.song.originalBpm;
    const effBpm = isMedleySwap ? this.getEffectiveBpmAtBar(currentBar) : this.song.bpm;
    const isUnityTempo = Math.abs(effBpm - srcBpm) < 0.05;
    const rate = isUnityTempo ? 1.0 : Math.max(0.5, Math.min(2, effBpm / srcBpm));

    const autoMatchKey = activeSeg?.autoMatchKey ?? activeSec?.medleyAutoMatchKey ?? false;
    const srcKey = activeSeg?.sourceKey ?? activeSec?.sourceKey;
    const keyShift =
      isMedleySwap && autoMatchKey ? keyDeltaSemitones(srcKey, this.song.originalKey) : 0;
    const totalDetuneCents = (this.song.transposeSemitones + keyShift) * 100;

    const safeStartTime = Math.max(this.ctx.currentTime + 0.004, hardwareCtxTime);
    let safeOffset = Math.max(0, offsetSecondsFromZero);

    if (isMedleySwap) {
      const segStartBar = activeSeg?.startBar ?? activeSec?.startBar ?? currentBar;
      const baseSrcOffset = activeSeg?.sourceStartTime ?? activeSec?.sourceStartOffsetSec ?? 0;
      const barsIntoSec = Math.max(0, currentBar - segStartBar);
      const barDurSec = this.getExactBarDurationSec(effBpm, currentBar);
      safeOffset = Math.max(0, baseSrcOffset + barsIntoSec * barDurSec * rate);
      this.activeMedleySegmentId = activeSeg?.id ?? activeSec?.id ?? null;
    }

    // Smoothly crossfade out previous segment's BufferSourceNodes (Song A -> Song B) without cutting Click
    const prevSources = Array.from(this.activeCustomSources.entries());
    const prevGains = new Map(this.activeCustomGains);
    this.activeCustomSources.clear();
    this.activeCustomGains.clear();

    for (const [stemId, prev] of prevSources) {
      const prevGain = prevGains.get(stemId);
      try {
        if (xfadeSec > 0.06 && prevGain) {
          prevGain.gain.cancelScheduledValues(safeStartTime);
          prevGain.gain.setValueAtTime(Math.max(0.0001, prevGain.gain.value), safeStartTime);
          prevGain.gain.linearRampToValueAtTime(0.0001, safeStartTime + xfadeSec);
          prev.stop(safeStartTime + xfadeSec + 0.04);
        } else if (xfadeSec > 0.06) {
          prev.stop(safeStartTime + xfadeSec);
        } else {
          prev.stop(safeStartTime);
        }
      } catch {
        // already stopped
      }
    }

    this.playbackAnchorCtxTime = safeStartTime;
    this.playbackAnchorOffsetSec = safeOffset;

    for (const stem of this.song.stems) {
      const buf = isMedleySwap
        ? this.resolveBufferForMedleyStem(stem, activeSeg, activeSec)
        : this.customBuffers.get(stem.id);
      const node = this.stemNodes.get(stem.id);
      if (!buf || !node) continue;
      if (safeOffset >= buf.duration) continue;

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(rate, safeStartTime);
      src.detune.setValueAtTime(totalDetuneCents, safeStartTime);

      const segGain = this.ctx.createGain();
      if (xfadeSec > 0.06 && stem.role !== 'click') {
        segGain.gain.setValueAtTime(0.0001, safeStartTime);
        segGain.gain.linearRampToValueAtTime(1.0, safeStartTime + xfadeSec);
      } else {
        segGain.gain.setValueAtTime(1.0, safeStartTime);
      }
      // Route straight through node.gain to preserve ALL AUX output routing, pan, mute/solo & VU meters
      src.connect(segGain);
      segGain.connect(node.gain);
      src.start(safeStartTime, safeOffset);
      this.activeCustomSources.set(stem.id, src);
      this.activeCustomGains.set(stem.id, segGain);
    }
  }

  private stopCustomSources() {
    for (const src of this.activeCustomSources.values()) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    for (const g of this.activeCustomGains.values()) {
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeCustomSources.clear();
    this.activeCustomGains.clear();
    this.activeMedleySegmentId = null;
  }

  private getEffectiveBpmAtBar(bar: number): number {
    if (!this.song) return 120;
    const map = this.song.tempoMap;
    if (!map || map.length === 0) return this.song.bpm;
    const bpmOffset = this.song.bpm - this.song.originalBpm;
    let activeBase = this.song.originalBpm;
    for (const pt of [...map].sort((a, b) => a.bar - b.bar)) {
      if (pt.bar <= bar) activeBase = pt.bpm;
    }
    return Math.max(50, Math.min(220, activeBase + bpmOffset));
  }

  private scheduler() {
    if (!this.ctx || !this.song || !this.isPlaying) return;

    const spbInit = this.getSixteenthsPerBar();
    const trimEndBar = Math.min(this.song.totalBars, this.song.trimEndBar || this.song.totalBars);

    while (this.nextNoteTime < this.ctx.currentTime + this.scheduleAheadSec) {
      this.scheduleStep(this.currentSixteenth, this.nextNoteTime);
      const currentBarForTempo = Math.floor(this.currentSixteenth / Math.max(1, spbInit)) + 1;
      const stepBpm = this.getEffectiveBpmAtBar(currentBarForTempo);
      const secPerBeat = 60.0 / Math.max(30, stepBpm);
      const secPerSixteenth = secPerBeat * 0.25;
      this.nextNoteTime += secPerSixteenth;
      this.currentSixteenth += 1;

      const spb = this.getSixteenthsPerBar(currentBarForTempo);
      const totalSixteenths = trimEndBar * spbInit;
      const isBarBoundary = this.currentSixteenth % spb === 0;
      const currentBarInt = Math.floor(this.currentSixteenth / spb) + 1;

      // Quantized jump check (1bar / 2bars / end-section) — sample-accurate at hardware bar time
      if (
        this.pendingJumpTargetBar !== null &&
        isBarBoundary &&
        currentBarInt >= this.pendingJumpAtBarBoundary
      ) {
        const targetSec = this.song.sections.find((s) => s.id === this.pendingJumpSectionId);
        const exactOffset = targetSec
          ? this.getSectionStartSeconds(targetSec)
          : this.getBarStartSeconds(this.pendingJumpTargetBar);
        this.currentSixteenth = (this.pendingJumpTargetBar - 1) * spb;
        this.pendingJumpSectionId = null;
        this.pendingJumpTargetBar = null;
        this.pendingJumpAtBarBoundary = 0;
        this.firedCueKeys.clear();
        this.firedAutoKeys.clear();
        this.firedSlideCueKeys.clear();
        if (targetSec) {
          this.lastEnteredSectionId = targetSec.id;
          const jumpSec = targetSec;
          window.setTimeout(() => this.onSectionEntered?.(jumpSec, 'jump'), 0);
        }
        this.restartCustomBuffersAtHardwareTime(this.nextNoteTime, exactOffset);
        continue;
      }

      // Loop active section check (1x or infinite) — sample-accurate restart at exact section.startTimeSec
      if (isBarBoundary && this.loopSectionId && this.loopMode !== 'off') {
        const loopSec = this.song.sections.find((s) => s.id === this.loopSectionId);
        if (loopSec) {
          const loopEndBar = loopSec.startBar + loopSec.lengthBars;
          if (currentBarInt >= loopEndBar) {
            if (this.loopMode === 'once') {
              this.loopRemainingRepeats -= 1;
              if (this.loopRemainingRepeats <= 0) {
                this.loopSectionId = null;
                this.loopMode = 'off';
              }
            }
            const exactLoopStartSec = this.getSectionStartSeconds(loopSec);
            this.currentSixteenth = (loopSec.startBar - 1) * spb;
            this.firedCueKeys.clear();
            this.firedCustomCueKeys.clear();
            this.firedSlideCueKeys.clear();
            this.lastEnteredSectionId = loopSec.id;
            const repeatSec = loopSec;
            window.setTimeout(() => this.onSectionEntered?.(repeatSec, 'loop'), 0);
            this.restartCustomBuffersAtHardwareTime(this.nextNoteTime, exactLoopStartSec);
            continue;
          }
        }
      }

      // Song end (respecting trimEndBar) — keep metronome looping continuously in Vamp/Espontáneo mode
      if (this.currentSixteenth >= totalSixteenths) {
        if (this.vampMode) {
          const vampLoopStartBar = Math.max(1, this.song.trimStartBar ?? 1);
          this.currentSixteenth = (vampLoopStartBar - 1) * spb;
          continue;
        }
        const startBar = Math.max(1, this.song.trimStartBar ?? 1);
        this.currentSixteenth = (startBar - 1) * spb;
        this.pause();
        if (this.onSongFinished) {
          window.setTimeout(() => this.onSongFinished?.(), 10);
        }
        return;
      }
    }
  }

  private getSectionAtBar(bar: number): SongSection | null {
    if (!this.song) return null;
    for (const s of this.song.sections) {
      if (bar >= s.startBar && bar < s.startBar + s.lengthBars) {
        return s;
      }
    }
    return this.song.sections[this.song.sections.length - 1] ?? null;
  }

  private scheduleStep(stepIndex: number, time: number) {
    if (!this.ctx || !this.song) return;
    const baseSpb = this.getSixteenthsPerBar();
    const roughBar = Math.floor(stepIndex / Math.max(1, baseSpb)) + 1;
    const barMeter = this.getMeterAtBar(roughBar);
    const spb = this.getSixteenthsPerBar(roughBar);
    const bar = Math.floor(stepIndex / Math.max(1, spb)) + 1;
    const stepInBar = stepIndex % Math.max(1, spb);
    const isCompoundEight =
      barMeter.denominator === 8 &&
      (barMeter.numerator === 6 || barMeter.numerator === 9 || barMeter.numerator === 12);
    const beatStepSize = isCompoundEight ? 6 : 4;
    const beat = Math.floor(stepInBar / beatStepSize) + 1;
    const subStep = stepInBar % beatStepSize;
    const beatsInBar = Math.max(1, this.getBeatsPerBar(barMeter.numerator, barMeter.denominator));
    const effectiveBpm = this.getEffectiveBpmAtBar(bar);
    const secPerBeat = 60.0 / Math.max(30, effectiveBpm);
    const secPerSixteenth = secPerBeat * 0.25;

    const section = this.getSectionAtBar(bar);
    const sectionLabel = (section?.label ?? '').toLowerCase();
    const isIntro = sectionLabel.includes('intro');
    const isOutro = sectionLabel.includes('final') || sectionLabel.includes('outro');
    const isVerse = sectionLabel.includes('verso');
    const isChorus = sectionLabel.includes('coro');
    const isBridge = sectionLabel.includes('puente');

    const energy = isChorus ? 1.0 : isBridge ? 0.85 : isVerse ? 0.65 : isIntro ? 0.38 : isOutro ? 0.45 : 0.8;

    const prog = this.song.chordProgression;
    const chord = prog[(bar - 1) % prog.length];
    const transposedRoot = chord.rootMidi + this.song.transposeSemitones;

    if (subStep === 0) {
      const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
      if (this.onBeatPulse) {
        window.setTimeout(() => this.onBeatPulse?.(beat, beat === 1), delayMs);
      }
      // FreeStyler DMX Tap Tempo Sync (code=109, arg=0) on every quarter beat (non-blocking)
      if (this.freeStylerConfig?.enabled && this.freeStylerConfig.sendTapTempo) {
        const fsCfg = this.freeStylerConfig;
        window.setTimeout(() => {
          void sendFreeStylerTapBeat(fsCfg);
        }, delayMs);
      }
    }

    // Section boundary crossing trigger (Medley AudioBuffer swap + FreeStyler DMX + ProPresenter + OBS + Auto Pad)
    if (section && stepInBar === 0 && section.id !== this.lastEnteredSectionId && bar === section.startBar) {
      const prevSectionId = this.lastEnteredSectionId;
      this.lastEnteredSectionId = section.id;
      if (this.song.isMedley) {
        const seg = this.resolveMedleySegmentAtBar(bar);
        if (prevSectionId !== null && (seg || section.sourceStemMap || section.sourceSongId)) {
          const srcOffset = seg?.sourceStartTime ?? section.sourceStartOffsetSec ?? 0;
          this.restartCustomBuffersAtHardwareTime(time, srcOffset, section, seg);
        }
      }
      const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
      const secSnapshot = section;
      window.setTimeout(() => this.onSectionEntered?.(secSnapshot, 'playback'), delayMs);
    }

    // Safety check for Medley segment transitions inside exact endTime/startBar boundaries
    if (this.song.isMedley && this.song.medleySegments && this.song.medleySegments.length > 0 && stepInBar === 0) {
      const segAtBar = this.resolveMedleySegmentAtBar(bar);
      if (segAtBar && segAtBar.id !== this.activeMedleySegmentId && bar === segAtBar.startBar) {
        const secForSeg = this.song.sections.find((s) => s.id === segAtBar.sectionId) ?? section;
        this.restartCustomBuffersAtHardwareTime(time, segAtBar.sourceStartTime, secForSeg, segAtBar);
      }
    }

    // Trigger timeline MIDI / DMX cues
    for (const cue of this.song.cues) {
      if (cue.bar === bar && cue.beat === beat && subStep === 0) {
        const key = `${cue.id}-${bar}`;
        if (!this.firedCueKeys.has(key)) {
          this.firedCueKeys.add(key);
          this.lastTriggeredCue = cue;
          if (this.onCueTriggered) {
            const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
            window.setTimeout(() => this.onCueTriggered?.(cue), delayMs);
          }
        }
      }
    }

    // Trigger timeline ProPresenter Slide Cues
    for (const sc of this.song.slideCues ?? []) {
      if (sc.bar === bar && stepInBar === 0) {
        const key = `${sc.id}-${bar}`;
        if (!this.firedSlideCueKeys.has(key)) {
          this.firedSlideCueKeys.add(key);
          if (this.onSlideCueTriggered) {
            const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
            window.setTimeout(() => this.onSlideCueTriggered?.(sc), delayMs);
          }
        }
      }
    }

    // Trigger timeline automations (volume ramps & pad toggles/key changes)
    for (const ev of this.song.automations ?? []) {
      if (ev.bar === bar && stepInBar === 0) {
        const key = `${ev.id}-${bar}`;
        if (!this.firedAutoKeys.has(key)) {
          this.firedAutoKeys.add(key);
          if (ev.targetType === 'stem_volume' && ev.stemId && typeof ev.valueNumber === 'number') {
            const node = this.stemNodes.get(ev.stemId);
            if (node) {
              const rampSec = Math.max(0.05, ev.durationBars * beatsInBar * secPerBeat);
              node.gain.gain.linearRampToValueAtTime(ev.valueNumber, time + rampSec);
            }
          }
          if (this.onAutomationTriggered) {
            const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
            window.setTimeout(() => this.onAutomationTriggered?.(ev), delayMs);
          }
        }
      }
    }

    // Trigger Custom Band Cues (TTS spoken cues 1 bar ahead by default)
    for (const cc of this.song.customCues ?? []) {
      const targetBar = Math.max(1, cc.bar + (cc.triggerOffsetBars ?? -1));
      if (targetBar === bar && stepInBar === 0) {
        const key = `${cc.id}-${bar}`;
        if (!this.firedCustomCueKeys.has(key)) {
          this.firedCustomCueKeys.add(key);
          if (this.onCustomCueTriggered) {
            const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
            window.setTimeout(() => this.onCustomCueTriggered?.(cc), delayMs);
          }
        }
      }
    }

    for (const stem of this.song.stems) {
      // Skip synth fallback if stem has a real decoded AudioBuffer (directly or via active Medley segment)
      if (this.customBuffers.has(stem.id)) continue;
      if (this.song.isMedley && this.activeCustomSources.has(stem.id)) continue;
      const node = this.stemNodes.get(stem.id);
      if (!node) continue;

      switch (stem.role) {
        case 'click': {
          if (subStep === 0) {
            const isDown = this.clickAccentEnabled && beat === 1;
            this.playClick(node.gain, time, isDown, false, 1);
          } else if (subStep === 2) {
            const gain8 =
              this.clickSub18Volume > 0
                ? this.clickSub18Volume
                : this.clickSubdivision === '1/8' || this.clickSubdivision === '1/16'
                  ? 0.55
                  : 0;
            if (gain8 > 0.01) {
              this.playClick(node.gain, time, false, true, gain8);
            }
          } else {
            const gain16 =
              this.clickSub16Volume > 0
                ? this.clickSub16Volume
                : this.clickSubdivision === '1/16'
                  ? 0.42
                  : 0;
            if (gain16 > 0.01) {
              this.playClick(node.gain, time, false, true, gain16);
            }
          }
          break;
        }
        case 'guide':
          if (section && bar === section.startBar && beat === 1 && subStep === 0) {
            this.playGuideCue(node.gain, time, true);
          } else if (section && bar === section.startBar + section.lengthBars - 1 && beat === 4 && subStep === 0) {
            this.playGuideCue(node.gain, time, false);
          }
          break;
        case 'drums':
          this.playDrumsStep(node.gain, time, stepInBar, subStep, energy, isIntro, isOutro);
          break;
        case 'bass':
          this.playBassStep(node.gain, time, stepInBar, transposedRoot, energy, secPerSixteenth);
          break;
        case 'pads':
          if (stepInBar === 0) {
            this.playPadChord(node.gain, time, transposedRoot, chord.intervals, secPerBeat * beatsInBar, energy);
          }
          break;
        case 'keys':
          this.playKeysStep(node.gain, time, stepInBar, transposedRoot, chord.intervals, energy, secPerBeat);
          break;
        case 'guitar':
          this.playGuitarStep(node.gain, time, stepInBar, transposedRoot, chord.intervals, energy, secPerSixteenth);
          break;
        case 'synth':
          this.playSynthArpStep(node.gain, time, stepInBar, transposedRoot, chord.intervals, energy, secPerSixteenth);
          break;
        case 'vocals':
          if (stepInBar === 0 && (isChorus || isBridge)) {
            this.playVocalHarmonyPad(node.gain, time, transposedRoot, chord.intervals, secPerBeat * beatsInBar, energy);
          }
          break;
        case 'fx':
          if (section && bar === section.startBar + section.lengthBars - 1 && stepInBar === 0) {
            this.playFxRiser(node.gain, time, secPerBeat * beatsInBar, energy);
          }
          break;
      }
    }
  }

  private playClick(
    dest: AudioNode,
    time: number,
    accent: boolean,
    isSub: boolean,
    gainScale = 1
  ) {
    if (!this.ctx) return;
    const style = this.clickSoundStyle;

    if (style === 'beep') {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(accent ? 1760 : isSub ? 880 : 1175, time);
      const peak = (accent ? 0.42 : isSub ? 0.2 : 0.28) * gainScale;
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(Math.max(0.0002, peak), time + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
      osc.connect(env);
      env.connect(dest);
      osc.start(time);
      osc.stop(time + 0.065);
      return;
    }

    if (style === 'woodblock') {
      const osc = this.ctx.createOscillator();
      const bp = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      osc.type = 'triangle';
      const freq = accent ? 1180 : isSub ? 760 : 920;
      osc.frequency.setValueAtTime(freq, time);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, time + 0.045);
      bp.type = 'bandpass';
      bp.frequency.value = freq * 1.1;
      bp.Q.value = 3.2;
      const peak = (accent ? 0.85 : isSub ? 0.42 : 0.58) * gainScale;
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(Math.max(0.0002, peak), time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
      osc.connect(bp);
      bp.connect(env);
      env.connect(dest);
      osc.start(time);
      osc.stop(time + 0.065);
      return;
    }

    if (style === 'cowbell') {
      const freqs = accent ? [587, 845] : [540, 800];
      const env = this.ctx.createGain();
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = accent ? 1050 : 920;
      bp.Q.value = 2.1;
      const peak = (accent ? 0.42 : isSub ? 0.16 : 0.28) * gainScale;
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(Math.max(0.0002, peak), time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
      bp.connect(env);
      env.connect(dest);
      freqs.forEach((f) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(f, time);
        osc.connect(bp);
        osc.start(time);
        osc.stop(time + 0.1);
      });
      return;
    }

    if (style === 'electronic') {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'square';
      const startFreq = accent ? 2200 : isSub ? 1100 : 1500;
      osc.frequency.setValueAtTime(startFreq, time);
      osc.frequency.exponentialRampToValueAtTime(320, time + 0.018);
      const peak = (accent ? 0.34 : isSub ? 0.15 : 0.22) * gainScale;
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(Math.max(0.0002, peak), time + 0.001);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.025);
      osc.connect(env);
      env.connect(dest);
      osc.start(time);
      osc.stop(time + 0.032);
      return;
    }

    // Default: 'rim' (crisp Ableton/Playback wooden rimshot)
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    const startFreq = accent ? 1620 : isSub ? 780 : 1080;
    const endFreq = accent ? 820 : isSub ? 460 : 620;
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(endFreq, time + 0.028);

    const peak = (accent ? 0.56 : isSub ? 0.28 : 0.34) * gainScale;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, peak), time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.044);

    osc.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  private playGuideCue(dest: AudioNode, time: number, sectionStart: boolean) {
    if (!this.ctx) return;
    const notes = sectionStart ? [880, 1174.66] : [659.25];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      const t = time + idx * 0.085;
      osc.frequency.setValueAtTime(freq, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.22, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(env);
      env.connect(dest);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  private playDrumsStep(dest: AudioNode, time: number, stepInBar: number, subStep: number, energy: number, isIntro: boolean, isOutro: boolean) {
    if (!this.ctx || !this.noiseBuffer) return;
    const kickHit =
      stepInBar === 0 ||
      (energy >= 0.7 && stepInBar === 8) ||
      (energy >= 0.85 && (stepInBar === 4 || stepInBar === 12)) ||
      (energy >= 0.6 && !isIntro && stepInBar === 10);

    if (kickHit && !(isIntro && stepInBar > 0)) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(0.65 * Math.max(0.45, energy), time + 0.004);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
      osc.connect(env);
      env.connect(dest);
      osc.start(time);
      osc.stop(time + 0.24);
    }

    if (!isIntro && !isOutro && (stepInBar === 4 || stepInBar === 12)) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1850;
      filter.Q.value = 0.8;
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.32 * energy, time);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
      noise.connect(filter);
      filter.connect(env);
      env.connect(dest);
      noise.start(time);
      noise.stop(time + 0.18);
    }

    if (!isIntro && subStep % 2 === 0 && (energy >= 0.6 || stepInBar % 4 === 0)) {
      const hat = this.ctx.createBufferSource();
      hat.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      const env = this.ctx.createGain();
      env.gain.setValueAtTime((subStep === 0 ? 0.11 : 0.065) * energy, time);
      env.gain.exponentialRampToValueAtTime(0.001, time + (energy > 0.85 ? 0.065 : 0.04));
      hat.connect(hp);
      hp.connect(env);
      env.connect(dest);
      hat.start(time);
      hat.stop(time + 0.075);
    }
  }

  private playBassStep(dest: AudioNode, time: number, stepInBar: number, rootMidi: number, energy: number, secPerSixteenth: number) {
    if (!this.ctx) return;
    const hit = stepInBar === 0 || (energy >= 0.6 && stepInBar === 8) || (energy >= 0.85 && (stepInBar === 4 || stepInBar === 6 || stepInBar === 12 || stepInBar === 14));
    if (!hit) return;

    const note = rootMidi - 12 + (stepInBar === 14 ? 7 : 0);
    const freq = midiToFreq(note);
    const osc = this.ctx.createOscillator();
    const oscSub = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280 + energy * 240, time);
    filter.frequency.exponentialRampToValueAtTime(140, time + secPerSixteenth * 3);

    const dur = energy >= 0.85 ? secPerSixteenth * 1.9 : secPerSixteenth * 6.5;
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.28 * Math.max(0.5, energy), time + 0.01);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    oscSub.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    oscSub.start(time);
    osc.stop(time + dur + 0.02);
    oscSub.stop(time + dur + 0.02);
  }

  private playPadChord(dest: AudioNode, time: number, rootMidi: number, intervals: number[], barDuration: number, energy: number) {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520 + energy * 900, time);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.11 + energy * 0.06, time + 0.25);
    env.gain.setValueAtTime(0.1 + energy * 0.05, time + barDuration * 0.72);
    env.gain.exponentialRampToValueAtTime(0.001, time + barDuration + 0.08);
    filter.connect(env);
    env.connect(dest);
    intervals.forEach((iv, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(rootMidi + 12 + iv), time);
      osc.detune.setValueAtTime((i - 1.5) * 6, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + barDuration + 0.12);
    });
  }

  private playKeysStep(dest: AudioNode, time: number, stepInBar: number, rootMidi: number, intervals: number[], energy: number, secPerBeat: number) {
    if (!this.ctx) return;
    const hit = stepInBar === 0 || (energy >= 0.65 && stepInBar === 6) || (energy >= 0.8 && stepInBar === 12);
    if (!hit) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.14 * Math.max(0.55, energy), time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, time + secPerBeat * 1.1);
    filter.connect(env);
    env.connect(dest);
    intervals.slice(0, 3).forEach((iv) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(rootMidi + 12 + iv), time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + secPerBeat * 1.15);
    });
  }

  private playGuitarStep(dest: AudioNode, time: number, stepInBar: number, rootMidi: number, intervals: number[], energy: number, secPerSixteenth: number) {
    if (!this.ctx || energy < 0.6 || stepInBar % 2 !== 0) return;
    const noteMidi = rootMidi + 24 + intervals[(stepInBar / 2) % intervals.length];
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(noteMidi), time);
    filter.type = 'bandpass';
    filter.frequency.value = 1650;
    filter.Q.value = 2.0;
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.075 * energy, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, time + secPerSixteenth * 2.2);
    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + secPerSixteenth * 2.4);
  }

  private playSynthArpStep(dest: AudioNode, time: number, stepInBar: number, rootMidi: number, intervals: number[], energy: number, secPerSixteenth: number) {
    if (!this.ctx || energy < 0.5 || (stepInBar % 2 !== 0 && energy < 0.85)) return;
    const pattern = [0, 1, 2, 1, 2, 0, 1, 2];
    const idx = pattern[stepInBar % pattern.length] % intervals.length;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(midiToFreq(rootMidi + 24 + intervals[idx]), time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200 * energy, time);
    filter.frequency.exponentialRampToValueAtTime(420, time + secPerSixteenth * 1.4);
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.055 * energy, time + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, time + secPerSixteenth * 1.6);
    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + secPerSixteenth * 1.8);
  }

  private playVocalHarmonyPad(dest: AudioNode, time: number, rootMidi: number, intervals: number[], barDuration: number, energy: number) {
    if (!this.ctx) return;
    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = 980;
    formant.Q.value = 1.6;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.09 * energy, time + 0.18);
    env.gain.exponentialRampToValueAtTime(0.001, time + barDuration * 0.92);
    formant.connect(env);
    env.connect(dest);
    intervals.slice(0, 3).forEach((iv) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(rootMidi + 12 + iv), time);
      osc.connect(formant);
      osc.start(time);
      osc.stop(time + barDuration);
    });
  }

  private playFxRiser(dest: AudioNode, time: number, barDuration: number, energy: number) {
    if (!this.ctx || !this.noiseBuffer) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, time);
    filter.frequency.exponentialRampToValueAtTime(3400, time + barDuration);
    filter.Q.value = 3.0;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.11 * Math.max(0.6, energy), time + barDuration * 0.95);
    env.gain.exponentialRampToValueAtTime(0.001, time + barDuration + 0.08);
    noise.connect(filter);
    filter.connect(env);
    env.connect(dest);
    noise.start(time);
    noise.stop(time + barDuration + 0.1);
  }

  private readAnalyserMeter(
    analyser: AnalyserNode,
    buf: Float32Array,
    id: string,
    prevHold: number,
    lastPeakTime: number,
    prevClipped: boolean,
    nowMs: number
  ): { reading: MeterReading; peakHold: number; lastPeakTime: number; clipped: boolean } {
    analyser.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const sample = Math.abs(buf[i]);
      sumSq += sample * sample;
      if (sample > peak) peak = sample;
    }
    const rmsRaw = Math.sqrt(sumSq / buf.length);
    const toDbfs = (lin: number) =>
      lin <= 0.001 ? DB_FLOOR : Math.max(DB_FLOOR, Math.min(6, 20 * Math.log10(lin)));
    const dbToNorm = (db: number) =>
      Math.max(0, Math.min(1, (Math.max(DB_FLOOR, Math.min(0, db)) - DB_FLOOR) / -DB_FLOOR));

    const rmsDbRaw = toDbfs(rmsRaw);
    const peakDbRaw = toDbfs(peak);
    const rmsScaled = dbToNorm(rmsDbRaw);
    const peakScaled = dbToNorm(peakDbRaw);

    const prevRms = this.smoothRms[id] ?? 0;
    const prevPk = this.smoothPeak[id] ?? 0;
    const rms = rmsScaled > prevRms ? rmsScaled : prevRms * 0.85 + rmsScaled * 0.15;
    const pk = peakScaled > prevPk ? peakScaled : prevPk * 0.88 + peakScaled * 0.12;
    this.smoothRms[id] = rms;
    this.smoothPeak[id] = pk;

    const holdMs = Math.max(0, this.meterPeakHoldMs);
    let peakHold = prevHold;
    let nextPeakTime = lastPeakTime;
    if (pk >= peakHold) {
      peakHold = pk;
      nextPeakTime = nowMs;
    } else if (holdMs > 0 && nowMs - nextPeakTime > holdMs) {
      peakHold = Math.max(pk, peakHold * 0.94);
    }

    const rmsDb = DB_FLOOR + rms * -DB_FLOOR;
    const peakDb = peakDbRaw;
    const peakHoldDb = DB_FLOOR + peakHold * -DB_FLOOR;
    const isClipped = prevClipped || peak >= 0.99;

    return {
      reading: {
        rms,
        peak: pk,
        peakHold,
        rmsDb,
        peakDb,
        peakHoldDb,
        clipped: isClipped,
      },
      peakHold,
      lastPeakTime: nextPeakTime,
      clipped: isClipped,
    };
  }

  public getSnapshot(): EngineTickSnapshot {
    if (this.isNativeDesktop() && this.nativeTelemetry) {
      const nt = this.nativeTelemetry;
      const busMeters: Record<BusGroupId, MeterReading> = {
        guides: { ...EMPTY_METER },
        drums: { ...EMPTY_METER },
        bass: { ...EMPTY_METER },
        guitars: { ...EMPTY_METER },
        keys: { ...EMPTY_METER },
        vocals: { ...EMPTY_METER },
      };
      const meters: Record<string, MeterReading> = { ...nt.stemMeters };
      if (this.song) {
        for (const stem of this.song.stems) {
          const reading = meters[stem.id] ?? { ...EMPTY_METER };
          meters[stem.id] = reading;
          const bm = busMeters[stem.busGroupId];
          if (bm) {
            bm.rms = Math.max(bm.rms, reading.rms);
            bm.peak = Math.max(bm.peak, reading.peak);
            bm.peakHold = Math.max(bm.peakHold, reading.peakHold);
            bm.rmsDb = Math.max(bm.rmsDb ?? DB_FLOOR, reading.rmsDb ?? DB_FLOOR);
            bm.peakDb = Math.max(bm.peakDb ?? DB_FLOOR, reading.peakDb ?? DB_FLOOR);
            bm.peakHoldDb = Math.max(bm.peakHoldDb ?? DB_FLOOR, reading.peakHoldDb ?? DB_FLOOR);
            bm.clipped = bm.clipped || reading.clipped;
          }
        }
      }
      const totalBars = this.song?.totalBars ?? 32;
      const secPerBeat = 60 / Math.max(30, this.song?.originalBpm ?? nt.bpm ?? 120);
      const beatsPerBar = this.getBeatsPerBar(nt.meterNumerator || 4, nt.meterDenominator || 4);
      const gridTotalSec = totalBars * beatsPerBar * secPerBeat;
      const totalSeconds =
        this.loadedTrackDurationSec > 0
          ? this.loadedTrackDurationSec
          : this.song?.durationSec && this.song.durationSec > 0
            ? this.song.durationSec
            : gridTotalSec;
      const displayBar = Math.min(totalBars, Math.max(1, nt.displayBar || 1));
      const activeSection = this.getSectionAtBar(displayBar);
      const fadeOutRemainingSec =
        this.fadeOutEndTimeMs !== null
          ? Math.max(0, (this.fadeOutEndTimeMs - performance.now()) / 1000)
          : 0;
      return {
        isPlaying: nt.isPlaying,
        currentBar: nt.currentBar,
        displayBar,
        displayBeat: nt.displayBeat,
        beatProgress: nt.beatProgress,
        elapsedSeconds: nt.elapsedSeconds,
        totalSeconds,
        activeSectionId: activeSection?.id ?? null,
        pendingJumpSectionId: this.pendingJumpSectionId,
        pendingJumpBarsLeft:
          this.pendingJumpTargetBar !== null
            ? Math.max(0, this.pendingJumpAtBarBoundary - nt.currentBar)
            : 0,
        loopSectionId: this.loopSectionId,
        loopMode: this.loopMode,
        meters,
        busMeters,
        masterMeter: nt.masterMeter,
        masterPeakL: nt.masterPeakL ?? nt.masterMeter.peak,
        masterPeakR: nt.masterPeakR ?? nt.masterMeter.peak,
        lastTriggeredCue: this.lastTriggeredCue,
        fadeOutRemainingSec,
        effectiveBpm: nt.bpm || this.getEffectiveBpmAtBar(displayBar),
      };
    }

    const nowMs = performance.now();
    const meters: Record<string, MeterReading> = {};
    const busMeters: Record<BusGroupId, MeterReading> = {
      guides: { ...EMPTY_METER },
      drums: { ...EMPTY_METER },
      bass: { ...EMPTY_METER },
      guitars: { ...EMPTY_METER },
      keys: { ...EMPTY_METER },
      vocals: { ...EMPTY_METER },
    };

    if (this.song) {
      for (const stem of this.song.stems) {
        const node = this.stemNodes.get(stem.id);
        if (!node) {
          meters[stem.id] = { ...EMPTY_METER };
          continue;
        }
        const res = this.readAnalyserMeter(
          node.analyser,
          node.meterBuf,
          stem.id,
          node.peakHold,
          node.lastPeakTime,
          node.clipped,
          nowMs
        );
        node.peakHold = res.peakHold;
        node.lastPeakTime = res.lastPeakTime;
        node.clipped = res.clipped;
        meters[stem.id] = res.reading;

        const bm = busMeters[stem.busGroupId];
        if (bm) {
          bm.rms = Math.max(bm.rms, res.reading.rms);
          bm.peak = Math.max(bm.peak, res.reading.peak);
          bm.peakHold = Math.max(bm.peakHold, res.reading.peakHold);
          bm.clipped = bm.clipped || res.reading.clipped;
        }
      }
    }

    let masterMeter: MeterReading = { ...EMPTY_METER };
    if (this.masterAnalyser) {
      const mRes = this.readAnalyserMeter(
        this.masterAnalyser,
        this.masterMeterBuf,
        '__master__',
        this.masterPeakHold,
        this.masterLastPeakTime,
        this.masterClipped,
        nowMs
      );
      this.masterPeakHold = mRes.peakHold;
      this.masterLastPeakTime = mRes.lastPeakTime;
      this.masterClipped = mRes.clipped;
      masterMeter = mRes.reading;
    }

    const readLinearPeak = (analyser: AnalyserNode | null, buf: Float32Array): number => {
      if (!analyser) return 0;
      analyser.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>);
      let max = 0;
      for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > max) max = a;
      }
      return Math.min(1, max);
    };
    const masterPeakL = Math.max(readLinearPeak(this.masterAnalyserL, this.masterBufL), masterMeter.peak * 0.94);
    const masterPeakR = Math.max(readLinearPeak(this.masterAnalyserR, this.masterBufR), masterMeter.peak * 0.9);

    const spb = this.getSixteenthsPerBar();
    const num = this.song?.timeSignatureNumerator ?? 4;
    const totalBars = this.song?.totalBars ?? 32;
    const currentBarFloat = 1 + this.currentSixteenth / spb;
    const displayBar = Math.min(totalBars, Math.floor(this.currentSixteenth / spb) + 1);
    const stepInBar = this.currentSixteenth % spb;
    const displayBeat = Math.floor(stepInBar / 4) + 1;
    const beatProgress = (stepInBar % 4) / 4;
    const effectiveBpm = this.getEffectiveBpmAtBar(displayBar);
    const secPerBeat = 60 / Math.max(40, this.song?.originalBpm ?? effectiveBpm);
    const elapsedFromGrid = (this.currentSixteenth / 4) * secPerBeat;
    const isUnityPlaying =
      this.isPlaying &&
      this.ctx &&
      this.song &&
      Math.abs(this.song.bpm - this.song.originalBpm) < 0.05 &&
      this.activeCustomSources.size > 0;
    const elapsedSeconds = isUnityPlaying
      ? Math.max(0, this.playbackAnchorOffsetSec + (this.ctx!.currentTime - this.playbackAnchorCtxTime))
      : elapsedFromGrid;
    const gridTotalSec = totalBars * num * secPerBeat;
    const totalSeconds =
      this.loadedTrackDurationSec > 0
        ? this.loadedTrackDurationSec
        : this.song?.durationSec && this.song.durationSec > 0
          ? this.song.durationSec
          : gridTotalSec;
    const activeSection = this.getSectionAtBar(displayBar);
    const pendingBarsLeft =
      this.pendingJumpTargetBar !== null
        ? Math.max(0, this.pendingJumpAtBarBoundary - currentBarFloat)
        : 0;
    const fadeOutRemainingSec =
      this.fadeOutEndTimeMs !== null
        ? Math.max(0, (this.fadeOutEndTimeMs - performance.now()) / 1000)
        : 0;

    return {
      isPlaying: this.isPlaying,
      currentBar: currentBarFloat,
      displayBar,
      displayBeat,
      beatProgress,
      elapsedSeconds,
      totalSeconds,
      activeSectionId: activeSection?.id ?? null,
      pendingJumpSectionId: this.pendingJumpSectionId,
      pendingJumpBarsLeft: pendingBarsLeft,
      loopSectionId: this.loopSectionId,
      loopMode: this.loopMode,
      meters,
      busMeters,
      masterMeter,
      masterPeakL,
      masterPeakR,
      lastTriggeredCue: this.lastTriggeredCue,
      fadeOutRemainingSec,
      effectiveBpm,
    };
  }
}

export function extractBufferPeaks(buffer: AudioBuffer, bars = 280): number[] {
  const ch0 = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(ch0.length / bars));
  const peaks: number[] = [];
  for (let i = 0; i < bars; i++) {
    let max = 0;
    const start = i * blockSize;
    const end = Math.min(ch0.length, start + blockSize);
    for (let j = start; j < end; j += 4) {
      const val = Math.abs(ch0[j]);
      if (val > max) max = val;
    }
    peaks.push(Math.min(1, max));
  }
  return peaks;
}

export function generateStemWaveformPeaks(
  song: Song,
  role: StemRole,
  samples = 280
): number[] {
  const peaks: number[] = [];
  const roleSeed: Record<StemRole, number> = {
    click: 1, guide: 2, drums: 3, bass: 4, pads: 5, keys: 6, guitar: 7, synth: 8, vocals: 9, fx: 10,
  };
  const seed = roleSeed[role] ?? 5;

  for (let i = 0; i < samples; i++) {
    const progress = i / samples;
    const bar = 1 + progress * song.totalBars;
    const sec =
      song.sections.find((s) => bar >= s.startBar && bar < s.startBar + s.lengthBars) ??
      song.sections[0];
    const lbl = (sec?.label ?? '').toLowerCase();

    let env = 0.72;
    if (lbl.includes('intro')) env = 0.36;
    else if (lbl.includes('verso')) env = 0.62;
    else if (lbl.includes('coro')) env = 0.96;
    else if (lbl.includes('puente')) env = 0.82;
    else if (lbl.includes('final') || lbl.includes('outro')) env = 0.44;

    const pseudo = Math.abs(Math.sin(i * (0.47 * seed) + song.originalBpm * 0.13));
    let amp = 0.2;
    if (role === 'click') amp = i % 4 === 0 ? 0.88 : 0.08;
    else if (role === 'guide') amp = Math.abs(bar - (sec?.startBar ?? 1)) < 0.8 ? 0.82 : 0.04;
    else if (role === 'drums') amp = env * (i % 3 === 0 ? 1.0 : 0.38) * (0.65 + 0.35 * pseudo);
    else if (role === 'pads') amp = Math.max(0.28, env * (0.72 + 0.22 * pseudo));
    else if (role === 'guitar' && lbl.includes('intro')) amp = 0.06;
    else amp = env * (0.35 + 0.6 * pseudo);

    peaks.push(Math.min(1, Math.max(0.03, amp)));
  }

  return peaks;
}

export const audioEngine = new MultitrackAudioEngine();
