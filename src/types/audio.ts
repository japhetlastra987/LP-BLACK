export type WorkspaceView =
  | 'escenario'
  | 'libreria'
  | 'medleys'
  | 'mezclador'
  | 'eq'
  | 'sync'
  | 'midi'
  | 'arquitectura';

export type EqBandId = 'hpf' | 'b1' | 'b2' | 'b3' | 'b4' | 'lpf';

export interface EqBandConfig {
  id: EqBandId;
  label: string;
  type: 'highpass' | 'peaking' | 'lowpass';
  freq: number; // 20..22000 Hz
  gain: number; // -20..+20 dB (0 for HPF/LPF)
  q: number; // 0.3..15
  enabled: boolean;
  color: string;
}

export interface SixBandEqConfig {
  bands: EqBandConfig[];
  bypass: boolean;
  phaseInvert: boolean;
  deEsser: boolean;
  presetName?: string;
}

export interface BusGroupConfig {
  id: BusGroupId | string;
  label: string;
  shortLabel: string;
  color: string;
  outputBusId: OutputBusId;
}

export interface TimeSignatureOption {
  numerator: number;
  denominator: number;
  label: string;
  group: 'Simple' | 'Compuesto' | 'Irregular';
}

export const TIME_SIGNATURE_OPTIONS: TimeSignatureOption[] = [
  { numerator: 4, denominator: 4, label: '4/4', group: 'Simple' },
  { numerator: 3, denominator: 4, label: '3/4', group: 'Simple' },
  { numerator: 2, denominator: 4, label: '2/4', group: 'Simple' },
  { numerator: 2, denominator: 2, label: '2/2', group: 'Simple' },
  { numerator: 6, denominator: 4, label: '6/4', group: 'Simple' },
  { numerator: 6, denominator: 8, label: '6/8', group: 'Compuesto' },
  { numerator: 9, denominator: 8, label: '9/8', group: 'Compuesto' },
  { numerator: 12, denominator: 8, label: '12/8', group: 'Compuesto' },
  { numerator: 3, denominator: 8, label: '3/8', group: 'Compuesto' },
  { numerator: 5, denominator: 4, label: '5/4', group: 'Irregular' },
  { numerator: 7, denominator: 4, label: '7/4', group: 'Irregular' },
  { numerator: 5, denominator: 8, label: '5/8', group: 'Irregular' },
  { numerator: 7, denominator: 8, label: '7/8', group: 'Irregular' },
];

export type OutputChannelCount = 2 | 4 | 6 | 8 | 12 | 16 | 18 | 32;

export type ClickSoundStyle = 'rim' | 'woodblock' | 'beep' | 'cowbell' | 'electronic';

export type AppTheme =
  | 'auto'
  | 'dark'
  | 'light'
  | 'contrast'
  | 'midnight'
  | 'amber'
  | 'rustic'
  | 'neon'
  | 'nordic'
  | 'vintage'
  | 'emerald';

export type SyncRole = 'standalone' | 'master' | 'receiver';

export type AppMode = 'ensayo' | 'vivo';

export type StageSubView = 'waveform' | 'mixer' | 'lyrics';

export type WaveformMode = 'full' | 'zoomed' | 'hidden';

export type WaveformVisualStyle =
  | 'daw-solid'
  | 'rectified'
  | 'led-bars'
  | 'vector-outline';

export type MeterVisualStyle =
  | 'led-segmented'
  | 'continuous-gradient'
  | 'dual-rms-peak'
  | 'high-contrast';

export interface MasterCue {
  id: string;
  label: string;
  bar: number;
  triggerSec: number;
  freestyler?: {
    host: string;
    port: number;
    code: number;
    arg: number;
  };
  propresenter?: {
    host: string;
    port: number;
    action: SlideCueAction;
    slideIndex: number;
    playlistIndex?: number;
    oscPort?: number;
    useOsc?: boolean;
  };
  qlc?: {
    host: string;
    port: number;
    address: string;
    value: number;
  };
  qlcSceneAddress?: string;
  oscAddress?: string;
  oscValue?: number;
  obsScene?: string;
  syncBroadcast?: boolean;
}

export type TeleprompterRole = 'cantante' | 'guitarrista' | 'tecladista' | 'baterista';

export type BandProfileId =
  | 'normal'
  | 'missing_bass'
  | 'missing_guitar'
  | 'missing_keys'
  | 'drums_vocals'
  | 'acoustic_rehearsal';

export type StemRole =
  | 'click'
  | 'guide'
  | 'drums'
  | 'bass'
  | 'guitar'
  | 'keys'
  | 'pads'
  | 'synth'
  | 'vocals'
  | 'fx';

export type BusGroupId = 'guides' | 'drums' | 'bass' | 'guitars' | 'keys' | 'vocals';

export type StemCategory = 'guides' | 'rhythm' | 'music' | 'vocals';

export type OutputBusId = string;

export type MemoryMode = 'ram' | 'streaming';

export type DriverType = 'ASIO' | 'WASAPI Exclusivo' | 'CoreAudio' | 'Web Audio (Navegador)';

export type TransitionMode = 'stop' | 'auto' | 'crossfade';

export type JumpQuantize = 'instant' | '1bar' | '2bars' | 'end-section';

export type LoopMode = 'off' | 'once' | 'infinite';

export type GuideLanguage = 'es' | 'en';

export type ClickSubdivision = '1/4' | '1/8' | '1/16';

export type CueVoiceGender = 'female' | 'male';

export interface OutputBus {
  id: OutputBusId;
  label: string;
  shortLabel: string;
  channels: string;
  destination: string;
  isStereo: boolean;
  channelIndices: number[];
}

export interface AudioInterfaceProfile {
  id: string;
  name: string;
  brand?: string;
  driver: DriverType;
  channelCount: OutputChannelCount;
  sampleRates: number[];
  connection: string;
}

export interface MixerBusState {
  id: BusGroupId;
  label: string;
  color: string;
  volume: number; // 0..1.25
  muted: boolean;
  solo: boolean;
  expanded: boolean;
}

export interface StemTrack {
  id: string;
  name: string;
  role: StemRole;
  busGroupId: BusGroupId;
  category: StemCategory;
  color: string;
  customColor?: string;
  volume: number; // 0.0 to 1.25
  pan: number; // -1.0 (L) to 1.0 (R)
  savedPan?: number; // saved before Auto Pan (L/R)
  muted: boolean;
  solo: boolean;
  muteL?: boolean; // Mute Left channel (1) independently
  muteR?: boolean; // Mute Right channel (2) independently
  outputBusId: OutputBusId;
  memoryMode: MemoryMode;
  formatLabel: string;
  fileSizeMb: number;
  language?: GuideLanguage | 'all';
  hasCustomFile?: boolean;
  customFileName?: string;
  nativeFilePath?: string; // Desktop Tauri absolute disk path for zero-copy reload
  relativeFilePath?: string; // Portable show pack relative path (cross-platform)
  isPad?: boolean; // Survives Vamp & Fade-to-Ambient-Pad transitions
  eq?: SixBandEqConfig;
}

export interface CustomBandCue {
  id: string;
  label: string;
  spokenText: string;
  spokenTextEn?: string;
  bar: number;
  language: GuideLanguage;
  voiceGender: CueVoiceGender;
  triggerOffsetBars: number; // e.g., -1 means 1 bar before
  category: 'instrument' | 'vocal' | 'dynamic' | 'custom';
}

export interface LyricsLine {
  id: string;
  sectionId?: string;
  sectionTag: string; // e.g., I, V1, C, B, O
  bar: number;
  chords: string;
  text: string;
  noteSinger?: string;
  noteGuitar?: string;
  noteKeys?: string;
  noteDrums?: string;
}

export type FreeStylerTargetType = 'override' | 'cue' | 'blackout' | 'release_all';

export interface SectionDmxAction {
  targetType: FreeStylerTargetType;
  index: number; // 1-32 for override, 1-20 for cue, 0 for blackout/release_all
  label?: string;
}

export interface ExternalAppStatus {
  connected: boolean;
  connecting: boolean;
  error: string | null;
  detail: string;
}

export interface FreeStylerConfig {
  enabled: boolean;
  host: string;
  port: number;
  sendTapTempo: boolean;
  autoConnect?: boolean;
}

export interface ProPresenterConfig {
  enabled: boolean;
  host: string;
  port: number;
  midiFallbackEnabled: boolean;
  playlistIndex: number;
  oscPort?: number;
  useOsc?: boolean;
  autoConnect?: boolean;
}

export type SlideCueAction = 'slide' | 'next' | 'clear';

export interface SlideCue {
  id: string;
  bar: number;
  slideIndex: number;
  playlistIndex?: number;
  action: SlideCueAction;
  label: string;
}

export interface SectionColorRule {
  id: string;
  groupName: string;
  color: string;
  aliases: string[];
}

export interface DmxFixturePreset {
  id: 'par_led_rgb' | 'moving_head' | 'strobe';
  name: string;
  startChannel: number;
  channelCount: number;
  enabled: boolean;
}

export type DmxChannelRole =
  | 'dimmer'
  | 'red'
  | 'green'
  | 'blue'
  | 'white'
  | 'amber'
  | 'uv'
  | 'pan'
  | 'tilt'
  | 'gobo'
  | 'strobe'
  | 'color'
  | 'prism'
  | 'speed'
  | 'other';

export interface DmxPatchChannel {
  offset: number; // 0-indexed offset inside fixture
  role: DmxChannelRole;
  label: string;
}

export interface DmxPatchFixture {
  id: string;
  name: string;
  manufacturer?: string;
  profileFile?: string;
  startAddress: number; // 1..512
  endAddress: number; // 1..512
  channelCount: number;
  universe?: number;
  enabled: boolean;
  channels: DmxPatchChannel[];
}

export interface ObsConfig {
  enabled: boolean;
  host: string;
  port: number;
  password: string;
  autoConnect: boolean;
  availableScenes?: string[];
}

export interface QlcOscConfig {
  enabled: boolean;
  host: string;
  port: number;
  blackoutAddress?: string;
  blackoutOnStop?: boolean;
  autoConnect?: boolean;
}

export interface QlcStatus {
  enabled: boolean;
  autoConnect: boolean;
  isConnected: boolean;
  host: string;
  port: number;
  blackoutAddress: string;
  lastError: string | null;
  webApiReachable?: boolean;
}

export interface SongSection {
  id: string;
  label: string;
  shortLabel: string;
  startBar: number; // 1-indexed
  lengthBars: number;
  startTimeSec?: number; // exact bar-snapped start time from 0.000s
  endTimeSec?: number; // exact bar-snapped end time from 0.000s
  color: string;
  cueText?: string;
  cueTextEn?: string;
  sourceSongId?: string;
  sourceBpm?: number;
  sourceKey?: string;
  sourceMeterNumerator?: number;
  sourceMeterDenominator?: number;
  sourceStemMap?: Record<string, string>; // Medley: stem role -> original decoded AudioBuffer stemId
  sourceStartOffsetSec?: number; // Medley: exact start offset in seconds inside original song audio
  crossfadeSec?: number; // Medley: crossfade duration entering this block
  medleyAutoMatchKey?: boolean; // Medley: transpose buffer to target song key
  dmxAction?: SectionDmxAction;
  slideCue?: {
    slideIndex: number;
    playlistIndex?: number;
    action: SlideCueAction;
    label?: string;
  };
  volumePreset?: number; // optional section-level master/pad boost multiplier (0.2..1.25)
  padAutoKey?: string; // optional auto pad key change on this section
  obsScene?: string; // optional OBS Studio scene name to switch on enter
  qlcSceneAddress?: string; // optional QLC+ OSC scene route (e.g. /pulso/scene/1)
  oscAddress?: string; // legacy/alias QLC+ OSC address pattern (e.g. /pulso/coro)
  oscValue?: number; // optional QLC+ OSC float value (default 1.0)
}

export interface TempoMapPoint {
  id: string;
  bar: number;
  bpm: number;
  label?: string;
}

export type AutomationTargetType = 'stem_volume' | 'pad_enabled' | 'pad_key';

export interface AutomationEvent {
  id: string;
  bar: number;
  durationBars: number; // 0 = instant, >0 = progressive ramp
  targetType: AutomationTargetType;
  stemId?: string;
  valueNumber?: number; // 0..1.25 for volume
  valueBoolean?: boolean; // for pad_enabled
  valueKey?: string; // for pad_key
  label: string;
}

export interface MidiDmxCue {
  id: string;
  bar: number;
  beat: number;
  type: 'MIDI PC' | 'MIDI CC' | 'MIDI Note' | 'DMX';
  channel: number;
  param1: number;
  param2: number;
  label: string;
  target: string;
}

export interface SongChordBar {
  rootMidi: number;
  intervals: number[];
  symbol: string;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  originalBpm: number;
  bpm: number;
  timeSignatureNumerator: number;
  timeSignatureDenominator: number;
  originalKey: string;
  key?: string; // synced alias for originalKey
  durationSec?: number; // exact imported audio duration in seconds (tempoRatio = 1.0)
  transposeSemitones: number;
  transitionMode: TransitionMode;
  autoNextDelayBars: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  trimStartBar: number; // 1-indexed
  trimEndBar: number; // inclusive
  notes: string;
  isMedley?: boolean;
  isClickOnly?: boolean;
  medleySegments?: MedleySegment[];
  tempoMap: TempoMapPoint[];
  automations: AutomationEvent[];
  customCues?: CustomBandCue[];
  slideCues?: SlideCue[];
  masterCues?: MasterCue[];
  lyrics?: LyricsLine[];
  stems: StemTrack[];
  sections: SongSection[];
  chordProgression: SongChordBar[];
  cues: MidiDmxCue[];
  totalBars: number;
  createdAt?: string;
  coverImage?: string; // Data URL or path for album/song cover
  description?: string; // Detailed song notes / description in library
  trimGain?: number; // Recommended Auto-Gain linear trim multiplier
  integratedRmsDb?: number; // Measured integrated RMS dBFS
  peakDb?: number; // Measured true/sample peak dBFS
  autoGainEnabled?: boolean; // Per-song Auto-Gain toggle (defaults true)
  oscAddress?: string; // optional QLC+ OSC address sent when switching to this song
  oscValue?: number; // optional QLC+ OSC float value (default 1.0)
}

export interface MedleySegment {
  id: string;
  sectionId: string;
  sourceSongId: string;
  sourceSongTitle: string;
  label: string;
  startBar: number;
  lengthBars: number;
  startTime: number; // position in seconds inside the Medley timeline
  endTime: number; // end position in seconds inside the Medley timeline
  sourceStartTime: number; // offset in seconds inside the original Song AudioBuffer
  sourceBpm: number;
  sourceKey: string;
  sourceMeterNumerator?: number;
  sourceMeterDenominator?: number;
  crossfadeSec: number;
  autoMatchKey: boolean;
  sourceStemMap: Record<string, string>; // stem role -> original decoded AudioBuffer stemId
}

export interface MedleyBlock {
  uid: string;
  sourceSongId: string;
  sourceSongTitle: string;
  sectionId: string;
  sectionLabel: string;
  shortLabel: string;
  lengthBars: number;
  color: string;
  originalBpm: number;
  originalKey: string;
  timeSignatureNumerator?: number;
  timeSignatureDenominator?: number;
  chordProgression: SongChordBar[];
  transitionBars: 0 | 1 | 2;
  sourceStartOffsetSec?: number;
  sourceStemMap?: Record<string, string>;
}

export type MidiActionId =
  | 'play_stop'
  | 'stop'
  | 'fade_out'
  | 'next_song'
  | 'prev_song'
  | 'toggle_loop'
  | 'toggle_pads'
  | 'toggle_autopan'
  | 'toggle_md'
  | 'toggle_vamp'
  | 'tap_tempo'
  | 'toggle_click_mute'
  | 'jump_section_1'
  | 'jump_section_2'
  | 'jump_section_3'
  | 'jump_section_4'
  | 'jump_section_5'
  | 'jump_section_6'
  | 'jump_section_7'
  | 'jump_section_8';

export interface MidiMapping {
  action: MidiActionId;
  label: string;
  description: string;
  type: 'note' | 'cc' | 'pc' | null;
  channel: number | null;
  data1: number | null;
  keyboardShortcut: string;
}

export interface SmpteConfig {
  enabled: boolean;
  fps: 24 | 25 | 29.97 | 30;
  startHour: number;
  startMinute: number;
  startSecond: number;
  outputBusId: OutputBusId;
  volume: number;
}

export interface AudioEngineConfig {
  interfaceId: string;
  outputChannelCount: OutputChannelCount;
  driver: DriverType;
  sampleRate: 44100 | 48000;
  bufferSize: 64 | 128 | 256 | 512 | 1024;
  quantizeMode: JumpQuantize;
  autoPanEnabled: boolean;
  globalRoutingEnabled: boolean;
  globalRoutingMap: Record<StemRole, OutputBusId>;
  guideLanguage: GuideLanguage;
  cueVoiceName?: string;
  clickSoundStyle?: ClickSoundStyle;
  appTheme?: AppTheme;
  transitionDurationSec?: number;
  padFollowsTrackKey?: boolean;
  clickSubdivision: ClickSubdivision;
  clickAccentEnabled: boolean;
  clickSub18Volume: number; // independent 1/8 note click volume
  clickSub16Volume: number; // independent 1/16 note click volume
  fadeOutSeconds: number;
  countInEnabled: boolean;
  preRollClickOnSkip: boolean;
  masterVolume: number;
  autoFoldDownMonitor: boolean;
  dynamicGuideOnJump?: boolean;
  countInBarsAfterPause?: 0 | 1 | 2;
  autoPadOnBridge?: boolean;
  autoPadOnSongChange?: boolean;
  syncRole?: SyncRole;
  syncWsUrl?: string;
  waveformStyle?: WaveformVisualStyle;
  waveformColorBySection?: boolean;
  meterStyle?: MeterVisualStyle;
  meterPeakHoldMs?: number; // 0 = infinite hold, otherwise ms (e.g., 1500)
  mdTalkbackDeviceId?: string; // Selected mic input deviceId for MD Talkback
  mdTalkbackKey?: string; // Hold hotkey for MD Talkback (default 't')
  mdTalkbackDuckDb?: number; // Monitor ducking in dB when MD speaks (default -8)
  autoGainEnabled?: boolean; // Global Auto-Gain song trim leveling
  wakeLockEnabled?: boolean; // Anti-sleep wake lock during live service
  ecoAudioMode?: boolean; // Low-consumption Eco-Audio mode (15 FPS meters, static waveform)
  stageViewPort?: number; // Local LAN Stage View HTTP/SSE port (default 8080)
  stageViewEnabled?: boolean; // Remember whether LAN Stage View server was enabled
  onboardingCompleted?: boolean; // First-launch Audio Onboarding Wizard completed flag
  smpte: SmpteConfig;
  freeStyler?: FreeStylerConfig;
  proPresenter?: ProPresenterConfig;
  obs?: ObsConfig;
  qlcOsc?: QlcOscConfig;
}

export interface MeterReading {
  rms: number; // normalized 0..1 (-60..0 dBFS)
  peak: number; // normalized 0..1 (-60..0 dBFS)
  peakHold: number; // normalized 0..1 (-60..0 dBFS)
  rmsDb?: number; // real dBFS (-60..+6)
  peakDb?: number; // real dBFS (-60..+6)
  peakHoldDb?: number; // real dBFS (-60..+6)
  clipped: boolean;
}

export type PadStyle = 'warm' | 'shimmer' | 'organic';

export interface AmbientPadState {
  enabled: boolean;
  key: string;
  volume: number;
  muted?: boolean;
  solo?: boolean;
  presetLocked?: boolean;
  presetName?: string;
  brightness: number;
  crossfadeSec: number;
  style: PadStyle;
  shimmer?: number; // 0..1 harmonic octave shimmer sheen
  warmth?: number; // 0..1 low-shelf sub warmth
  detune?: number; // 0..25 cents chorus width
  pan?: number; // -1..1 stereo position
  reverbMix?: number; // 0..1 ambient stereo hall convolution mix
  resonance?: number; // 0.3..4 filter Q
  lfoRate?: number; // 0.02..0.5 Hz filter breathing speed
  stereoWidth?: number; // 0..1 dual L/R stereo spread & modulation width
  eq?: SixBandEqConfig;
}

export interface SetlistBundle {
  version: number;
  onboarding_completed?: boolean;
  shareCode?: string;
  name: string;
  venue: string;
  updatedAt: string;
  userModifiedSetlist?: boolean;
  songs: Song[];
  library?: Song[];
  customAuxLabels?: Record<string, string>;
  dmxPatch?: DmxPatchFixture[];
  mixerBuses: MixerBusState[];
  engineConfig: AudioEngineConfig;
  midiMappings: MidiMapping[];
  sectionColorRules?: SectionColorRule[];
  masterEq?: SixBandEqConfig;
  busGroups?: BusGroupConfig[];
}

export interface SessionRecoveryState {
  clean_exit: boolean;
  savedAt: string;
  setlistName: string;
  activeSongId: string;
  activeSongIndex: number;
  activeSongTitle: string;
  key: string;
  transposeSemitones: number;
  masterVolume: number;
  busVolumes: Record<string, { volume: number; muted: boolean }>;
  padState: Pick<AmbientPadState, 'enabled' | 'key' | 'volume' | 'style' | 'muted'>;
}

export interface StageLyricLine {
  sectionTag: string;
  bar: number;
  chords: string;
  text: string;
  noteSinger?: string;
  noteGuitar?: string;
  noteKeys?: string;
  noteMd?: string;
}

export interface StageViewSnapshot {
  songTitle: string;
  songKey: string;
  bpm: number;
  meter: string;
  activeSection: string;
  activeSectionColor: string;
  nextSection: string;
  barsUntilNext: number;
  currentBar: number;
  totalBars: number;
  displayBeat: number;
  isPlaying: boolean;
  vampMode: boolean;
  nextSongTitle: string;
  nextSongKey: string;
  lyricsLines?: StageLyricLine[];
}

export interface StageServerStatus {
  running: boolean;
  port: number;
  localIp: string;
  url: string;
  lastError: string | null;
}
