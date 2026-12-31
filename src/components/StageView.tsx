import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  FolderSearch,
  Layers,
  Lock,
  Mic,
  Minus,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Settings,
  Shield,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  TrendingDown,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import {
  AUDIO_INTERFACES,
  KEY_NOTES,
  transposeKeyLabel,
} from '../data/defaultSetlist';
import {
  BAND_MEMBER_PROFILES,
  PAD_TEXTURE_PRESETS,
} from '../data/livePresets';
import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { ambientPadsEngine } from '../engine/ambientPadsEngine';
import { audioEngine, EngineTickSnapshot } from '../engine/audioEngine';
import {
  faderPosToGain,
  formatTimeMmSs,
  gainToDbString,
  gainToFaderPos,
  MAX_LINEAR_GAIN,
} from '../engine/storage';
import {
  AmbientPadState,
  AppMode,
  AudioEngineConfig,
  BandProfileId,
  BusGroupId,
  MidiActionId,
  MidiMapping,
  MixerBusState,
  SectionColorRule,
  Song,
  StageSubView,
  StemTrack,
  TIME_SIGNATURE_OPTIONS,
  WaveformMode,
  WaveformVisualStyle,
} from '../types/audio';
import { LyricsTeleprompterView } from './LyricsTeleprompterView';
import { VuMeter } from './VuMeter';
import { WaveformTimeline } from './WaveformTimeline';

interface StageViewProps {
  songs: Song[];
  activeSong: Song;
  buses: MixerBusState[];
  snapshot: EngineTickSnapshot;
  engineConfig: AudioEngineConfig;
  padState: AmbientPadState;
  customPeaks: Record<string, number[]>;
  isImportingFolder: boolean;
  appMode: AppMode;
  mdActive: boolean;
  vampMode: boolean;
  shieldLocked: boolean;
  activeBandProfile: BandProfileId;
  guidePopover?: React.ReactNode;
  onSelectSong: (songId: string) => void;
  onAddSong: (title: string, bpm: number, key: string, meterNum?: number, meterDen?: number) => void;
  onDeleteSong: (songId: string) => void;
  onAddClickOnlySong: () => void;
  onAddSection: () => void;
  onImportFolder: (files: FileList) => void;
  onToggleMd: () => void;
  onToggleVamp: () => void;
  onToggleShield: () => void;
  onToggleAutoPan: () => void;
  onSelectBandProfile: (profileId: BandProfileId) => void;
  onOpenCustomCues: () => void;
  onOpenSectionColors?: () => void;
  onOpenBusGroups?: () => void;
  onOpenEq?: (targetId: 'master' | 'pad' | string) => void;
  onOpenPlaybackSync: () => void;
  onOpenArchitecture?: () => void;
  onOpenPadSculpt?: () => void;
  sectionColorRules?: SectionColorRule[];
  onFireMasterCue?: (sectionId: string) => void;
  onChangePad: (patch: Partial<AmbientPadState>) => void;
  onSelectInterface: (interfaceId: string) => void;
  onUpdateBus: (busId: BusGroupId, patch: Partial<MixerBusState>) => void;
  onUpdateSong: (song: Song) => void;
  onUpdateStem: (stemId: string, patch: Partial<StemTrack>) => void;
  missingStemIds?: Record<string, string>;
  onRelocateStem?: (stemId: string) => void;
  onUpdateConfig: (patch: Partial<AudioEngineConfig>) => void;
  onPlayPause: () => void;
  onStop: () => void;
  onFadeOut: () => void;
  onPrevSong: () => void;
  onNextSong: () => void;
  onTapTempo: () => void;
  onSeekBar: (bar: number) => void;
  onJumpSection: (sectionId: string) => void;
  onCycleLoopSection: (sectionId: string) => void;
  onReorderSections: (fromIdx: number, toIdx: number) => void;
  onResizeSectionBoundary: (sectionIdx: number, newStartBar: number) => void;
  onRenameSection?: (sectionId: string, newLabel: string, newShortLabel: string, newColor: string) => void;
  onChangeTrim: (startBar: number, endBar: number) => void;
  onResetClips: () => void;
  onAddStemChannel?: (file: File) => void;
  onRemoveStemChannel?: (stemId: string) => void;
  midiLearnMode?: boolean;
  learningAction?: MidiActionId | null;
  midiMappings?: MidiMapping[];
  onSelectMidiLearnAction?: (action: MidiActionId) => void;
  clickGuideMuted?: boolean;
  onToggleClickGuideMute?: () => void;
  padFadeActive?: boolean;
  padFadeFactor?: number;
  onFadeToAmbientPad?: () => void;
}

const PAD_NOTES = [
  'C', 'Db', 'D', 'Eb', 'E', 'F',
  'Gb', 'G', 'Ab', 'A', 'Bb', 'B',
] as const;

type RailFilter = 'all' | 'guides' | 'music' | 'vocals';

function normalizeNoteName(k: string): string {
  const clean = k.endsWith('m') ? k.slice(0, -1) : k;
  if (clean === 'C#') return 'Db';
  if (clean === 'F#') return 'Gb';
  if (clean === 'D#') return 'Eb';
  if (clean === 'G#') return 'Ab';
  if (clean === 'A#') return 'Bb';
  return clean;
}

function channelColorForStem(stem: StemTrack): string {
  if (stem.customColor) return stem.customColor;
  if (stem.role === 'click' || stem.role === 'guide') return '#F43F5E';
  if (stem.role === 'drums' || stem.role === 'bass') return '#0EA5E9';
  if (stem.role === 'guitar' || stem.role === 'keys') return '#F59E0B';
  if (stem.role === 'pads') return '#10B981';
  if (stem.role === 'synth' || stem.role === 'vocals' || stem.role === 'fx') return '#A855F7';
  return stem.color;
}

function stemMatchesFilter(stem: StemTrack, filter: RailFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'guides') return stem.role === 'click' || stem.role === 'guide';
  if (filter === 'vocals') return stem.role === 'vocals' || stem.role === 'fx';
  return (
    stem.role === 'drums' ||
    stem.role === 'bass' ||
    stem.role === 'guitar' ||
    stem.role === 'keys' ||
    stem.role === 'pads' ||
    stem.role === 'synth'
  );
}

export function StageView({
  songs,
  activeSong,
  snapshot,
  engineConfig,
  padState,
  customPeaks,
  isImportingFolder,
  appMode,
  mdActive,
  vampMode,
  shieldLocked,
  activeBandProfile,
  guidePopover,
  onSelectSong,
  onAddSong,
  onDeleteSong,
  onAddClickOnlySong,
  onAddSection,
  onImportFolder,
  onToggleMd,
  onToggleVamp,
  onToggleShield,
  onToggleAutoPan,
  onSelectBandProfile,
  onOpenCustomCues,
  onOpenSectionColors,
  onOpenBusGroups,
  sectionColorRules,
  onFireMasterCue,
  onOpenEq,
  onOpenArchitecture,
  onOpenPadSculpt,
  onChangePad,
  onSelectInterface,
  onUpdateSong,
  onUpdateStem,
  missingStemIds,
  onRelocateStem,
  onUpdateConfig,
  onPlayPause,
  onStop,
  onFadeOut,
  onPrevSong,
  onNextSong,
  onTapTempo,
  onSeekBar,
  onJumpSection,
  onCycleLoopSection,
  onReorderSections,
  onResizeSectionBoundary,
  onRenameSection,
  onChangeTrim,
  onResetClips,
  onAddStemChannel,
  onRemoveStemChannel,
  midiLearnMode = false,
  learningAction = null,
  midiMappings,
  onSelectMidiLearnAction,
  clickGuideMuted = false,
  onToggleClickGuideMute,
  padFadeActive = false,
  padFadeFactor = 1,
  onFadeToAmbientPad,
}: StageViewProps) {
  const [subView, setSubView] = useState<StageSubView>('waveform');
  const [waveformMode] = useState<WaveformMode>('full');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [railFilter, setRailFilter] = useState<RailFilter>('all');
  const [showAddSong, setShowAddSong] = useState(false);
  const [showBandMenu, setShowBandMenu] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newBpm, setNewBpm] = useState(120);
  const [newKey, setNewKey] = useState('C');
  const [newMeter, setNewMeter] = useState('4/4');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragCounterRef = useRef(0);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const addChannelInputRef = useRef<HTMLInputElement>(null);

  const collectDroppedAudioFiles = async (dataTransfer: DataTransfer): Promise<{ files: File[]; folderName: string } | null> => {
    const items = Array.from(dataTransfer.items ?? []);
    const entries = items
      .map((item) => (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
      .filter((e): e is FileSystemEntry => Boolean(e));

    if (entries.length === 0) {
      const files = Array.from(dataTransfer.files ?? []);
      return files.length > 0 ? { files, folderName: 'Multitrack Arrastrado' } : null;
    }

    const collected: File[] = [];
    let folderName = 'Multitrack Arrastrado';

    const readEntry = async (entry: FileSystemEntry, prefix = ''): Promise<void> => {
      if (entry.isFile) {
        await new Promise<void>((resolve) => {
          (entry as FileSystemFileEntry).file(
            (file) => {
              if (prefix && !(file as File & { webkitRelativePath?: string }).webkitRelativePath) {
                try {
                  Object.defineProperty(file, 'webkitRelativePath', {
                    value: `${prefix}/${file.name}`,
                    configurable: true,
                  });
                } catch {
                  // ignore non-configurable property
                }
              }
              collected.push(file);
              resolve();
            },
            () => resolve()
          );
        });
      } else if (entry.isDirectory) {
        if (!prefix) folderName = entry.name;
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        const batchRead = async (): Promise<FileSystemEntry[]> =>
          new Promise((resolve) => reader.readEntries((res) => resolve(res), () => resolve([])));
        let batch = await batchRead();
        while (batch.length > 0) {
          for (const child of batch) {
            await readEntry(child, prefix ? `${prefix}/${entry.name}` : entry.name);
          }
          batch = await batchRead();
        }
      }
    };

    for (const entry of entries) {
      await readEntry(entry);
    }

    return collected.length > 0 ? { files: collected, folderName } : null;
  };

  const handleStageDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (shieldLocked) return;
    if (!Array.from(e.dataTransfer.types ?? []).includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleStageDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (shieldLocked) return;
    if (!Array.from(e.dataTransfer.types ?? []).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleStageDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setIsDraggingFiles(false);
  };

  const handleStageDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    if (shieldLocked) return;
    const result = await collectDroppedAudioFiles(e.dataTransfer);
    if (!result || result.files.length === 0) return;
    if (typeof DataTransfer !== 'undefined') {
      const dt = new DataTransfer();
      result.files.forEach((f) => dt.items.add(f));
      onImportFolder(dt.files);
    }
  };

  const isEnsayo = appMode === 'ensayo';
  const currentIface =
    AUDIO_INTERFACES.find((i) => i.id === engineConfig.interfaceId) ?? AUDIO_INTERFACES[0];
  const currentKeyDisplay = transposeKeyLabel(
    activeSong.originalKey,
    activeSong.transposeSemitones
  );
  const activeKeyNormalized = normalizeNoteName(currentKeyDisplay);
  const activePadNoteNormalized = normalizeNoteName(padState.key);

  const activeSec =
    activeSong.sections.find((s) => s.id === snapshot.activeSectionId) ?? activeSong.sections[0];
  const nextSecIdx = activeSong.sections.findIndex((s) => s.id === activeSec?.id) + 1;
  const nextSec = activeSong.sections[nextSecIdx] ?? null;

  const midiLearnRing = (action: MidiActionId) => {
    if (!midiLearnMode) return '';
    if (learningAction === action) {
      return 'ring-2 ring-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.75)] animate-pulse';
    }
    return 'ring-2 ring-cyan-400/90 shadow-[0_0_12px_rgba(34,211,238,0.45)]';
  };
  const midiActionHandler = (action: MidiActionId, normal: () => void) => () => {
    if (midiLearnMode && onSelectMidiLearnAction) {
      onSelectMidiLearnAction(action);
      return;
    }
    normal();
  };
  const barsToNext = nextSec ? Math.max(0, nextSec.startBar - Math.floor(snapshot.currentBar)) : 0;

  const visibleStems = useMemo(
    () => activeSong.stems.filter((st) => stemMatchesFilter(st, railFilter)),
    [activeSong.stems, railFilter]
  );

  const beatCount = Math.max(2, Math.min(6, activeSong.timeSignatureNumerator || 4));

  const handleCycleInterface = () => {
    if (shieldLocked) return;
    const idx = AUDIO_INTERFACES.findIndex((i) => i.id === engineConfig.interfaceId);
    const next = AUDIO_INTERFACES[(idx + 1) % AUDIO_INTERFACES.length];
    onSelectInterface(next.id);
  };

  const handleCreateSong = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitle.trim();
    if (!clean) return;
    const [mNumStr, mDenStr] = newMeter.split('/');
    onAddSong(
      clean,
      Math.max(50, Math.min(220, newBpm)),
      newKey,
      Number(mNumStr) || 4,
      Number(mDenStr) || 4
    );
    setNewTitle('');
    setShowAddSong(false);
  };

  const handleCycleTransition = (song: Song) => {
    const next =
      song.transitionMode === 'stop'
        ? 'auto'
        : song.transitionMode === 'auto'
          ? 'crossfade'
          : 'stop';
    onUpdateSong({ ...song, transitionMode: next });
  };

  const timeFormatted = formatTimeMmSs(snapshot.elapsedSeconds);
  const totalFormatted = formatTimeMmSs(snapshot.totalSeconds);

  return (
    <div
      className={`h-full flex flex-col gap-2 min-h-0 relative ${
        shieldLocked ? 'ring-1 ring-amber-400/35 rounded-2xl' : ''
      }`}
      onDragEnter={handleStageDragEnter}
      onDragOver={handleStageDragOver}
      onDragLeave={handleStageDragLeave}
      onDrop={(e) => void handleStageDrop(e)}
    >
      {/* Drag & Drop Smart Multitrack Overlay */}
      {isDraggingFiles && !shieldLocked && (
        <div className="absolute inset-0 z-50 rounded-2xl bg-[#070B12]/90 border-2 border-dashed border-cyan-400 backdrop-blur-sm flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-400/50 flex items-center justify-center text-cyan-300">
            <FolderPlus className="w-7 h-7" />
          </div>
          <div className="text-base font-extrabold text-white">
            Suelta tu carpeta o archivos multitrack aquí
          </div>
          <div className="text-xs text-cyan-200/90 max-w-md text-center">
            Auto-clasificación de stems (Click, Guía, Pad, Bajo, Batería, Guitarras, Keys), extracción de BPM/Tono y auto-nivelación segura (-6 dBFS).
          </div>
        </div>
      )}

      {/* 1. Official Pulso Transport Bar */}
      <section className="px-3.5 py-2 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-[0_12px_36px_rgba(0,0,0,0.45)] flex items-center justify-between gap-2.5 shrink-0 overflow-x-auto transition-colors duration-200">
        {/* Left: Bright White MASTER Pill Slider + Transport Buttons */}
        <div className="flex items-center gap-2 shrink-0">
          {/* MASTER pill slider unified to dBFS (-∞ to +6.0 dB, 0.0 dB = unity 1.0) */}
          {(() => {
            const safeMasterLinear = Number.isFinite(Number(engineConfig.masterVolume))
              ? Math.max(0, Math.min(MAX_LINEAR_GAIN, Number(engineConfig.masterVolume)))
              : 1.0;
            const masterFaderPos = gainToFaderPos(safeMasterLinear);
            const masterFillPct = Math.max(0, Math.min(100, masterFaderPos / 10));
            const masterDbLabel = gainToDbString(safeMasterLinear, true);
            const peakL = Math.min(100, Math.max(0, (snapshot.masterPeakL ?? snapshot.masterMeter.peak ?? 0) * 100));
            const peakR = Math.min(100, Math.max(0, (snapshot.masterPeakR ?? snapshot.masterMeter.peak ?? 0) * 100));
            const isMasterClipped = Boolean(snapshot.masterMeter.clipped);

            return (
              <div className="flex flex-col gap-1 w-[158px] sm:w-[172px]">
                <div className="flex items-stretch gap-1">
                  <div
                    className={`relative flex-1 h-10 rounded-xl bg-[#272D39] border overflow-hidden shadow-inner ${
                      isMasterClipped ? 'border-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.45)]' : 'border-white/[0.12]'
                    }`}
                  >
                    <div
                      className="h-full bg-gradient-to-r from-[#F9FAFB] to-[#E5E7EB] transition-all duration-75 pointer-events-none select-none"
                      style={{ width: `${masterFillPct}%` }}
                    />
                    {/* 0.0 dB unity reference hairline */}
                    <div
                      className="absolute inset-y-0 w-px bg-amber-500/50 pointer-events-none z-10"
                      style={{ left: '78%' }}
                    />
                    <span className="absolute inset-0 flex items-center justify-center gap-1.5 text-[10.5px] font-extrabold tracking-wider pointer-events-none select-none mix-blend-difference text-white z-20">
                      <span>MASTER</span>
                      <span className="font-mono text-[10px] opacity-95 tabular-nums">
                        {masterDbLabel}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1000}
                      step={1}
                      disabled={shieldLocked}
                      value={masterFaderPos}
                      onChange={(e) => {
                        if (shieldLocked) return;
                        const raw = Number(e.target.value);
                        if (!Number.isFinite(raw)) return;
                        const linear = faderPosToGain(raw);
                        audioEngine.setMasterVolume(linear);
                        void nativeAudioBridge.setMasterVolume(linear);
                        onUpdateConfig({ masterVolume: linear });
                      }}
                      title={
                        shieldLocked
                          ? 'Candado de Escenario activo (desbloquea Live Lock para mover Master)'
                          : `Ganancia Master: ${masterDbLabel} (doble clic para 0.0 dB)`
                      }
                      onDoubleClick={() => {
                        if (shieldLocked) return;
                        audioEngine.setMasterVolume(1.0);
                        void nativeAudioBridge.setMasterVolume(1.0);
                        onUpdateConfig({ masterVolume: 1.0 });
                      }}
                      aria-label="Volumen Maestro en dBFS"
                      className={`absolute inset-0 w-full h-full opacity-0 z-30 ${
                        shieldLocked ? 'cursor-not-allowed' : 'cursor-ew-resize'
                      }`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onResetClips}
                    title={isMasterClipped ? 'Saturación detectada (+0.0 dBFS) — Clic para restablecer' : 'Alerta CLIP Master'}
                    className={`w-9 rounded-lg border text-[8.5px] font-mono font-extrabold tracking-wider transition-colors cursor-pointer shrink-0 flex items-center justify-center ${
                      isMasterClipped
                        ? 'bg-red-600 border-red-400 text-white shadow-[0_0_10px_rgba(239,68,68,0.85)] animate-pulse'
                        : 'bg-[#12151B] border-white/[0.1] text-[#6B7280] hover:text-white'
                    }`}
                  >
                    CLIP
                  </button>
                </div>
                {/* Dual live stereo L/R mini VU bars beneath MASTER */}
                <div className="flex flex-col gap-[2px] w-full pointer-events-none select-none">
                  <div className="flex items-center gap-1">
                    <span className="text-[7px] font-mono text-[#7C8598] w-2 leading-none">L</span>
                    <div className="relative flex-1 h-[3px] rounded-none bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-red-500 transition-all duration-75"
                        style={{ width: `${peakL}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[7px] font-mono text-[#7C8598] w-2 leading-none">R</span>
                    <div className="relative flex-1 h-[3px] rounded-none bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-red-500 transition-all duration-75"
                        style={{ width: `${peakR}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          <button
            type="button"
            onClick={midiActionHandler('prev_song', onPrevSong)}
            disabled={shieldLocked && !midiLearnMode}
            className={`w-8 h-9 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.06] flex items-center justify-center disabled:opacity-30 cursor-pointer transition-all ${midiLearnRing('prev_song')}`}
            title={midiLearnMode ? 'MIDI Learn: Canción Anterior' : 'Canción anterior'}
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          {/* Big bright white PLAY button */}
          <button
            type="button"
            onClick={midiActionHandler('play_stop', onPlayPause)}
            className={`w-[66px] h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer shadow-lg ${
              snapshot.isPlaying
                ? 'bg-amber-400 text-[#090A0D] shadow-[0_0_24px_rgba(251,191,36,0.45)]'
                : 'bg-white text-[#0B0E14] hover:bg-neutral-100'
            } ${midiLearnRing('play_stop')}`}
            title={midiLearnMode ? 'MIDI Learn: Play / Pause' : undefined}
            aria-label={snapshot.isPlaying ? 'Pausar' : 'Reproducir'}
          >
            {snapshot.isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          {/* Dark tactile STOP button */}
          <button
            type="button"
            onClick={midiActionHandler('stop', onStop)}
            className={`w-[54px] h-10 rounded-xl bg-[#252A36] border border-white/[0.12] text-white hover:bg-[#303746] flex items-center justify-center transition-all cursor-pointer ${midiLearnRing('stop')}`}
            title={midiLearnMode ? 'MIDI Learn: Stop' : undefined}
            aria-label="Detener y volver al inicio"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={midiActionHandler('next_song', onNextSong)}
            disabled={shieldLocked && !midiLearnMode}
            className={`w-8 h-9 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.06] flex items-center justify-center disabled:opacity-30 cursor-pointer transition-all ${midiLearnRing('next_song')}`}
            title={midiLearnMode ? 'MIDI Learn: Siguiente Canción' : 'Siguiente canción'}
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => onCycleLoopSection(activeSec?.id ?? '')}
            className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
              snapshot.loopMode !== 'off'
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : 'bg-white/[0.03] border-white/[0.08] text-[#B0B7C6] hover:text-white hover:bg-white/[0.07]'
            }`}
            title="Loop sección activa (atajo L)"
          >
            <Repeat className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onFadeOut}
            className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
              snapshot.fadeOutRemainingSec > 0
                ? 'bg-amber-500/30 border-amber-400 text-amber-200 animate-pulse'
                : 'bg-white/[0.03] border-white/[0.08] text-[#B0B7C6] hover:text-white hover:bg-white/[0.07]'
            }`}
            title={`Fade Out (${activeSong.fadeOutSeconds}s)`}
          >
            <TrendingDown className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Sleek Inset Time / Bar / Beat Dots / BPM (+TAP) / KEY (+/-) / MD */}
        <div className="flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] shrink-0 transition-colors duration-200">
          <div className="font-mono text-[13px] font-bold tabular-nums text-white whitespace-nowrap">
            {timeFormatted}{' '}
            <span className="text-[#788296] font-normal">/ {totalFormatted}</span>
          </div>

          <div className="w-px h-5 bg-white/[0.09]" />

          <div className="font-mono text-[13px] font-bold tabular-nums text-white whitespace-nowrap">
            <span className="text-[10px] font-semibold text-[#788296] mr-1">BAR</span>
            {snapshot.displayBar}
          </div>

          {/* 4 Beat Pulse Dots (Amber downbeat) */}
          <div className="flex items-center gap-1.5 px-1">
            {Array.from({ length: beatCount }).map((_, idx) => {
              const beatNum = idx + 1;
              const isCurr = snapshot.isPlaying
                ? snapshot.displayBeat === beatNum
                : beatNum === 1;
              const isDownbeat = beatNum === 1;
              return (
                <span
                  key={beatNum}
                  className={`rounded-full transition-all duration-75 ${
                    isCurr
                      ? isDownbeat
                        ? 'w-2.5 h-2.5 bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.9)]'
                        : 'w-2.5 h-2.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]'
                      : 'w-2 h-2 bg-white/[0.22]'
                  }`}
                />
              );
            })}
          </div>

          <div className="w-px h-5 bg-white/[0.09]" />

          {/* BPM + TAP micro button in ENSAYO mode */}
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={50}
                max={220}
                disabled={shieldLocked || !isEnsayo}
                value={activeSong.bpm}
                onChange={(e) =>
                  onUpdateSong({
                    ...activeSong,
                    bpm: Math.max(50, Math.min(220, Number(e.target.value) || activeSong.bpm)),
                  })
                }
                className="w-10 bg-transparent font-mono text-[13px] font-bold tabular-nums text-white text-center focus:outline-none disabled:opacity-95"
              />
              <span className="text-[10px] font-mono text-[#788296]">BPM</span>
            </div>
            {isEnsayo && (
              <button
                type="button"
                onClick={onTapTempo}
                disabled={shieldLocked}
                className="mt-0.5 px-2 py-0 rounded bg-white/[0.08] border border-white/[0.12] text-[8.5px] font-bold text-[#E5E7EB] hover:bg-amber-500/30 hover:text-amber-200 cursor-pointer leading-tight"
              >
                TAP
              </button>
            )}
          </div>

          {/* All Musical Time Signatures Selector */}
          <select
            value={`${activeSong.timeSignatureNumerator}/${activeSong.timeSignatureDenominator}`}
            disabled={shieldLocked}
            onChange={(e) => {
              const [nStr, dStr] = e.target.value.split('/');
              const num = parseInt(nStr, 10) || 4;
              const den = parseInt(dStr, 10) || 4;
              onUpdateSong({
                ...activeSong,
                timeSignatureNumerator: num,
                timeSignatureDenominator: den,
              });
            }}
            className="h-7 px-1.5 rounded-lg bg-white/[0.06] border border-white/[0.12] font-mono text-[11px] font-bold text-amber-300 cursor-pointer focus:outline-none disabled:opacity-60"
            title="Compás musical del Click (2/4, 3/4, 4/4, 5/4, 6/4, 7/4, 2/2, 3/8, 5/8, 6/8, 7/8, 9/8, 12/8)"
          >
            {TIME_SIGNATURE_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.label} className="bg-[#13161F] text-white">
                {opt.label}
              </option>
            ))}
          </select>

          <div className="w-px h-5 bg-white/[0.09]" />

          {/* KEY + (+/-) in ENSAYO mode */}
          <div className="flex flex-col items-center min-w-[34px]">
            <div className="font-mono text-[13px] font-bold text-white leading-tight whitespace-nowrap">
              {currentKeyDisplay}
            </div>
            {isEnsayo && !shieldLocked && (
              <div className="flex items-center gap-1 mt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSong({
                      ...activeSong,
                      transposeSemitones: Math.min(6, activeSong.transposeSemitones + 1),
                    })
                  }
                  className="w-3.5 h-3.5 rounded bg-white/[0.08] hover:bg-white/[0.18] flex items-center justify-center text-[#E5E7EB] cursor-pointer"
                  aria-label="Subir semitono"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSong({
                      ...activeSong,
                      transposeSemitones: Math.max(-6, activeSong.transposeSemitones - 1),
                    })
                  }
                  className="w-3.5 h-3.5 rounded bg-white/[0.08] hover:bg-white/[0.18] flex items-center justify-center text-[#E5E7EB] cursor-pointer"
                  aria-label="Bajar semitono"
                >
                  <Minus className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
          </div>

        </div>

        {/* Dedicated live-action safety cluster separated from transport/tempo controls */}
        <div className="flex items-center gap-2.5 pl-3 ml-1.5 border-l border-white/[0.12] shrink-0">
          {/* ESPONTÁNEO / Vamp button (2.5s music fade, keeps Click + Pad active) */}
          <button
            type="button"
            onClick={midiActionHandler('toggle_vamp', onToggleVamp)}
            className={`h-9 px-3.5 rounded-xl border inline-flex items-center gap-1.5 text-[10.5px] font-extrabold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
              vampMode
                ? 'bg-emerald-500 border-emerald-300 text-[#05110B] shadow-[0_0_20px_rgba(16,185,129,0.65)] animate-pulse'
                : 'bg-[#1D222D] border-emerald-500/25 text-emerald-300 hover:border-emerald-400/55 hover:bg-emerald-500/15'
            } ${midiLearnRing('toggle_vamp')}`}
            title={
              midiLearnMode
                ? 'MIDI Learn: Modo Espontáneo'
                : 'Modo Espontáneo: baja la música suavemente en 2.5s y mantiene Click + Pad activos (atajo V)'
            }
          >
            <Sparkles className="w-3.5 h-3.5" />
            ESPONTÁNEO
          </button>

          {/* MD Talkback button (hold configured key or click) */}
          <button
            type="button"
            onClick={midiActionHandler('toggle_md', onToggleMd)}
            className={`h-9 px-3.5 rounded-xl border inline-flex items-center gap-1.5 text-[10.5px] font-extrabold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
              mdActive
                ? 'bg-rose-500 border-rose-300 text-white shadow-[0_0_18px_rgba(244,63,94,0.65)] animate-pulse'
                : 'bg-[#1D222D] border-rose-500/25 text-[#E5E7EB] hover:border-rose-400/55 hover:text-white'
            } ${midiLearnRing('toggle_md')}`}
            title={
              midiLearnMode
                ? 'MIDI Learn: MD Talkback'
                : `Talkback MD con Auto-Ducking ${engineConfig.mdTalkbackDuckDb ?? -8} dB solo a In-Ears (mantener ${(engineConfig.mdTalkbackKey ?? 'T').toUpperCase()})`
            }
          >
            <Mic className="w-3.5 h-3.5" />
            TALK
            <span className="text-[9px] font-mono opacity-75">
              {(engineConfig.mdTalkbackKey ?? 'T').toUpperCase()}
            </span>
          </button>
        </div>

        {/* Right: < SONG TITLE > + Interface Routing Subtitle */}
        <div className="flex flex-col items-end min-w-[175px] max-w-[260px] shrink-0">
          <div className="flex items-center gap-1.5 w-full justify-end">
            <button
              type="button"
              onClick={onPrevSong}
              disabled={shieldLocked}
              className="p-0.5 text-[#8B93A4] hover:text-white disabled:opacity-30 cursor-pointer"
              aria-label="Canción anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h1 className="text-[14px] font-extrabold tracking-wide uppercase text-white truncate">
              {activeSong.title}
            </h1>
            <button
              type="button"
              onClick={onNextSong}
              disabled={shieldLocked}
              className="p-0.5 text-[#8B93A4] hover:text-white disabled:opacity-30 cursor-pointer"
              aria-label="Siguiente canción"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <button
              type="button"
              onClick={handleCycleInterface}
              disabled={shieldLocked}
              className="text-[10.5px] font-medium text-[#8B93A4] hover:text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              title="Clic para cambiar perfil de salidas (2 / 4 / 8 / 12 ch)"
            >
              {currentIface.name.split(' (')[0]}{' '}
              <span className="text-amber-300 font-mono font-bold">
                {currentIface.channelCount}-Out
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleShield}
              className={`p-0.5 rounded cursor-pointer ${
                shieldLocked ? 'text-amber-300' : 'text-[#6B7280] hover:text-white'
              }`}
              title={shieldLocked ? 'Modo Escudo ACTIVO' : 'Bloquear ediciones en vivo'}
            >
              <Shield className="w-3 h-3" />
            </button>
            {isEnsayo && onOpenArchitecture && (
              <button
                type="button"
                onClick={onOpenArchitecture}
                className="p-0.5 text-[#6B7280] hover:text-white cursor-pointer"
                title="Ajustes de Audio Nativo"
              >
                <Settings className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 1b. Live Panic & Safety Controls Bar (Mute Click/Guía [C], Fade a Ambient Pad [F], Live Lock) */}
      <section className="px-3 py-1.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8B93A4]">
          <Shield className={`w-3.5 h-3.5 ${shieldLocked ? 'text-amber-400' : 'text-emerald-400'}`} />
          <span>Control Rápido en Vivo</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleClickGuideMute}
            className={`h-7 px-3 rounded-lg border inline-flex items-center gap-1.5 text-[10.5px] font-extrabold transition-all cursor-pointer ${
              clickGuideMuted
                ? 'bg-rose-500/25 border-rose-400 text-rose-200 shadow-[0_0_14px_rgba(244,63,94,0.35)]'
                : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#D1D5DB] hover:border-rose-400/50 hover:text-white'
            }`}
            title="Silenciar / reactivar pistas de Click y Guía al instante sin detener la canción (Tecla C)"
          >
            {clickGuideMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{clickGuideMuted ? 'Click/Guía MUTE' : 'Mute Click/Guía'}</span>
            <kbd className="px-1 rounded bg-white/[0.08] font-mono text-[9px] text-[#E5E7EB]">C</kbd>
          </button>

          <button
            type="button"
            onClick={onFadeToAmbientPad}
            className={`h-7 px-3 rounded-lg border inline-flex items-center gap-1.5 text-[10.5px] font-extrabold transition-all cursor-pointer ${
              padFadeActive
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.35)]'
                : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#D1D5DB] hover:border-emerald-400/50 hover:text-white'
            }`}
            title="Fade-out suave de 3.5s en pistas musicales manteniendo únicamente el Ambient Pad (Tecla F)"
          >
            <Waves className="w-3.5 h-3.5" />
            <span>
              {padFadeActive
                ? padFadeFactor > 0.02
                  ? `Fade a Pad… ${Math.round(padFadeFactor * 100)}%`
                  : 'Solo Ambient Pad · Restaurar'
                : 'Fade a Ambient Pad'}
            </span>
            <kbd className="px-1 rounded bg-white/[0.08] font-mono text-[9px] text-[#E5E7EB]">F</kbd>
          </button>

          <button
            type="button"
            onClick={onToggleShield}
            className={`h-7 px-3 rounded-lg border inline-flex items-center gap-1.5 text-[10.5px] font-extrabold transition-all cursor-pointer ${
              shieldLocked
                ? 'bg-amber-400 border-amber-300 text-[#090A0D] shadow-[0_0_14px_rgba(251,191,36,0.45)]'
                : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#D1D5DB] hover:border-amber-400/50 hover:text-white'
            }`}
            title="Live Lock: bloquea edición accidental de secciones, tracks, BPM, tono y Master"
          >
            {shieldLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>{shieldLocked ? 'Live Lock ACTIVO' : 'Live Lock'}</span>
          </button>
        </div>
      </section>

      {/* 2. Waveform Toolbar + Official Semantic Waveform Timeline */}
      <section className="rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shrink-0 relative transition-colors duration-200">
        <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-raised)] rounded-t-2xl transition-colors duration-200">
          {/* Left: View Switcher + ENSAYO (+ Add Cue / + Add Section) */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)]">
              {([
                { id: 'waveform', label: 'Waveform' },
                { id: 'mixer', label: 'Matriz 6×3' },
                { id: 'lyrics', label: 'Letras y Acordes' },
              ] as { id: StageSubView; label: string }[]).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubView(t.id)}
                  className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    subView === t.id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-color)]'
                      : 'text-[#8B93A4] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {isEnsayo && (
              <>
                <button
                  type="button"
                  disabled={shieldLocked}
                  onClick={onOpenCustomCues}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[10.5px] font-semibold text-[#E5E7EB] hover:bg-white/[0.09] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3 text-rose-400" />
                  Add Cue
                </button>
                <button
                  type="button"
                  disabled={shieldLocked}
                  onClick={onAddSection}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[10.5px] font-semibold text-[#E5E7EB] hover:bg-white/[0.09] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3 text-amber-400" />
                  Add Section
                </button>
                {onOpenSectionColors && (
                  <button
                    type="button"
                    onClick={onOpenSectionColors}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[10.5px] font-semibold text-[#E5E7EB] hover:bg-white/[0.09] cursor-pointer whitespace-nowrap"
                    title="Configurar reglas globales de color por sección"
                  >
                    <Palette className="w-3 h-3 text-sky-400" />
                    Colores
                  </button>
                )}
              </>
            )}
          </div>

          {/* Center: NEXT section prompt */}
          <div className="text-[11px] font-mono font-bold tracking-wider uppercase text-white/95">
            {vampMode ? (
              <span className="text-emerald-300">VAMP ESPONTÁNEO · PADS &amp; KEYS</span>
            ) : nextSec ? (
              <>
                NEXT: <span className="text-amber-300">{nextSec.shortLabel}</span>{' '}
                <span className="text-[#8B93A4]">
                  [ {barsToNext} {barsToNext === 1 ? 'BAR' : 'BARS'} ]
                </span>
              </>
            ) : (
              <span className="text-[#8B93A4]">FINAL · {activeSec?.shortLabel}</span>
            )}
          </div>

          {/* Right: Vamp, Sync, Zoom, Setup */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleVamp}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer ${
                vampMode
                  ? 'bg-emerald-500 border-emerald-400 text-[#05110B] shadow-[0_0_16px_rgba(16,185,129,0.45)]'
                  : 'bg-white/[0.04] border-white/[0.09] text-[#D1D5DB] hover:text-white'
              }`}
              title="Vamp / Espontáneo (atajo V)"
            >
              <Sparkles className="w-3 h-3" />
              Vamp
            </button>

            {onOpenBusGroups && (
              <button
                type="button"
                onClick={onOpenBusGroups}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-white/[0.04] border border-white/[0.09] text-[#D1D5DB] hover:text-white cursor-pointer"
                title="Configurar Agrupaciones, Colores y Salidas (OUT)"
              >
                <Layers className="w-3 h-3 text-amber-400" />
                Grupos
              </button>
            )}

            {/* Compact Waveform Style Selector (4 Modes) + Color-by-Section Toggle */}
            <select
              value={engineConfig.waveformStyle ?? 'daw-solid'}
              onChange={(e) =>
                onUpdateConfig({ waveformStyle: e.target.value as WaveformVisualStyle })
              }
              title="Estilo visual de Waveform"
              className="h-6 px-1.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[10px] font-semibold text-[#D1D5DB] focus:outline-none cursor-pointer"
            >
              <option value="daw-solid" className="bg-[#13161F]">DAW Sólido</option>
              <option value="rectified" className="bg-[#13161F]">Rectificado</option>
              <option value="led-bars" className="bg-[#13161F]">Barras LED</option>
              <option value="vector-outline" className="bg-[#13161F]">Vectorial</option>
            </select>

            <button
              type="button"
              onClick={() =>
                onUpdateConfig({
                  waveformColorBySection: !(engineConfig.waveformColorBySection ?? true),
                })
              }
              className={`h-6 px-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                (engineConfig.waveformColorBySection ?? true)
                  ? 'bg-cyan-500/15 border-cyan-400/45 text-cyan-200'
                  : 'bg-white/[0.04] border-white/[0.09] text-[#8B93A4] hover:text-white'
              }`}
              title="Activar o desactivar coloreado automático por sección"
            >
              Color
            </button>

            {/* Crisp Waveform Zoom Controls (100% - 600%) */}
            <div className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="w-5 h-5 rounded hover:bg-white/[0.08] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                title="Alejar pista"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel(1)}
                className="px-1.5 text-[10px] font-mono font-bold text-amber-300 tabular-nums cursor-pointer"
                title="Ajustar al 100%"
              >
                {Math.round(zoomLevel * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(6, Number((z + 0.5).toFixed(1))))}
                className="w-5 h-5 rounded hover:bg-white/[0.08] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                title="Acercar pista para corregir errores"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {isEnsayo && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowBandMenu((v) => !v)}
                  className={`p-1.5 rounded-lg border cursor-pointer ${
                    activeBandProfile !== 'normal'
                      ? 'bg-purple-500/25 border-purple-400/50 text-purple-200'
                      : 'bg-white/[0.04] border-white/[0.09] text-[#9CA3AF] hover:text-white'
                  }`}
                  title="Perfiles Band-Member Missing"
                >
                  <Users className="w-3.5 h-3.5" />
                </button>
                {showBandMenu && (
                  <div className="absolute right-0 top-8 z-50 w-52 p-1.5 rounded-xl bg-[#13161F] border border-white/[0.12] shadow-2xl space-y-0.5">
                    {BAND_MEMBER_PROFILES.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectBandProfile(p.id);
                          setShowBandMenu(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer ${
                          activeBandProfile === p.id
                            ? 'bg-purple-500/25 text-white font-bold'
                            : 'text-[#D1D5DB] hover:bg-white/[0.06]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Floating Re-analizar Guía Popover (positioned exactly like official ENSAYO image) */}
        {guidePopover && (
          <div className="absolute right-4 -top-2 z-50">{guidePopover}</div>
        )}

        {subView === 'waveform' && (
          <div className="p-2">
            <WaveformTimeline
              song={activeSong}
              appMode={appMode}
              currentBar={snapshot.currentBar}
              activeSectionId={snapshot.activeSectionId}
              pendingJumpSectionId={snapshot.pendingJumpSectionId}
              loopSectionId={snapshot.loopSectionId}
              loopMode={snapshot.loopMode}
              waveformMode={waveformMode}
              visualStyle={engineConfig.waveformStyle ?? 'daw-solid'}
              colorBySection={engineConfig.waveformColorBySection ?? true}
              sectionColorRules={sectionColorRules}
              zoomLevel={zoomLevel}
              onChangeZoomLevel={setZoomLevel}
              customPeaks={customPeaks}
              disabled={shieldLocked}
              onSeekBar={onSeekBar}
              onClickSection={onJumpSection}
              onCycleLoopSection={onCycleLoopSection}
              onReorderSections={onReorderSections}
              onResizeSectionBoundary={onResizeSectionBoundary}
              onRenameSection={onRenameSection}
              onChangeTrim={onChangeTrim}
              onOpenCustomCues={onOpenCustomCues}
              onFireMasterCue={onFireMasterCue}
              midiLearnMode={midiLearnMode}
              learningAction={learningAction}
              midiMappings={midiMappings}
              onSelectMidiLearnAction={onSelectMidiLearnAction}
              ecoMode={Boolean(engineConfig.ecoAudioMode)}
            />
          </div>
        )}
      </section>

      {/* 3. Main Lower Console */}
      {subView === 'lyrics' ? (
        <div className="flex-1 min-h-0">
          <LyricsTeleprompterView
            song={activeSong}
            currentBar={snapshot.currentBar}
            displayBeat={snapshot.displayBeat}
            isPlaying={snapshot.isPlaying}
            vampMode={vampMode}
            onSeekBar={onSeekBar}
            onPlayPause={onPlayPause}
            onToggleVamp={onToggleVamp}
            onJumpSection={onJumpSection}
            onOpenSync={() => onOpenEq?.('master')}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-hidden">
          {/* Far-Left Vertical Filter Rail (matching official screenshots) */}
          <aside className="hidden lg:flex w-[64px] shrink-0 flex-col gap-1.5 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-1.5 justify-between transition-colors duration-200">
            <div className="flex flex-col gap-1.5">
              {([
                { id: 'all', label: 'All', icon: SlidersHorizontal },
                { id: 'guides', label: 'Guías', icon: Radio },
                { id: 'music', label: 'Música', icon: Music },
                { id: 'vocals', label: 'Voces', icon: Mic },
              ] as { id: RailFilter; label: string; icon: React.ComponentType<{ className?: string }> }[]).map((item) => {
                const Icon = item.icon;
                const active = railFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRailFilter(item.id)}
                    className={`py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 text-[9.5px] font-semibold border transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-color)] text-[var(--accent-color)]'
                        : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#8B93A4] hover:text-white hover:border-white/[0.12]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={onToggleAutoPan}
                className={`py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 text-[9px] font-bold border transition-all cursor-pointer text-center leading-tight ${
                  engineConfig.autoPanEnabled
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#8B93A4] hover:text-white'
                }`}
                title="Auto-Pan L/R (Click/Guía a Izquierda, Música a Derecha)"
              >
                <Waves className="w-3.5 h-3.5" />
                <span>L/R<br />Auto-Pan</span>
              </button>

              {isEnsayo && onOpenArchitecture && (
                <button
                  type="button"
                  onClick={onOpenArchitecture}
                  className="py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 text-[9.5px] font-semibold bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[#8B93A4] hover:text-white cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                  <span>Setup</span>
                </button>
              )}
            </div>
          </aside>

          {/* Center Square Digital Console Faders (or Matriz 6×3) */}
          <div className="flex-1 min-w-0 min-h-0 bg-[#0D1014] border border-[var(--border-subtle)] rounded-none p-2 flex gap-2 overflow-x-auto transition-colors duration-200">
            {subView === 'mixer' ? (
              <div className="flex-1 min-w-0 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2 content-start p-0.5">
                {activeSong.stems.slice(0, 18).map((stem, idx) => {
                  const color = channelColorForStem(stem);
                  const meter = snapshot.meters[stem.id] ?? {
                    rms: 0,
                    peak: 0,
                    peakHold: 0,
                    clipped: false,
                  };
                  return (
                    <div
                      key={stem.id}
                      className={`rounded-none bg-[#12161C] border ${
                        stem.muted ? 'border-rose-400/50' : 'border-white/[0.08]'
                      } p-2 flex flex-col gap-1.5 transition-colors duration-200`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="text-[9px] font-extrabold uppercase truncate px-1.5 py-0.5 rounded-[2px] text-[#090A0D]"
                          style={{ backgroundColor: color }}
                        >
                          {String(idx + 1).padStart(2, '0')} {stem.name}
                        </span>
                        {onRemoveStemChannel && !shieldLocked && (
                          <button
                            type="button"
                            onClick={() => onRemoveStemChannel(stem.id)}
                            className="text-[#6B7280] hover:text-rose-400 cursor-pointer shrink-0"
                            title="Eliminar canal"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-1 min-h-[72px]">
                        <VuMeter
                          orientation="vertical"
                          styleMode={engineConfig.meterStyle ?? 'led-segmented'}
                          reading={meter}
                          dualChannel
                          onResetClip={onResetClips}
                          heightClass="h-14"
                          className="w-4"
                        />
                        <div className="flex-1 flex flex-col gap-1">
                          <input
                            type="range"
                            min={0}
                            max={1.25}
                            step={0.01}
                            disabled={shieldLocked}
                            value={stem.volume}
                            onChange={(e) => {
                              if (shieldLocked) return;
                              onUpdateStem(stem.id, { volume: parseFloat(e.target.value) });
                            }}
                            className="w-full h-1.5 accent-cyan-400 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                          />
                          <div className="flex items-center justify-between text-[9px] font-mono text-[#9CA3AF]">
                            <span>{gainToDbString(stem.muted ? 0 : stem.volume)}</span>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => onUpdateStem(stem.id, { muted: !stem.muted })}
                                className={`px-1.5 py-0.5 rounded-[2px] font-bold cursor-pointer ${
                                  stem.muted ? 'bg-rose-400 text-[#090A0D]' : 'bg-white/[0.06] text-[#9CA3AF]'
                                }`}
                              >
                                M
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdateStem(stem.id, { solo: !stem.solo })}
                                className={`px-1.5 py-0.5 rounded-[2px] font-bold cursor-pointer ${
                                  stem.solo ? 'bg-amber-400 text-[#090A0D]' : 'bg-white/[0.06] text-[#9CA3AF]'
                                }`}
                              >
                                S
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {/* Dashed + Agregar canal Dropzone (matching attached reference) */}
                {onAddStemChannel && (
                  <>
                    <input
                      ref={addChannelInputRef}
                      type="file"
                      accept=".alac,.flac,.aiff,.aif,.wav,.mp3,.aac,.m4a,.ogg,.oga,.wma,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onAddStemChannel(file);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => addChannelInputRef.current?.click()}
                      className="w-[100px] shrink-0 rounded-none border border-dashed border-white/[0.18] hover:border-cyan-400/60 bg-white/[0.015] hover:bg-cyan-500/[0.04] px-2 py-3 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer group"
                      title="Agregar un canal de audio individual al multitrack"
                    >
                      <span className="w-8 h-8 rounded-full bg-white/[0.06] border border-white/[0.12] group-hover:border-cyan-400/50 flex items-center justify-center text-[#9CA3AF] group-hover:text-cyan-300 transition-colors">
                        <Plus className="w-4 h-4" />
                      </span>
                      <span className="text-[10.5px] font-bold text-[#D1D5DB] group-hover:text-white leading-tight">
                        Agregar canal
                      </span>
                      <span className="text-[8px] font-mono tracking-wider text-[#6B7280] leading-relaxed">
                        MP3 · WAV
                        <br />
                        AIFF · M4A
                      </span>
                    </button>
                  </>
                )}

                {visibleStems.map((stem, idx) => {
                  const color = channelColorForStem(stem);
                  const meter = snapshot.meters[stem.id] ?? {
                    rms: 0,
                    peak: 0,
                    peakHold: 0,
                    clipped: false,
                  };
                  const faderPos = gainToFaderPos(stem.volume);
                  const levelPct = Math.max(0, Math.min(100, faderPos / 10));
                  const isClick = stem.role === 'click';
                  const dbLabel = gainToDbString(stem.muted ? 0 : stem.volume, false);

                  const missingPath = missingStemIds?.[stem.id];
                  return (
                    <div
                      key={stem.id}
                      className={`w-[136px] shrink-0 rounded-none bg-[#12161C] border ${
                        missingPath
                          ? 'border-amber-400/80 shadow-[0_0_14px_rgba(245,158,11,0.28)]'
                          : stem.muted
                            ? 'border-rose-400/55'
                            : 'border-white/[0.08]'
                      } px-2 py-2 flex flex-col items-center gap-1.5 transition-colors duration-200`}
                    >
                      {/* Missing audio file visual alert + quick Relocalizar button */}
                      {missingPath && (
                        <div className="w-full rounded-[2px] bg-amber-500/15 border border-amber-400/55 px-1.5 py-1 flex flex-col gap-1">
                          <div
                            className="flex items-center gap-1 text-[8.5px] font-bold text-amber-200 leading-tight"
                            title={`Archivo no encontrado en disco: ${missingPath}`}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400" />
                            <span>Archivo perdido</span>
                          </div>
                          {onRelocateStem && (
                            <button
                              type="button"
                              onClick={() => onRelocateStem(stem.id)}
                              className="w-full py-0.5 px-1 rounded-[2px] bg-amber-400 hover:bg-amber-300 text-[#090A0D] text-[8.5px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                              title="Relocalizar archivo en disco duro"
                            >
                              <FolderSearch className="w-2.5 h-2.5" />
                              Relocalizar
                            </button>
                          )}
                        </div>
                      )}

                      {/* Header: 01 Full readable channel name + × Remove */}
                      <div className="w-full flex items-start justify-between gap-1 leading-tight min-h-[26px]">
                        <div className="flex items-start gap-1 min-w-0">
                          <span className="text-[9.5px] font-mono text-[#7C8598] shrink-0 mt-[1px]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span
                            className="text-[10.5px] font-bold text-white leading-tight break-words"
                            title={stem.name}
                          >
                            {stem.name}
                          </span>
                        </div>
                        {onRemoveStemChannel && !shieldLocked && (
                          <button
                            type="button"
                            onClick={() => onRemoveStemChannel(stem.id)}
                            className="text-[#6B7280] hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                            title={`Eliminar canal ${stem.name}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {/* Dual Slim L/R dBFS Meter + Rectangular Vertical Fader */}
                      <div className="flex-1 w-full flex items-stretch justify-center gap-2.5 min-h-[125px] py-1">
                        <div className="h-full flex items-stretch">
                          <VuMeter
                            orientation="vertical"
                            styleMode={engineConfig.meterStyle ?? 'led-segmented'}
                            reading={meter}
                            dualChannel
                            showScale
                            onResetClip={onResetClips}
                            heightClass="h-full"
                            className="w-10"
                          />
                        </div>

                        <div className="relative h-full w-2.5 rounded-none bg-[#07090C] border border-white/[0.12] flex items-end justify-center overflow-visible">
                          <div
                            className="w-full rounded-none transition-all duration-75"
                            style={{
                              height: `${Math.max(2, levelPct)}%`,
                              background: stem.muted
                                ? 'rgba(107,114,128,0.35)'
                                : isClick
                                  ? 'linear-gradient(180deg, #67E8F9 0%, #0891B2 100%)'
                                  : `linear-gradient(180deg, ${color}FF 0%, ${color}BB 100%)`,
                            }}
                          />
                          {/* 0.0 dB unity notch */}
                          <div
                            className="absolute -inset-x-1 h-px bg-amber-400/45 pointer-events-none"
                            style={{ bottom: '78%' }}
                          />
                          {/* Crisp rectangular white console fader cap */}
                          <div
                            className="absolute w-5 h-2 rounded-[1px] bg-[#E2E8F0] border border-black/60 shadow-[0_1px_5px_rgba(0,0,0,0.85)] pointer-events-none"
                            style={{
                              bottom: `calc(${Math.max(3, Math.min(97, levelPct))}% - 4px)`,
                            }}
                          />
                          <input
                            type="range"
                            min={0}
                            max={1000}
                            step={1}
                            disabled={shieldLocked}
                            value={faderPos}
                            onChange={(e) => {
                              if (shieldLocked) return;
                              onUpdateStem(stem.id, { volume: faderPosToGain(parseFloat(e.target.value)) });
                            }}
                            onDoubleClick={() => {
                              if (shieldLocked) return;
                              onUpdateStem(stem.id, { volume: 1.0 });
                            }}
                            title={`Ganancia de ${stem.name}: ${gainToDbString(stem.volume)} (doble clic = 0.0 dB)`}
                            aria-label={`Volumen de ${stem.name} en dBFS`}
                            className={`absolute -inset-x-3 inset-y-0 opacity-0 [writing-mode:vertical-lr] [direction:rtl] ${
                              shieldLocked ? 'cursor-not-allowed' : 'cursor-ns-resize'
                            }`}
                          />
                        </div>
                      </div>

                      {/* Numeric dBFS Level Readout */}
                      <div
                        className={`text-[10.5px] font-mono font-bold tabular-nums ${
                          stem.muted ? 'text-[#6B7280]' : 'text-[#E5E7EB]'
                        }`}
                        title={`Ganancia: ${gainToDbString(stem.muted ? 0 : stem.volume)}`}
                      >
                        {dbLabel}
                      </div>

                      {/* Square M / S Buttons */}
                      <div className="flex items-center gap-1 w-full justify-center">
                        <button
                          type="button"
                          onClick={() => onUpdateStem(stem.id, { muted: !stem.muted })}
                          className={`flex-1 h-6 rounded-[2px] text-[10px] font-bold border transition-all cursor-pointer ${
                            stem.muted
                              ? 'bg-rose-400 border-rose-300 text-[#090A0D]'
                              : 'bg-[#171C23] border-white/[0.1] text-[#D1D5DB] hover:text-white'
                          }`}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateStem(stem.id, { solo: !stem.solo })}
                          className={`flex-1 h-6 rounded-[2px] text-[10px] font-bold border transition-all cursor-pointer ${
                            stem.solo
                              ? 'bg-amber-400 border-amber-300 text-[#090A0D]'
                              : 'bg-[#171C23] border-white/[0.1] text-[#D1D5DB] hover:text-white'
                          }`}
                        >
                          S
                        </button>
                      </div>

                      {/* Bottom Routing / Group Label (Global) */}
                      <div
                        className="w-full py-0.5 px-1.5 rounded-[2px] text-[8.5px] font-mono uppercase tracking-wider text-white/90 truncate text-center border border-white/[0.08]"
                        style={{ backgroundColor: `${color}2A`, borderColor: `${color}66` }}
                      >
                        {engineConfig.globalRoutingEnabled ? 'Global' : stem.busGroupId}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>

          {/* Right Panel: SETLIST + AMBIENT PAD PLAYER */}
          <aside className="w-full lg:w-[278px] xl:w-[298px] shrink-0 flex flex-col gap-2.5 min-h-0">
            {/* SETLIST Card */}
            <div className="flex-1 min-h-0 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl flex flex-col overflow-hidden transition-colors duration-200">
              <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
                <span className="text-[11px] font-bold tracking-wider uppercase text-[#C3C9D6]">
                  SETLIST ({songs.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={shieldLocked}
                    onClick={() => setShowAddSong((v) => !v)}
                    className="px-2 py-0.5 rounded-md bg-amber-500 text-[#090A0D] text-[9.5px] font-extrabold hover:bg-amber-400 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    title="Agregar canción vacía o importar carpeta multitrack"
                  >
                    + Agregar
                  </button>
                  <button
                    type="button"
                    disabled={shieldLocked}
                    onClick={onAddClickOnlySong}
                    className="px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.1] text-[9px] font-bold text-[#E5E7EB] hover:bg-white/[0.12] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    title="Crear canción solo con Click + Pad generado automáticamente"
                  >
                    +Click
                  </button>
                  <input
                    ref={folderInputRef}
                    type="file"
                    multiple
                    accept=".alac,.flac,.aiff,.aif,.wav,.mp3,.aac,.m4a,.ogg,.oga,.wma,audio/*"
                    webkitdirectory=""
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) onImportFolder(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={shieldLocked || isImportingFolder}
                    onClick={() => folderInputRef.current?.click()}
                    className="p-1 rounded-md bg-white/[0.05] text-[#D1D5DB] hover:text-white disabled:opacity-40 cursor-pointer"
                    title="Importar carpeta local de Multitracks (WAV/MP3/OGG/FLAC/AIFF/M4A)"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {showAddSong && !shieldLocked && (
                <form
                  onSubmit={handleCreateSong}
                  className="p-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-amber-300">
                      Nueva Canción
                    </span>
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                    >
                      <FolderPlus className="w-3 h-3" />
                      Importar carpeta
                    </button>
                  </div>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Nombre de canción..."
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#141923] border border-white/[0.08] text-xs text-white"
                    required
                  />
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={50}
                      max={220}
                      value={newBpm}
                      onChange={(e) => setNewBpm(Number(e.target.value))}
                      title="BPM"
                      className="w-14 px-1.5 py-1 rounded-lg bg-[#141923] border border-white/[0.08] text-xs font-mono text-white"
                    />
                    <select
                      value={newKey}
                      onChange={(e) => setNewKey(e.target.value)}
                      title="Tonalidad"
                      className="w-12 px-1 py-1 rounded-lg bg-[#141923] border border-white/[0.08] text-xs font-mono text-white"
                    >
                      {KEY_NOTES.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newMeter}
                      onChange={(e) => setNewMeter(e.target.value)}
                      title="Métrica"
                      className="w-12 px-1 py-1 rounded-lg bg-[#141923] border border-white/[0.08] text-xs font-mono text-white"
                    >
                      <option value="4/4">4/4</option>
                      <option value="3/4">3/4</option>
                      <option value="6/8">6/8</option>
                    </select>
                    <button
                      type="submit"
                      className="flex-1 rounded-lg bg-amber-400 text-[#090A0D] text-[10.5px] font-bold hover:bg-amber-300 cursor-pointer"
                    >
                      Crear
                    </button>
                  </div>
                </form>
              )}

              <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                {songs.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center p-4 text-center gap-2">
                    <p className="text-[11px] text-[#8B93A4]">
                      Setlist vacío. Agrega una canción o importa una carpeta multitrack.
                    </p>
                    <button
                      type="button"
                      disabled={shieldLocked}
                      onClick={() => folderInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-[#090A0D] text-[11px] font-bold cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      Importar Multitracks
                    </button>
                  </div>
                ) : (
                  songs.map((song, idx) => {
                    const isActive = song.id === activeSong.id;
                    const isConfirmingDelete = confirmDeleteId === song.id;
                    const transLabel =
                      song.transitionMode === 'crossfade'
                        ? '→ Auto | 2s'
                        : song.transitionMode === 'auto'
                          ? '→ Auto'
                          : 'II Stop';

                    return (
                      <div
                        key={song.id}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onSelectSong(song.id);
                        }}
                        className={`w-full px-2 py-2 rounded-xl flex items-center justify-between gap-1.5 transition-all cursor-pointer group ${
                          isActive
                            ? 'bg-white/[0.09] border border-white/[0.14] text-white'
                            : 'bg-transparent border border-transparent text-[#9CA3AF] hover:bg-white/[0.04] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-mono text-[#6B7280] w-3 shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="text-[11.5px] font-semibold truncate">{song.title}</span>
                          {isActive && (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0 font-mono text-[9.5px]">
                          {!isEnsayo && (
                            <>
                              <span className="px-1 py-0.5 rounded bg-white/[0.08] text-white font-bold">
                                {transposeKeyLabel(song.originalKey, song.transposeSemitones)}
                              </span>
                              <span className="text-[#8B93A4] w-5 text-right">{song.bpm}</span>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!shieldLocked) handleCycleTransition(song);
                            }}
                            className={`px-1.5 py-0.5 rounded border text-[8.5px] font-semibold cursor-pointer whitespace-nowrap ${
                              song.transitionMode !== 'stop'
                                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                                : 'bg-white/[0.05] border-white/[0.08] text-[#9CA3AF]'
                            }`}
                            title="Clic para ciclar transición: Stop → Auto → Crossfade"
                          >
                            {transLabel}
                          </button>
                          {!shieldLocked && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isConfirmingDelete) {
                                  onDeleteSong(song.id);
                                  setConfirmDeleteId(null);
                                } else {
                                  setConfirmDeleteId(song.id);
                                }
                              }}
                              onMouseLeave={() => {
                                if (isConfirmingDelete) setConfirmDeleteId(null);
                              }}
                              className={`p-1 rounded transition-colors cursor-pointer ${
                                isConfirmingDelete
                                  ? 'bg-rose-500 text-white font-sans font-bold text-[8.5px] px-1.5'
                                  : 'text-[#6B7280] hover:text-rose-400 hover:bg-rose-500/15 opacity-60 group-hover:opacity-100'
                              }`}
                              title={
                                isConfirmingDelete
                                  ? 'Clic otra vez para confirmar eliminación'
                                  : 'Eliminar canción del Setlist'
                              }
                            >
                              {isConfirmingDelete ? '¿Borrar?' : <Trash2 className="w-3 h-3" />}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Embedded 12-Note Chromatic AMBIENT PAD PLAYER */}
            <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-3 space-y-2.5 shrink-0 transition-colors duration-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Waves
                    className={`w-3.5 h-3.5 ${
                      padState.enabled ? 'text-amber-400' : 'text-[#8B93A4]'
                    }`}
                  />
                  <span className="text-[11px] font-bold tracking-wider uppercase text-[#C3C9D6]">
                    AMBIENT PAD PLAYER
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {onOpenEq && (
                    <button
                      type="button"
                      onClick={() => onOpenEq('pad')}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 transition-all cursor-pointer"
                      title="Abrir EQ 6 Bandas del Pad"
                    >
                      EQ
                    </button>
                  )}
                  {onOpenPadSculpt && (
                    <button
                      type="button"
                      onClick={onOpenPadSculpt}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold bg-white/[0.06] hover:bg-emerald-500/20 border border-white/[0.1] hover:border-emerald-400/40 text-[#C8CFD9] hover:text-emerald-200 transition-all cursor-pointer"
                      title="Modificar Brightness, Shimmer, Warmth, Reverb, Detune, LFO y Pan del Pad"
                    >
                      <SlidersHorizontal className="w-2.5 h-2.5" />
                      FX
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={midiActionHandler('toggle_pads', () => {
                      void ambientPadsEngine.resumeAudio();
                      onChangePad({
                        key: activeKeyNormalized,
                        enabled: !padState.enabled,
                      });
                    })}
                    className={`px-2 py-0.5 rounded-md text-[9px] font-bold border cursor-pointer transition-all ${
                      padState.enabled
                        ? 'bg-amber-400 border-amber-300 text-[#090A0D]'
                        : 'bg-white/[0.05] border-white/[0.1] text-[#B0B7C6]'
                    } ${midiLearnRing('toggle_pads')}`}
                    title={midiLearnMode ? 'MIDI Learn: Ambient Pad ON/OFF' : 'Activar/Desactivar Ambient Pad'}
                  >
                    {padState.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* 12-Note Chromatic Grid (C..B, proper Bb!) */}
              <div className="grid grid-cols-6 gap-1.5">
                {PAD_NOTES.map((note) => {
                  const isActive = padState.enabled && activePadNoteNormalized === note;
                  return (
                    <button
                      key={note}
                      type="button"
                      onClick={() => {
                        void ambientPadsEngine.resumeAudio();
                        onChangePad({
                          key: note,
                          enabled: isActive ? false : true,
                        });
                      }}
                      className={`h-8 rounded-lg text-[11.5px] font-bold border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-color)] text-[var(--accent-color)] shadow-[0_0_16px_var(--accent-soft)]'
                          : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#C8CFD9] hover:border-white/[0.25] hover:text-white'
                      }`}
                    >
                      {note}
                    </button>
                  );
                })}
              </div>

              {/* Texture Preset + LOCK */}
              <div className="flex items-center gap-1.5">
                <select
                  value={padState.presetName ?? PAD_TEXTURE_PRESETS[0].name}
                  onChange={(e) => {
                    const preset = PAD_TEXTURE_PRESETS.find((p) => p.name === e.target.value);
                    if (preset) {
                      onChangePad({
                        presetName: preset.name,
                        style: preset.style,
                        brightness: preset.brightness,
                        crossfadeSec: preset.crossfadeSec,
                      });
                    }
                  }}
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[10.5px] text-[#D1D5DB] truncate"
                >
                  {PAD_TEXTURE_PRESETS.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => onChangePad({ presetLocked: !padState.presetLocked })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] font-bold border transition-all cursor-pointer shrink-0 ${
                    padState.presetLocked
                      ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                      : 'bg-white/[0.04] border-white/[0.1] text-[#9CA3AF] hover:text-white'
                  }`}
                  title="Preset Lock: mantiene el sonido y tono del Pad al cambiar de canción"
                >
                  {padState.presetLocked ? (
                    <Lock className="w-2.5 h-2.5" />
                  ) : (
                    <Unlock className="w-2.5 h-2.5" />
                  )}
                  LOCK
                </button>
              </div>

              {/* Clean White VOL Slider */}
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-[9.5px] font-mono text-[#8B93A4] w-7">VOL</span>
                <div className="relative flex-1 h-4 flex items-center">
                  <div className="w-full h-1 rounded-full bg-white/[0.14]">
                    <div
                      className="h-full rounded-full bg-white/85"
                      style={{
                        width: `${Math.round((padState.muted ? 0 : padState.volume) * 100)}%`,
                      }}
                    />
                  </div>
                  <div
                    className="absolute w-3 h-3 rounded-full bg-white shadow pointer-events-none"
                    style={{
                      left: `calc(${Math.round((padState.muted ? 0 : padState.volume) * 100)}% - 6px)`,
                    }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={padState.muted ? 0 : padState.volume}
                    onChange={(e) =>
                      onChangePad({ volume: parseFloat(e.target.value), muted: false })
                    }
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <span className="text-[9.5px] font-mono tabular-nums text-[#C8CFD9] w-7 text-right">
                  {padState.muted ? '0%' : `${Math.round(padState.volume * 100)}%`}
                </span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
