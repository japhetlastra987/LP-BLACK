import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioWaveform, MonitorSmartphone, Settings, Share, Sparkles } from 'lucide-react';
import {
  nativeAudioBridge,
  NativeLanSyncMessage,
  NativeLanSyncStatus,
} from './bridge/nativeAudioBridge';
import { AmbientPadsPopover } from './components/AmbientPadsPopover';
import { ArchitectureView } from './components/ArchitectureView';
import { BusGroupsModal } from './components/BusGroupsModal';
import { CustomBandCuesModal } from './components/CustomBandCuesModal';
import { GuideAnalyzerPopover } from './components/GuideAnalyzerPopover';
import {
  ImportValidationModal,
  PendingMultitrackImport,
} from './components/ImportValidationModal';
import { LibraryView } from './components/LibraryView';
import { LyricsTeleprompterView } from './components/LyricsTeleprompterView';
import { MedleyBuilderView } from './components/MedleyBuilderView';
import { MidiDmxView } from './components/MidiDmxView';
import { MixerView } from './components/MixerView';
import {
  OnboardingApplyPayload,
  OnboardingWizardModal,
  resolveDiscrete4OutputBus,
} from './components/OnboardingWizardModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { EqTargetId, ParametricEqView } from './components/ParametricEqView';
import { PersonalMonitorView } from './components/PersonalMonitorView';
import { PlaybackSyncModal } from './components/PlaybackSyncModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SectionColorsModal } from './components/SectionColorsModal';
import { SessionRecoveryModal } from './components/SessionRecoveryModal';
import { SettingsModal } from './components/SettingsModal';
import { ShareRehearsalModal } from './components/ShareRehearsalModal';
import { SongMetadataModal } from './components/SongMetadataModal';
import { StageView } from './components/StageView';
import { StageViewLanModal } from './components/StageViewLanModal';
import { SyncHubView } from './components/SyncHubView';
import {
  AUDIO_INTERFACES,
  DEFAULT_AMBIENT_PAD_STATE,
  DEFAULT_MIXER_BUSES,
  LOOPTIMUS_MIDI_MAPPINGS,
  buildOutputBuses,
  computeSmartRoutingMap,
  createBaseStems,
  transposeKeyLabel,
} from './data/defaultSetlist';
import {
  BAND_MEMBER_PROFILES,
  DMX_SECTION_PALETTES,
  buildDefaultLyricsForSong,
} from './data/livePresets';
import {
  DEFAULT_SECTION_COLOR_RULES,
  applyColorRulesToSongs,
  resolveSectionColor,
} from './data/sectionColors';
import { ambientPadsEngine } from './engine/ambientPadsEngine';
import { audioEngine } from './engine/audioEngine';
import { usePlaybackStore } from './hooks/usePlaybackStore';
import { useSetlistStore } from './hooks/useSetlistStore';
import { createDefaultEq } from './engine/eqPresets';
import {
  DEFAULT_FREESTYLER_CONFIG,
  freestylerBridge,
  resolveSectionDmxCommand,
  sendFreeStylerAction,
  testFreeStylerLink,
} from './engine/freestylerBridge';
import { DEFAULT_OBS_CONFIG, obsBridge } from './engine/obsBridge';
import {
  DEFAULT_PROPRESENTER_CONFIG,
  propresenterBridge,
} from './engine/propresenterBridge';
import {
  DEFAULT_QLC_CONFIG,
  resolveQlcSceneAddress,
  sendQlcSceneCue,
  syncQlcConfigToNative,
  triggerQlcBlackoutCue,
} from './engine/qlcBridge';
import {
  analyzeAudioBufferDsp,
  autoGenerateSectionsForSong,
  classifyStemFileName,
  computeSongAutoGain,
  computeStemPeakGain,
  detectExactBpmFromClickBuffer,
  detectRealKeyFromHarmonicBuffers,
  extractMetadataFromName,
} from './engine/dspAnalyzer';
import {
  DetectedVoiceCue,
  SECTION_DICTIONARY,
  analyzeGuideAudioBuffer,
  applyBarOffsetToSections,
  parseGuideTranscriptToSections,
  reanalyzeSongHeuristic,
} from './engine/guideAnalyzer';
import {
  IncomingMidiMessage,
  MidiDeviceInfo,
  midiManager,
} from './engine/midiManager';
import { playbackSync } from './engine/playbackSync';
import { checkForAppUpdate } from './engine/updaterService';
import { smpteGenerator } from './engine/smpteGenerator';
import { speechCueEngine } from './engine/speechCueEngine';
import {
  clearAudioVault,
  createDefaultBundle,
  deleteSongAudioFromVault,
  exportBundleAsJson,
  generateShareCode,
  loadAudioFileFromVault,
  normalizeSong,
  saveAudioFileToVault,
  saveBundleToStorage,
} from './engine/storage';
import {
  AmbientPadState,
  AppMode,
  AudioEngineConfig,
  BandProfileId,
  BusGroupId,
  CustomBandCue,
  DmxPatchFixture,
  ExternalAppStatus,
  FreeStylerConfig,
  MasterCue,
  MedleyBlock,
  MedleySegment,
  MidiActionId,
  QlcStatus,
  MidiDmxCue,
  MixerBusState,
  ObsConfig,
  ProPresenterConfig,
  SectionColorRule,
  SessionRecoveryState,
  SetlistBundle,
  SlideCue,
  SmpteConfig,
  StageServerStatus,
  StageViewSnapshot,
  BusGroupConfig,
  SixBandEqConfig,
  Song,
  SongSection,
  StemRole,
  StemTrack,
  TempoMapPoint,
  WorkspaceView,
} from './types/audio';

const NAV_ITEMS: { id: WorkspaceView; label: string }[] = [
  { id: 'escenario', label: 'Escenario' },
  { id: 'libreria', label: 'Mi Librería' },
  { id: 'medleys', label: 'Medleys' },
  { id: 'mezclador', label: 'Mezclador' },
  { id: 'eq', label: 'EQ' },
  { id: 'sync', label: 'Sync' },
  { id: 'midi', label: 'MIDI / DMX' },
  { id: 'arquitectura', label: 'Nativo' },
];

const EMPTY_FALLBACK_SONG: Song = {
  id: '__empty__',
  title: 'Sin canción cargada',
  artist: '',
  originalBpm: 120,
  bpm: 120,
  timeSignatureNumerator: 4,
  timeSignatureDenominator: 4,
  originalKey: 'C',
  transposeSemitones: 0,
  transitionMode: 'stop',
  autoNextDelayBars: 1,
  fadeInSeconds: 0,
  fadeOutSeconds: 4,
  trimStartBar: 1,
  trimEndBar: 1,
  notes: '',
  tempoMap: [],
  automations: [],
  stems: [],
  sections: [],
  chordProgression: [],
  cues: [],
  totalBars: 1,
};

function inferBusGroup(role: StemRole): BusGroupId {
  if (role === 'click' || role === 'guide') return 'guides';
  if (role === 'drums') return 'drums';
  if (role === 'bass') return 'bass';
  if (role === 'guitar') return 'guitars';
  if (role === 'vocals' || role === 'fx') return 'vocals';
  return 'keys';
}

function applyRoutingMapToSong(
  song: Song,
  routingMap: Record<StemRole, string>
): Song {
  return {
    ...song,
    stems: song.stems.map((st) => {
      const mapped = routingMap[st.role];
      return mapped ? { ...st, outputBusId: mapped } : st;
    }),
  };
}

function detectInitialMode(): 'console' | 'monitor' | 'teleprompter' {
  if (typeof window === 'undefined') return 'console';
  const params = new URLSearchParams(window.location.search);
  const m = params.get('mode');
  if (m === 'monitor') return 'monitor';
  if (m === 'teleprompter') return 'teleprompter';
  return 'console';
}

export default function App() {
  const [appMode, setAppMode] = useState<'console' | 'monitor' | 'teleprompter'>(
    detectInitialMode
  );
  const {
    bundle,
    setBundle,
    activeSongId,
    setActiveSongId,
    activeSong,
    bundleRef,
    activeSongIdRef,
    missingStemIds,
    clearMissingStem,
    verifyBundlePaths,
    loadDemoProject,
    diskHydrated,
  } = useSetlistStore();
  const [activeView, setActiveView] = useState<WorkspaceView>('escenario');
  const [saveNotice, setSaveNotice] = useState(false);

  // Overlays & Live Performance States
  const [padState, setPadState] = useState<AmbientPadState>(DEFAULT_AMBIENT_PAD_STATE);
  const [showPadsPanel, setShowPadsPanel] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showCustomCuesModal, setShowCustomCuesModal] = useState(false);
  const [showSectionColorsModal, setShowSectionColorsModal] = useState(false);
  const [showPlaybackSyncModal, setShowPlaybackSyncModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const onboardingAutoCheckedRef = useRef(false);
  const [showBusGroupsModal, setShowBusGroupsModal] = useState(false);
  const [showStageLanModal, setShowStageLanModal] = useState(false);
  const [pendingRecovery, setPendingRecovery] = useState<SessionRecoveryState | null>(null);
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const [stageServerStatus, setStageServerStatus] = useState<StageServerStatus>(() => ({
    running: false,
    port: 8080,
    localIp: '127.0.0.1',
    url: typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8080',
    lastError: null,
  }));
  const [qlcStatus, setQlcStatus] = useState<QlcStatus>({
    enabled: false,
    autoConnect: true,
    isConnected: false,
    host: '127.0.0.1',
    port: 7700,
    blackoutAddress: '/pulso/blackout',
    lastError: null,
    webApiReachable: false,
  });
  const [qlcBusy, setQlcBusy] = useState(false);
  const [fsAppStatus, setFsAppStatus] = useState<ExternalAppStatus>({
    connected: false,
    connecting: false,
    error: null,
    detail: 'Desconectado',
  });
  const [ppAppStatus, setPpAppStatus] = useState<ExternalAppStatus>({
    connected: false,
    connecting: false,
    error: null,
    detail: 'Desconectado',
  });
  const [obsAppStatus, setObsAppStatus] = useState<ExternalAppStatus>({
    connected: false,
    connecting: false,
    error: null,
    detail: 'Desconectado',
  });
  const manualDisconnectRef = useRef<{
    freestyler: boolean;
    propresenter: boolean;
    obs: boolean;
  }>({
    freestyler: false,
    propresenter: false,
    obs: false,
  });
  const appStatusRef = useRef({
    fsConnected: false,
    fsConnecting: false,
    ppConnected: false,
    ppConnecting: false,
    obsConnected: false,
    obsConnecting: false,
  });
  const [editingLibrarySong, setEditingLibrarySong] = useState<Song | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingMultitrackImport | null>(null);
  const [eqInitialTarget, setEqInitialTarget] = useState<EqTargetId>('master');
  const [proPresenterConnected, setProPresenterConnected] = useState(false);
  const {
    snapshot,
    mdActive,
    setMdActive,
    vampMode,
    setVampMode,
    handleResetClips,
  } = usePlaybackStore({ ecoMode: Boolean(bundle.engineConfig.ecoAudioMode) });
  const [shieldLocked, setShieldLocked] = useState(false);
  const [nativeLanStatus, setNativeLanStatus] = useState<NativeLanSyncStatus | null>(null);
  const [padFadeActive, setPadFadeActive] = useState(false);
  const [padFadeFactor, setPadFadeFactor] = useState(1);
  const [activeBandProfile, setActiveBandProfile] = useState<BandProfileId>('normal');
  const [backupSynced, setBackupSynced] = useState(false);
  const [stageMode, setStageMode] = useState<AppMode>('vivo');
  const [showGuideAnalyzer, setShowGuideAnalyzer] = useState(false);
  const [guideStemId, setGuideStemId] = useState('');
  const [guideSensitivity, setGuideSensitivity] = useState(0.75);
  const [guideBarOffset, setGuideBarOffset] = useState(0);
  const [lastVoiceCues, setLastVoiceCues] = useState<DetectedVoiceCue[]>([]);
  const [lastGuideSummary, setLastGuideSummary] = useState<string | null>(null);
  const [isAnalyzingGuide, setIsAnalyzingGuide] = useState(false);
  const baselineVolumesRef = useRef<Record<string, Record<string, number>>>({});
  const emptySetlistFolderRef = useRef<HTMLInputElement>(null);
  const relocateFileInputRef = useRef<HTMLInputElement>(null);
  const relocateTargetStemIdRef = useRef<string | null>(null);

  const [customPeaks, setCustomPeaks] = useState<Record<string, number[]>>({});
  const [loadingStemId, setLoadingStemId] = useState<string | null>(null);
  const [isImportingFolder, setIsImportingFolder] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Web MIDI state
  const [midiInputs, setMidiInputs] = useState<MidiDeviceInfo[]>([]);
  const [midiOutputs, setMidiOutputs] = useState<MidiDeviceInfo[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState<string | null>(null);
  const [midiError, setMidiError] = useState<string | null>(null);
  const [learningAction, setLearningAction] = useState<MidiActionId | null>(null);
  const [midiLearnMode, setMidiLearnMode] = useState(false);
  const [portableShowStatus, setPortableShowStatus] = useState<string | null>(null);
  const [lastIncoming, setLastIncoming] = useState<IncomingMidiMessage | null>(null);
  const [recentMidiEvents, setRecentMidiEvents] = useState<string[]>([]);

  const learningActionRef = useRef(learningAction);
  const selectedOutputIdRef = useRef(selectedOutputId);
  const padStateRef = useRef(padState);
  const tapTimesRef = useRef<number[]>([]);
  const prevPlayingRef = useRef(false);
  const lastSyncBroadcastRef = useRef(0);
  const lastBackupPingRef = useRef(0);
  const lastReceiverTriggerRef = useRef('');
  const vaultedHydratedRef = useRef(false);

  learningActionRef.current = learningAction;
  selectedOutputIdRef.current = selectedOutputId;
  padStateRef.current = padState;

  const mixerBuses = bundle.mixerBuses ?? DEFAULT_MIXER_BUSES;

  // --- Crash & Power-Loss Session Recovery (`pulso_session_recovery.json`) ---
  const recoveryCheckStartedRef = useRef(false);
  const recoverySaveTimerRef = useRef<number | null>(null);
  const lastStagePushMsRef = useRef<number>(0);
  const lastStageKeyRef = useRef<string>('');

  useEffect(() => {
    if (!diskHydrated || recoveryCheckStartedRef.current) return;
    recoveryCheckStartedRef.current = true;
    let cancelled = false;
    void nativeAudioBridge
      .loadSessionRecovery()
      .then((raw) => {
        if (cancelled) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as SessionRecoveryState;
            if (
              parsed &&
              parsed.clean_exit === false &&
              (parsed.activeSongId || parsed.activeSongTitle) &&
              bundleRef.current.songs.length > 0
            ) {
              setPendingRecovery(parsed);
              void nativeAudioBridge.appendDiagnosticLog(
                'WARN',
                'RECOVERY',
                `Cierre inesperado detectado para "${parsed.activeSongTitle || parsed.setlistName}".`
              );
              return;
            }
          } catch {
            // Corrupt recovery file: ignore and start cleanly
          }
        }
        setRecoveryChecked(true);
      })
      .catch(() => {
        if (!cancelled) setRecoveryChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [diskHydrated, bundleRef]);

  // Auto-open Audio Onboarding Wizard on first launch once library & recovery checks settle
  useEffect(() => {
    if (!diskHydrated || !recoveryChecked || pendingRecovery || onboardingAutoCheckedRef.current) {
      return;
    }
    onboardingAutoCheckedRef.current = true;
    const completed = Boolean(
      bundleRef.current.onboarding_completed ?? bundleRef.current.engineConfig.onboardingCompleted
    );
    if (!completed) {
      setShowOnboardingModal(true);
    }
  }, [diskHydrated, recoveryChecked, pendingRecovery, bundleRef]);

  useEffect(() => {
    if (!diskHydrated || !recoveryChecked || pendingRecovery) return;
    if (recoverySaveTimerRef.current !== null) {
      window.clearTimeout(recoverySaveTimerRef.current);
    }
    recoverySaveTimerRef.current = window.setTimeout(() => {
      const songs = bundleRef.current.songs;
      const idx = Math.max(
        0,
        songs.findIndex((s) => s.id === activeSongId)
      );
      const song = songs[idx] ?? null;
      const busVolumes: Record<string, { volume: number; muted: boolean }> = {};
      for (const b of mixerBuses) {
        busVolumes[b.id] = { volume: b.volume, muted: b.muted };
      }
      const payload: SessionRecoveryState = {
        clean_exit: false,
        savedAt: new Date().toISOString(),
        setlistName: bundle.name,
        activeSongId: song?.id ?? activeSongId,
        activeSongIndex: idx,
        activeSongTitle: song?.title ?? '',
        key: song
          ? transposeKeyLabel(song.originalKey, song.transposeSemitones)
          : 'C',
        transposeSemitones: song?.transposeSemitones ?? 0,
        masterVolume: bundle.engineConfig.masterVolume,
        busVolumes,
        padState: {
          enabled: padState.enabled,
          key: padState.key,
          volume: padState.volume,
          style: padState.style,
          muted: padState.muted,
        },
      };
      void nativeAudioBridge.saveSessionRecovery(JSON.stringify(payload));
    }, 1000);
    return () => {
      if (recoverySaveTimerRef.current !== null) {
        window.clearTimeout(recoverySaveTimerRef.current);
      }
    };
  }, [
    diskHydrated,
    recoveryChecked,
    pendingRecovery,
    activeSongId,
    bundle.name,
    bundle.songs,
    bundle.engineConfig.masterVolume,
    mixerBuses,
    padState.enabled,
    padState.key,
    padState.volume,
    padState.style,
    padState.muted,
    bundleRef,
  ]);

  useEffect(() => {
    const onBeforeUnload = () => {
      void nativeAudioBridge.markSessionCleanExit(true);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const handleRestoreSession = useCallback(() => {
    if (!pendingRecovery) return;
    const songs = bundleRef.current.songs;
    const targetSong =
      songs.find((s) => s.id === pendingRecovery.activeSongId) ??
      songs[pendingRecovery.activeSongIndex] ??
      songs[0];
    if (targetSong) {
      setActiveSongId(targetSong.id);
      if (pendingRecovery.transposeSemitones !== targetSong.transposeSemitones) {
        setBundle((prev) => ({
          ...prev,
          songs: prev.songs.map((s) =>
            s.id === targetSong.id
              ? { ...s, transposeSemitones: pendingRecovery.transposeSemitones }
              : s
          ),
        }));
      }
    }
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        masterVolume:
          typeof pendingRecovery.masterVolume === 'number'
            ? pendingRecovery.masterVolume
            : prev.engineConfig.masterVolume,
      },
      mixerBuses: prev.mixerBuses.map((b) => {
        const saved = pendingRecovery.busVolumes?.[b.id];
        return saved ? { ...b, volume: saved.volume, muted: saved.muted } : b;
      }),
    }));
    if (pendingRecovery.padState) {
      setPadState((prev) => ({
        ...prev,
        enabled: pendingRecovery.padState.enabled,
        key: pendingRecovery.padState.key || prev.key,
        volume: pendingRecovery.padState.volume ?? prev.volume,
        style: pendingRecovery.padState.style || prev.style,
        muted: pendingRecovery.padState.muted ?? prev.muted,
      }));
    }
    void nativeAudioBridge.appendDiagnosticLog(
      'INFO',
      'RECOVERY',
      `Sesión restaurada en "${pendingRecovery.activeSongTitle || targetSong?.title || 'Setlist'}".`
    );
    setPendingRecovery(null);
    setRecoveryChecked(true);
  }, [pendingRecovery, bundleRef, setActiveSongId, setBundle]);

  const handleDiscardRecovery = useCallback(() => {
    setPendingRecovery(null);
    setRecoveryChecked(true);
    void nativeAudioBridge.markSessionCleanExit(true);
  }, []);

  // --- LAN Web Stage View (Musician Confidence Monitor) ---
  useEffect(() => {
    let cancelled = false;
    void nativeAudioBridge.getStageServerStatus().then((st) => {
      if (cancelled) return;
      setStageServerStatus(st);
      if (
        nativeAudioBridge.isTauriNative() &&
        bundleRef.current.engineConfig.stageViewEnabled &&
        !st.running
      ) {
        const port = bundleRef.current.engineConfig.stageViewPort ?? 8080;
        void nativeAudioBridge.startStageServer(port).then((started) => {
          if (!cancelled) setStageServerStatus(started);
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bundleRef]);

  const stageLanSnapshot = useMemo<StageViewSnapshot>(() => {
    const songs = bundle.songs;
    const idx = activeSong ? songs.findIndex((s) => s.id === activeSong.id) : -1;
    const nextSong = idx >= 0 && idx + 1 < songs.length ? songs[idx + 1] : null;
    const rules = bundle.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;

    const currentBar = Math.max(1, Math.floor(snapshot.currentBar || 1));
    const sections = activeSong?.sections ?? [];
    const activeSecIdx = sections.findIndex((sec) => sec.id === snapshot.activeSectionId);
    const activeSec =
      activeSecIdx >= 0
        ? sections[activeSecIdx]
        : sections.find(
            (sec) => currentBar >= sec.startBar && currentBar < sec.startBar + sec.lengthBars
          ) ?? sections[0];
    const resolvedIdx = activeSec ? sections.indexOf(activeSec) : -1;
    const nextSec = resolvedIdx >= 0 && resolvedIdx + 1 < sections.length ? sections[resolvedIdx + 1] : null;
    const barsUntilNext = activeSec
      ? Math.max(0, activeSec.startBar + activeSec.lengthBars - currentBar)
      : 0;

    return {
      songTitle: activeSong?.title ?? 'Pulso en espera',
      songKey: activeSong
        ? transposeKeyLabel(activeSong.originalKey, activeSong.transposeSemitones)
        : '—',
      bpm: activeSong?.bpm ?? 120,
      meter: activeSong
        ? `${activeSong.timeSignatureNumerator}/${activeSong.timeSignatureDenominator}`
        : '4/4',
      activeSection: activeSec ? (activeSec.label || activeSec.shortLabel).toUpperCase() : 'LISTO',
      activeSectionColor: activeSec
        ? resolveSectionColor(activeSec.label || activeSec.shortLabel, rules, '#F59E0B')
        : '#F59E0B',
      nextSection: nextSec ? (nextSec.label || nextSec.shortLabel).toUpperCase() : '',
      barsUntilNext,
      currentBar,
      totalBars: Math.max(1, activeSong?.totalBars ?? 1),
      displayBeat: Math.max(1, snapshot.displayBeat || 1),
      isPlaying: Boolean(snapshot.isPlaying),
      vampMode: Boolean(vampMode),
      nextSongTitle: nextSong?.title ?? 'Fin del setlist',
      nextSongKey: nextSong
        ? transposeKeyLabel(nextSong.originalKey, nextSong.transposeSemitones)
        : '',
      lyricsLines: (activeSong?.lyrics ?? []).map((ln) => ({
        sectionTag: ln.sectionTag,
        bar: Math.max(1, Math.floor(ln.bar || 1)),
        chords: ln.chords ?? '',
        text: ln.text ?? '',
        noteSinger: ln.noteSinger,
        noteGuitar: ln.noteGuitar,
        noteKeys: ln.noteKeys,
        noteMd: ln.noteDrums,
      })),
    };
  }, [bundle.songs, bundle.sectionColorRules, activeSong, snapshot.currentBar, snapshot.activeSectionId, snapshot.displayBeat, snapshot.isPlaying, vampMode]);

  useEffect(() => {
    if (!stageServerStatus.running) return;
    const semanticKey = `${stageLanSnapshot.songTitle}|${stageLanSnapshot.activeSection}|${stageLanSnapshot.currentBar}|${stageLanSnapshot.isPlaying}|${stageLanSnapshot.vampMode}`;
    const now = performance.now();
    if (semanticKey === lastStageKeyRef.current && now - lastStagePushMsRef.current < 220) {
      return;
    }
    lastStageKeyRef.current = semanticKey;
    lastStagePushMsRef.current = now;
    void nativeAudioBridge.updateStageServerState(stageLanSnapshot);
  }, [stageServerStatus.running, stageLanSnapshot]);

  const handleStartStageLan = useCallback(
    async (port: number) => {
      const next = await nativeAudioBridge.startStageServer(port);
      setStageServerStatus(next);
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          stageViewPort: port,
          stageViewEnabled: next.running,
        },
      }));
      if (next.running) {
        void nativeAudioBridge.updateStageServerState(stageLanSnapshot);
        void nativeAudioBridge.appendDiagnosticLog(
          'INFO',
          'STAGE_LAN',
          `Servidor Stage View iniciado en ${next.url}`
        );
      }
    },
    [setBundle, stageLanSnapshot]
  );

  const handleStopStageLan = useCallback(async () => {
    await nativeAudioBridge.stopStageServer();
    setStageServerStatus((prev) => ({ ...prev, running: false, lastError: null }));
    setBundle((prev) => ({
      ...prev,
      engineConfig: { ...prev.engineConfig, stageViewEnabled: false },
    }));
  }, [setBundle]);

  // Default selected Guide stem whenever activeSong changes
  useEffect(() => {
    if (!activeSong) return;
    const preferred =
      activeSong.stems.find((s) => s.role === 'guide') ??
      activeSong.stems.find((s) => s.role === 'click') ??
      activeSong.stems[0];
    if (preferred && !activeSong.stems.some((s) => s.id === guideStemId)) {
      setGuideStemId(preferred.id);
    }
  }, [activeSong, guideStemId]);

  // Silent background auto-update check on startup (Tauri v2 desktop only)
  useEffect(() => {
    if (!nativeAudioBridge.isTauriNative()) return;
    void checkForAppUpdate({ autoInstall: true });
  }, []);

  // Hydrate persisted audio blobs from IndexedDB once on startup so Mi Librería & Setlist retain playable audio
  useEffect(() => {
    if (vaultedHydratedRef.current) return;
    vaultedHydratedRef.current = true;
    const allSongs = Array.from(
      new Map([...(bundleRef.current.library ?? []), ...bundleRef.current.songs].map((s) => [s.id, s])).values()
    );
    if (allSongs.length === 0) return;

    void (async () => {
      const restoredPeaks: Record<string, number[]> = {};
      for (const song of allSongs) {
        for (const stem of song.stems) {
          if (!stem.hasCustomFile || audioEngine.hasCustomBuffer(stem.id)) continue;
          const rec = await loadAudioFileFromVault(stem.id);
          if (rec?.blob) {
            try {
              const info = await audioEngine.loadCustomAudioBlob(stem.id, rec.blob);
              restoredPeaks[stem.id] = info.peaks;
            } catch {
              // skip unreadable blob
            }
          }
        }
      }
      if (Object.keys(restoredPeaks).length > 0) {
        setCustomPeaks((prev) => ({ ...prev, ...restoredPeaks }));
      }
      const active = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current) ?? bundleRef.current.songs[0];
      if (active?.isMedley) {
        audioEngine.hydrateMedleyBuffers(active, allSongs);
      }
    })();
  }, []);

  // Sync song to engine (and hydrate Medley segment buffers from Mi Librería + Setlist)
  useEffect(() => {
    if (activeSong) {
      if (activeSong.isMedley) {
        const allKnown = Array.from(
          new Map([...(bundleRef.current.library ?? []), ...bundleRef.current.songs].map((s) => [s.id, s])).values()
        );
        audioEngine.hydrateMedleyBuffers(activeSong, allKnown);
      }
      audioEngine.loadSong(activeSong, false);
      audioEngine.updateSongParams(activeSong);
    }
  }, [activeSong]);

  // Hot-update Master gain ONLY (decoupled from song loading, bus sync, or playback restarts)
  useEffect(() => {
    const raw = Number(bundle.engineConfig.masterVolume);
    const safeGain = Number.isFinite(raw) ? Math.max(0, Math.min(2, raw)) : 1.0;
    audioEngine.setMasterVolume(safeGain);
    void nativeAudioBridge.setMasterVolume(safeGain);
  }, [bundle.engineConfig.masterVolume]);

  // Sync global engine config (quantize, guide language, click, count-in, receiver mute, theme, WS relay)
  useEffect(() => {
    const cfg = bundle.engineConfig;
    audioEngine.setQuantizeMode(cfg.quantizeMode);
    audioEngine.setGuideLanguage(cfg.guideLanguage);
    audioEngine.setClickConfig(
      cfg.clickSubdivision,
      cfg.clickAccentEnabled,
      cfg.clickSub18Volume ?? 0,
      cfg.clickSub16Volume ?? 0,
      cfg.clickSoundStyle ?? 'rim'
    );
    audioEngine.setCountInEnabled(Boolean(cfg.countInEnabled));
    const isReceiver = cfg.syncRole === 'receiver';
    audioEngine.setReceiverMute(isReceiver);
    ambientPadsEngine.setReceiverMute(isReceiver);
    audioEngine.setFreeStylerConfig(cfg.freeStyler ?? DEFAULT_FREESTYLER_CONFIG);
    playbackSync.configureWsRelay(cfg.syncWsUrl ?? '');

    audioEngine.setAutoGainEnabled(cfg.autoGainEnabled ?? true);
    audioEngine.setMdTalkbackConfig(cfg.mdTalkbackDeviceId, cfg.mdTalkbackDuckDb ?? -8);

    // Apply Theme class on <html> (all 10 handcrafted themes)
    const html = document.documentElement;
    html.classList.remove(
      'theme-dark',
      'theme-light',
      'theme-contrast',
      'theme-midnight',
      'theme-amber',
      'theme-rustic',
      'theme-neon',
      'theme-nordic',
      'theme-vintage',
      'theme-emerald'
    );
    const chosen = cfg.appTheme ?? 'dark';
    const resolved =
      chosen === 'auto'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : chosen;
    html.classList.add(`theme-${resolved}`);
  }, [
    bundle.engineConfig.quantizeMode,
    bundle.engineConfig.guideLanguage,
    bundle.engineConfig.clickSubdivision,
    bundle.engineConfig.clickAccentEnabled,
    bundle.engineConfig.clickSub18Volume,
    bundle.engineConfig.clickSub16Volume,
    bundle.engineConfig.clickSoundStyle,
    bundle.engineConfig.countInEnabled,
    bundle.engineConfig.syncRole,
    bundle.engineConfig.syncWsUrl,
    bundle.engineConfig.appTheme,
    bundle.engineConfig.freeStyler,
    bundle.engineConfig.autoGainEnabled,
    bundle.engineConfig.mdTalkbackDeviceId,
    bundle.engineConfig.mdTalkbackDuckDb,
  ]);

  useEffect(() => {
    audioEngine.setMixerBuses(mixerBuses);
  }, [mixerBuses]);

  useEffect(() => {
    void syncQlcConfigToNative(bundle.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG);
  }, [bundle.engineConfig.qlcOsc]);

  // Listen for live QLC+ connection changes from Rust 5s monitor & manual commands
  useEffect(() => {
    let disposed = false;
    void nativeAudioBridge.getQlcStatus().then((st) => {
      if (!disposed && st) setQlcStatus(st);
    });
    let unlisten: (() => void) | null = null;
    void nativeAudioBridge
      .listenEvent<QlcStatus>('qlc-status-changed', (st) => {
        if (!disposed && st) {
          setQlcStatus(st);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleQlcConnect = useCallback(async () => {
    setQlcBusy(true);
    try {
      const cfg = bundleRef.current.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG;
      await syncQlcConfigToNative({ ...cfg, enabled: true });
      const st = await nativeAudioBridge.connectQlc();
      setQlcStatus(st);
      if (st.isConnected) {
        setBundle((prev) => ({
          ...prev,
          engineConfig: {
            ...prev.engineConfig,
            qlcOsc: {
              ...(prev.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG),
              enabled: true,
            },
          },
        }));
      }
    } finally {
      setQlcBusy(false);
    }
  }, [setBundle]);

  const handleQlcDisconnect = useCallback(async () => {
    setQlcBusy(true);
    try {
      const st = await nativeAudioBridge.disconnectQlc();
      setQlcStatus(st);
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          qlcOsc: {
            ...(prev.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG),
            enabled: false,
          },
        },
      }));
    } finally {
      setQlcBusy(false);
    }
  }, [setBundle]);

  const handleQlcToggleAutoConnect = useCallback(
    async (enabled: boolean) => {
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          qlcOsc: {
            ...(prev.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG),
            autoConnect: enabled,
          },
        },
      }));
      const st = await nativeAudioBridge.setQlcAutoConnect(enabled);
      setQlcStatus(st);
    },
    [setBundle]
  );

  const handleUpdateQlc = useCallback(
    (patch: Partial<typeof DEFAULT_QLC_CONFIG>) => {
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          qlcOsc: {
            ...(prev.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG),
            ...patch,
          },
        },
      }));
    },
    [setBundle]
  );

  const appendMidiLog = useCallback((entry: string) => {
    const time = new Date().toLocaleTimeString('es-ES', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setRecentMidiEvents((prev) => [`[${time}] ${entry}`, ...prev].slice(0, 24));
  }, []);

  const handleFsConnect = useCallback(async (silent = false) => {
    manualDisconnectRef.current.freestyler = false;
    appStatusRef.current.fsConnecting = true;
    setFsAppStatus((prev) => ({ ...prev, connecting: true, error: null, detail: 'Conectando TCP…' }));
    try {
      const cfg = bundleRef.current.engineConfig.freeStyler ?? DEFAULT_FREESTYLER_CONFIG;
      const res = await testFreeStylerLink(cfg.host, cfg.port);
      appStatusRef.current.fsConnected = res.ok;
      setFsAppStatus({
        connected: res.ok,
        connecting: false,
        error: res.ok ? null : res.message,
        detail: res.message,
      });
      if (res.ok) {
        setBundle((prev) => ({
          ...prev,
          engineConfig: {
            ...prev.engineConfig,
            freeStyler: { ...(prev.engineConfig.freeStyler ?? DEFAULT_FREESTYLER_CONFIG), enabled: true },
          },
        }));
      }
      if (!silent) appendMidiLog(`FreeStyler DMX: ${res.message}`);
    } finally {
      appStatusRef.current.fsConnecting = false;
    }
  }, [appendMidiLog, setBundle]);

  const handleFsDisconnect = useCallback(() => {
    manualDisconnectRef.current.freestyler = true;
    appStatusRef.current.fsConnected = false;
    setFsAppStatus({ connected: false, connecting: false, error: null, detail: 'Desconectado manualmente' });
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        freeStyler: { ...(prev.engineConfig.freeStyler ?? DEFAULT_FREESTYLER_CONFIG), enabled: false },
      },
    }));
    appendMidiLog('FreeStyler DMX desconectado.');
  }, [appendMidiLog, setBundle]);

  const handleFsToggleAutoConnect = useCallback(
    (enabled: boolean) => {
      if (enabled) manualDisconnectRef.current.freestyler = false;
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          freeStyler: { ...(prev.engineConfig.freeStyler ?? DEFAULT_FREESTYLER_CONFIG), autoConnect: enabled },
        },
      }));
    },
    [setBundle]
  );

  const handlePpConnect = useCallback(async (silent = false) => {
    manualDisconnectRef.current.propresenter = false;
    appStatusRef.current.ppConnecting = true;
    setPpAppStatus((prev) => ({ ...prev, connecting: true, error: null, detail: 'Conectando API LAN…' }));
    try {
      const cfg = bundleRef.current.engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;
      const res = await propresenterBridge.testConnection(cfg);
      appStatusRef.current.ppConnected = res.ok;
      setProPresenterConnected(res.ok);
      setPpAppStatus({
        connected: res.ok,
        connecting: false,
        error: res.ok ? null : res.message,
        detail: res.message,
      });
      if (res.ok) {
        setBundle((prev) => ({
          ...prev,
          engineConfig: {
            ...prev.engineConfig,
            proPresenter: { ...(prev.engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG), enabled: true },
          },
        }));
      }
      if (!silent) appendMidiLog(`ProPresenter: ${res.message}`);
    } finally {
      appStatusRef.current.ppConnecting = false;
    }
  }, [appendMidiLog, setBundle]);

  const handlePpDisconnect = useCallback(() => {
    manualDisconnectRef.current.propresenter = true;
    appStatusRef.current.ppConnected = false;
    setProPresenterConnected(false);
    setPpAppStatus({ connected: false, connecting: false, error: null, detail: 'Desconectado manualmente' });
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        proPresenter: { ...(prev.engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG), enabled: false },
      },
    }));
    appendMidiLog('ProPresenter desconectado.');
  }, [appendMidiLog, setBundle]);

  const handlePpToggleAutoConnect = useCallback(
    (enabled: boolean) => {
      if (enabled) manualDisconnectRef.current.propresenter = false;
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          proPresenter: { ...(prev.engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG), autoConnect: enabled },
        },
      }));
    },
    [setBundle]
  );

  const handleObsConnect = useCallback(async (silent = false) => {
    manualDisconnectRef.current.obs = false;
    appStatusRef.current.obsConnecting = true;
    setObsAppStatus((prev) => ({ ...prev, connecting: true, error: null, detail: 'Conectando OBS WS…' }));
    try {
      const cfg = bundleRef.current.engineConfig.obs ?? DEFAULT_OBS_CONFIG;
      const res = await obsBridge.connect(cfg);
      appStatusRef.current.obsConnected = res.ok;
      setObsAppStatus({
        connected: res.ok,
        connecting: false,
        error: res.ok ? null : res.message,
        detail: res.message,
      });
      if (res.ok) {
        setBundle((prev) => ({
          ...prev,
          engineConfig: {
            ...prev.engineConfig,
            obs: {
              ...(prev.engineConfig.obs ?? DEFAULT_OBS_CONFIG),
              enabled: true,
              availableScenes: res.scenes.length > 0 ? res.scenes : prev.engineConfig.obs?.availableScenes,
            },
          },
        }));
      }
      if (!silent) appendMidiLog(`OBS Studio: ${res.message}`);
    } finally {
      appStatusRef.current.obsConnecting = false;
    }
  }, [appendMidiLog, setBundle]);

  const handleObsDisconnect = useCallback(() => {
    manualDisconnectRef.current.obs = true;
    obsBridge.disconnect();
    appStatusRef.current.obsConnected = false;
    setObsAppStatus({ connected: false, connecting: false, error: null, detail: 'Desconectado manualmente' });
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        obs: { ...(prev.engineConfig.obs ?? DEFAULT_OBS_CONFIG), enabled: false },
      },
    }));
    appendMidiLog('OBS Studio desconectado.');
  }, [appendMidiLog, setBundle]);

  const handleObsToggleAutoConnect = useCallback(
    (enabled: boolean) => {
      if (enabled) manualDisconnectRef.current.obs = false;
      setBundle((prev) => ({
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          obs: { ...(prev.engineConfig.obs ?? DEFAULT_OBS_CONFIG), autoConnect: enabled },
        },
      }));
    },
    [setBundle]
  );

  const handleConnectAllApps = useCallback(async () => {
    await Promise.allSettled([
      handleQlcConnect(),
      handleFsConnect(),
      handlePpConnect(),
      handleObsConnect(),
    ]);
  }, [handleFsConnect, handleObsConnect, handlePpConnect, handleQlcConnect]);

  const handleDisconnectAllApps = useCallback(async () => {
    handleFsDisconnect();
    handlePpDisconnect();
    handleObsDisconnect();
    await handleQlcDisconnect();
  }, [handleFsDisconnect, handleObsDisconnect, handlePpDisconnect, handleQlcDisconnect]);

  // Lightweight 5s background auto-connect loop for FreeStyler, ProPresenter & OBS (never touches audio thread)
  useEffect(() => {
    const attemptAll = () => {
      const cfg = bundleRef.current.engineConfig;
      const fsCfg = cfg.freeStyler ?? DEFAULT_FREESTYLER_CONFIG;
      if (
        (fsCfg.autoConnect !== false) &&
        !appStatusRef.current.fsConnected &&
        !appStatusRef.current.fsConnecting &&
        !manualDisconnectRef.current.freestyler
      ) {
        void handleFsConnect(true);
      }
      const ppCfg = cfg.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;
      if (
        (ppCfg.autoConnect !== false) &&
        !appStatusRef.current.ppConnected &&
        !appStatusRef.current.ppConnecting &&
        !manualDisconnectRef.current.propresenter
      ) {
        void handlePpConnect(true);
      }
      const obsCfg = cfg.obs ?? DEFAULT_OBS_CONFIG;
      if (
        (obsCfg.autoConnect !== false) &&
        !appStatusRef.current.obsConnected &&
        !appStatusRef.current.obsConnecting &&
        !manualDisconnectRef.current.obs
      ) {
        void handleObsConnect(true);
      }
    };

    const initialTimer = window.setTimeout(attemptAll, 1200);
    const interval = window.setInterval(attemptAll, 5000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [handleFsConnect, handleObsConnect, handlePpConnect]);

  useEffect(() => {
    audioEngine.setVampMode(vampMode);
    if (vampMode) {
      // Automatically engage Ambient Pad in the active song's key during Espontáneo / Vamp
      const curSong = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      if (curSong) {
        const keyNow = transposeKeyLabel(curSong.originalKey, curSong.transposeSemitones);
        void ambientPadsEngine.resumeAudio();
        setPadState((prev) => ({
          ...prev,
          enabled: true,
          muted: false,
          key: keyNow,
        }));

        const qlcCfg = bundleRef.current.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG;
        if (qlcCfg.enabled) {
          const curBar = audioEngine.getSnapshot().currentBar;
          const sorted = [...curSong.sections].sort((a, b) => a.startBar - b.startBar);
          let activeAddr = '';
          for (const sec of sorted) {
            if (sec.startBar <= curBar + 0.001) {
              const candidate = resolveQlcSceneAddress(sec);
              if (candidate) activeAddr = candidate;
            }
          }
          if (!activeAddr) activeAddr = resolveQlcSceneAddress(curSong);
          if (activeAddr) {
            void sendQlcSceneCue(qlcCfg, activeAddr, false);
          }
        }
      }
    }
  }, [vampMode]);

  // Live Protection: Wake-Lock (OS-native in Tauri + Screen Wake Lock API in browser)
  useEffect(() => {
    const enabled = bundle.engineConfig.wakeLockEnabled ?? true;
    if (nativeAudioBridge.isTauriNative()) {
      void nativeAudioBridge.setWakeLock(enabled);
    }
    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const nav = typeof navigator !== 'undefined' ? (navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    }) : null;
    if (enabled && nav?.wakeLock?.request) {
      nav.wakeLock
        .request('screen')
        .then((lock) => {
          if (cancelled) {
            void lock.release().catch(() => {});
          } else {
            sentinel = lock;
          }
        })
        .catch(() => {
          // Wake lock not permitted in current iframe/state
        });
    }
    return () => {
      cancelled = true;
      if (sentinel) void sentinel.release().catch(() => {});
      if (nativeAudioBridge.isTauriNative() && !enabled) {
        void nativeAudioBridge.setWakeLock(false);
      }
    };
  }, [bundle.engineConfig.wakeLockEnabled]);

  // Live Protection: Background RAM preload of the NEXT song in the setlist (0ms switch)
  useEffect(() => {
    const idx = bundle.songs.findIndex((s) => s.id === activeSongId);
    const nextSong = idx >= 0 && idx + 1 < bundle.songs.length ? bundle.songs[idx + 1] : null;
    if (!nextSong || nextSong.isMedley) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (nativeAudioBridge.isTauriNative()) {
        const buses = buildOutputBuses(bundle.engineConfig.outputChannelCount);
        const entries = nextSong.stems
          .filter((st) => Boolean(st.nativeFilePath && !missingStemIds[st.id]))
          .map((st) => {
            const bus = buses.find((b) => b.id === st.outputBusId);
            const ch = bus?.channelIndices ?? [0, 1];
            return [st.id, st.nativeFilePath!, ch] as [string, string, number[]];
          });
        if (entries.length > 0) {
          void nativeAudioBridge.preloadNextSong(nextSong.id, entries);
        }
        return;
      }
      void (async () => {
        for (const st of nextSong.stems) {
          if (cancelled) return;
          if (!st.hasCustomFile || audioEngine.hasCustomBuffer(st.id)) continue;
          const record = await loadAudioFileFromVault(st.id).catch(() => null);
          if (record?.blob && !cancelled) {
            await audioEngine.loadCustomAudioBlob(st.id, record.blob).catch(() => {});
          }
        }
      })();
    }, snapshot.isPlaying ? 300 : 900);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeSongId,
    bundle.songs,
    bundle.engineConfig.outputChannelCount,
    missingStemIds,
    snapshot.isPlaying,
  ]);

  // Remote MD View Commands (from Tablet Teleprompter via BroadcastChannel/WS/LAN)
  useEffect(() => {
    const handleRemoteMd = (action: string, sectionId?: string, bar?: number) => {
      const curSong = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      if (action === 'play_pause') {
        executeMidiActionRef.current('play_stop');
      } else if (action === 'toggle_vamp') {
        executeMidiActionRef.current('toggle_vamp');
      } else if (action === 'seek_bar' && typeof bar === 'number') {
        audioEngine.seekToBar(bar);
      } else if (action === 'jump_section' && sectionId) {
        audioEngine.requestSectionJump(sectionId);
      } else if (action === 'repeat_chorus' && curSong) {
        const sec =
          (sectionId ? curSong.sections.find((s) => s.id === sectionId) : undefined) ??
          curSong.sections.find((s) => /coro|chorus|^c\d*$/i.test(s.label || s.shortLabel));
        if (sec) audioEngine.requestSectionJump(sec.id);
      } else if (action === 'jump_bridge' && curSong) {
        const sec =
          (sectionId ? curSong.sections.find((s) => s.id === sectionId) : undefined) ??
          curSong.sections.find((s) => /puente|bridge|^b\d*$/i.test(s.label || s.shortLabel));
        if (sec) audioEngine.requestSectionJump(sec.id);
      }
    };

    const unsubLocal = playbackSync.subscribeMdCommands((cmd) => {
      handleRemoteMd(cmd.action, cmd.sectionId, cmd.bar);
    });

    let unsubTauri: (() => void) | null = null;
    if (nativeAudioBridge.isTauriNative()) {
      void import('@tauri-apps/api/event')
        .then(({ listen }) =>
          listen<{ action?: string; sectionId?: string; bar?: number }>(
            'pulso://lan-md-command',
            (ev) => {
              if (ev.payload?.action) {
                handleRemoteMd(ev.payload.action, ev.payload.sectionId, ev.payload.bar);
              }
            }
          )
        )
        .then((fn) => {
          unsubTauri = fn;
        })
        .catch(() => {});
    }

    return () => {
      unsubLocal();
      if (unsubTauri) unsubTauri();
    };
  }, []);

  // Sync Ambient Pads engine (respecting mute!)
  useEffect(() => {
    ambientPadsEngine.applyState({
      ...padState,
      volume: padState.muted ? 0 : padState.volume,
    });
    if (padState.eq) {
      ambientPadsEngine.setEq(padState.eq);
    }
  }, [padState]);

  // Sync persisted Master 6-band EQ with audio engine
  useEffect(() => {
    if (bundle.masterEq) {
      audioEngine.setMasterEq(bundle.masterEq);
    }
  }, [bundle.masterEq]);

  // Sync SMPTE LTC audio timecode generator with transport
  useEffect(() => {
    const smpte = bundle.engineConfig.smpte;
    if (snapshot.isPlaying && smpte.enabled) {
      if (!prevPlayingRef.current || !smpteGenerator.isRunning()) {
        smpteGenerator.start(smpte, snapshot.elapsedSeconds);
      } else {
        smpteGenerator.setVolume(smpte.volume);
      }
    } else if (smpteGenerator.isRunning()) {
      smpteGenerator.stop();
    }
    prevPlayingRef.current = snapshot.isPlaying;
  }, [
    snapshot.isPlaying,
    snapshot.elapsedSeconds,
    bundle.engineConfig.smpte,
  ]);

  useEffect(() => {
    return () => {
      smpteGenerator.stop();
      speechCueEngine.stop();
    };
  }, []);

  // Listen for Playback Sync heartbeats from companion tabs / backup laptops
  useEffect(() => {
    const unsub = playbackSync.subscribe((payload) => {
      if (bundleRef.current.shareCode && payload.shareCode !== bundleRef.current.shareCode) {
        return;
      }
      lastBackupPingRef.current = Date.now();
      setBackupSynced(true);
    });
    const timer = window.setInterval(() => {
      if (lastBackupPingRef.current && Date.now() - lastBackupPingRef.current > 3500) {
        setBackupSynced(false);
      }
    }, 1000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  // Broadcast live transport snapshot over local BroadcastChannel (~8 Hz)
  useEffect(() => {
    if (!activeSong || appMode !== 'console') return;
    const now = performance.now();
    if (now - lastSyncBroadcastRef.current < 120) return;
    lastSyncBroadcastRef.current = now;

    const sec = activeSong.sections.find((s) => s.id === snapshot.activeSectionId);
    playbackSync.broadcast({
      shareCode: bundle.shareCode ?? 'PULSO-LIVE',
      isPlaying: snapshot.isPlaying,
      songId: activeSong.id,
      songTitle: activeSong.title,
      originalKey: activeSong.originalKey,
      transposeSemitones: activeSong.transposeSemitones,
      bpm: activeSong.bpm,
      currentBar: snapshot.currentBar,
      currentTime: snapshot.elapsedSeconds,
      currentSection: sec?.label ?? '',
      displayBar: snapshot.displayBar,
      displayBeat: snapshot.displayBeat,
      activeSectionId: snapshot.activeSectionId,
      activeSectionLabel: sec?.label ?? '',
      vampMode,
      mdActive,
      songSnapshot: {
        id: activeSong.id,
        title: activeSong.title,
        originalKey: activeSong.originalKey,
        transposeSemitones: activeSong.transposeSemitones,
        bpm: activeSong.bpm,
        totalBars: activeSong.totalBars,
        sections: activeSong.sections,
        lyrics: activeSong.lyrics,
        stems: activeSong.stems,
      },
    });
  }, [activeSong, appMode, bundle.shareCode, mdActive, snapshot, vampMode]);

  const handleSelectSong = useCallback((songId: string, autoPlay = false) => {
    const cfg = bundleRef.current.engineConfig;
    const rawTarget = bundleRef.current.songs.find((s) => s.id === songId);
    if (!rawTarget) return;

    const target = cfg.globalRoutingEnabled
      ? applyRoutingMapToSong(rawTarget, cfg.globalRoutingMap)
      : rawTarget;

    // Respect Pad Preset Lock when switching songs
    if (!padStateRef.current.presetLocked) {
      const rootKey = target.originalKey.endsWith('m')
        ? target.originalKey.slice(0, -1)
        : target.originalKey;
      setPadState((p) => ({ ...p, key: rootKey }));
    }

    if (target.isMedley) {
      const allKnown = Array.from(
        new Map([...(bundleRef.current.library ?? []), ...bundleRef.current.songs].map((s) => [s.id, s])).values()
      );
      audioEngine.hydrateMedleyBuffers(target, allKnown);
    }

    audioEngine.stopAndRewind();
    setActiveSongId(songId);
    audioEngine.loadSong(target, true);

    // Sync active QLC+ OSC scene on song change (deduplicated against toggle-off)
    const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
    if (qlcCfg.enabled) {
      const firstSecAddr = target.sections
        .map((s) => resolveQlcSceneAddress(s))
        .find(Boolean);
      const targetAddr = resolveQlcSceneAddress(target) || firstSecAddr || '';
      if (targetAddr) {
        void sendQlcSceneCue(qlcCfg, targetAddr, false).then((res) => {
          if (!res.skipped) appendMidiLog(`QLC+ OSC [${target.title}] → ${res.message}`);
        });
      }
    }
    if (autoPlay) {
      window.setTimeout(() => audioEngine.play(), 40);
    }
  }, [appendMidiLog]);

  const handleNextSong = useCallback(
    (autoPlay = false) => {
      const songs = bundleRef.current.songs;
      const idx = songs.findIndex((s) => s.id === activeSongIdRef.current);
      if (idx === -1) return;
      const next = songs[(idx + 1) % songs.length];

      if (nativeAudioBridge.isTauriNative()) {
        void nativeAudioBridge.swapToNextDeck().then((swappedSongId) => {
          if (swappedSongId) {
            const swappedTarget = bundleRef.current.songs.find((s) => s.id === swappedSongId);
            if (swappedTarget) {
              const cfg = bundleRef.current.engineConfig;
              const target = cfg.globalRoutingEnabled
                ? applyRoutingMapToSong(swappedTarget, cfg.globalRoutingMap)
                : swappedTarget;
              if (!padStateRef.current.presetLocked) {
                const rootKey = target.originalKey.endsWith('m')
                  ? target.originalKey.slice(0, -1)
                  : target.originalKey;
                setPadState((p) => ({ ...p, key: rootKey }));
              }
              setActiveSongId(target.id);
              audioEngine.loadSong(target, false);
              audioEngine.updateSongParams(target);
              appendMidiLog(`Transición gapless (0 ms): ${target.title}`);
              const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
              if (qlcCfg.enabled) {
                const firstSecAddr = target.sections
                  .map((s) => resolveQlcSceneAddress(s))
                  .find(Boolean);
                const targetAddr = resolveQlcSceneAddress(target) || firstSecAddr || '';
                if (targetAddr) {
                  void sendQlcSceneCue(qlcCfg, targetAddr, false).then((res) => {
                    if (!res.skipped) appendMidiLog(`QLC+ OSC [${target.title}] → ${res.message}`);
                  });
                }
              }
              if (autoPlay && !snapshot.isPlaying) {
                void nativeAudioBridge.play();
              }
              return;
            }
          }
          handleSelectSong(next.id, autoPlay);
        });
        return;
      }

      handleSelectSong(next.id, autoPlay);
    },
    [appendMidiLog, handleSelectSong, snapshot.isPlaying]
  );

  const handlePrevSong = useCallback(() => {
    const songs = bundleRef.current.songs;
    const idx = songs.findIndex((s) => s.id === activeSongIdRef.current);
    if (idx === -1) return;
    const prev = songs[(idx - 1 + songs.length) % songs.length];
    handleSelectSong(prev.id, false);
  }, [handleSelectSong]);

  useEffect(() => {
    audioEngine.setCallbacks({
      onCueTriggered: (cue: MidiDmxCue) => {
        const sent = midiManager.sendCue(cue, selectedOutputIdRef.current);
        appendMidiLog(
          `${cue.type} CH ${cue.channel} #${cue.param1} (${cue.param2}) · ${cue.label}${sent ? ' → MIDI Out' : ' (Local)'}`
        );
      },
      onCustomCueTriggered: (cc: CustomBandCue) => {
        const text =
          cc.language === 'en' ? cc.spokenTextEn ?? cc.spokenText : cc.spokenText;
        speechCueEngine.speak(text, cc.language, cc.voiceGender);
        appendMidiLog(`Custom Cue [c.${cc.bar}] "${text}"`);
      },
      onSlideCueTriggered: (sc: SlideCue) => {
        const ppCfg = bundleRef.current.engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;
        void propresenterBridge.executeSlideCue(ppCfg, sc, selectedOutputIdRef.current);
        appendMidiLog(`ProPresenter Slide Cue: ${sc.label}`);
      },
      onSectionEntered: (sec: SongSection, reason: 'playback' | 'jump' | 'loop') => {
        const cfg = bundleRef.current.engineConfig;
        const fsCfg = cfg.freeStyler ?? DEFAULT_FREESTYLER_CONFIG;
        const ppCfg = cfg.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;
        const obsCfg = cfg.obs ?? DEFAULT_OBS_CONFIG;

        // 1) Fire FreeStyler DMX FSOC TCP packet (zero audio latency)
        if (fsCfg.enabled && sec.dmxAction) {
          void sendFreeStylerAction(fsCfg, sec.dmxAction).then((res) => {
            appendMidiLog(`FSOC [${sec.label}] → ${res.summary}`);
          });
        }

        // 2) Fire ProPresenter Slide Cue (API LAN / MIDI Standard)
        if (sec.slideCue && (ppCfg.enabled || ppCfg.midiFallbackEnabled)) {
          void propresenterBridge.executeSlideCue(
            ppCfg,
            sec.slideCue,
            selectedOutputIdRef.current
          );
          appendMidiLog(`ProPresenter [${sec.label}] → ${sec.slideCue.label ?? sec.slideCue.action}`);
        }

        // 3) Fire OBS Studio WebSocket Scene Switch
        if (obsCfg.enabled && sec.obsScene) {
          const switched = obsBridge.setProgramScene(sec.obsScene);
          if (switched) appendMidiLog(`OBS [${sec.label}] → Escena "${sec.obsScene}"`);
        }

        // 3b) Fire QLC+ Lighting OSC over UDP (outside audio thread, anti-duplicate)
        const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
        const secQlcAddr = resolveQlcSceneAddress(sec);
        if (qlcCfg.enabled && secQlcAddr) {
          void sendQlcSceneCue(qlcCfg, secQlcAddr, false).then((res) => {
            if (!res.skipped) appendMidiLog(`QLC+ OSC [${sec.label}] → ${res.message}`);
          });
        }

        // 4) If this laptop is Master, broadcast control event to Receptora laptops
        if (cfg.syncRole === 'master') {
          playbackSync.broadcastControlEvent({
            shareCode: bundleRef.current.shareCode ?? 'PULSO',
            eventType: 'section',
            sectionLabel: sec.label,
            dmxAction: sec.dmxAction,
            slideCue: sec.slideCue,
            obsScene: sec.obsScene,
            oscAddress: secQlcAddr || sec.oscAddress,
            oscValue: sec.oscValue,
          });
        }

        // 3) Dynamic Guide Voice announcement on manual jump or Live Loop repeat
        if ((reason === 'jump' || reason === 'loop') && cfg.dynamicGuideOnJump !== false) {
          const active = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
          const beatsPerBar =
            active?.timeSignatureDenominator === 8 && active?.timeSignatureNumerator === 6
              ? 6
              : active?.timeSignatureNumerator || 4;
          speechCueEngine.announceSectionJump(sec.label, cfg.guideLanguage, beatsPerBar);
        }

        // 4) Auto Ambient Pad activation/crossfade on Bridge sections (unless Preset Locked)
        if (
          cfg.autoPadOnBridge &&
          !padStateRef.current.presetLocked &&
          (sec.label.toLowerCase().includes('puente') || sec.label.toLowerCase().includes('bridge'))
        ) {
          const active = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
          if (active) {
            const rootKey = (sec.padAutoKey ?? active.originalKey).replace(/m$/, '');
            setPadState((p) => ({ ...p, key: rootKey, enabled: true }));
          }
        }
      },
      onSongFinished: () => {
        const songs = bundleRef.current.songs;
        const currIdx = songs.findIndex((s) => s.id === activeSongIdRef.current);
        const currSong = songs[currIdx];
        if (!currSong || currIdx >= songs.length - 1) return;
        if (
          currSong.transitionMode === 'auto' ||
          currSong.transitionMode === 'crossfade'
        ) {
          if (currSong.transitionMode === 'crossfade') {
            audioEngine.fadeOut(1.2);
            window.setTimeout(() => {
              handleSelectSong(songs[currIdx + 1].id, true);
            }, 900);
          } else {
            handleSelectSong(songs[currIdx + 1].id, true);
          }
        }
      },
    });
  }, [appendMidiLog, handleSelectSong]);

  // Sync Peak-Hold duration (ms) and exact Medley/TempoMap clock schedule to Rust native engine
  useEffect(() => {
    const holdMs = bundle.engineConfig.meterPeakHoldMs ?? 1500;
    audioEngine.setMeterPeakHoldMs(holdMs);
    if (nativeAudioBridge.isTauriNative() && activeSong) {
      void nativeAudioBridge.setClockConfig(
        activeSong.bpm,
        activeSong.timeSignatureNumerator,
        activeSong.timeSignatureDenominator,
        holdMs
      );
      const beatsForMeter = (num: number, den: number) => {
        const n = Math.max(1, num || 4);
        const d = Math.max(2, den || 4);
        return d === 8 && (n === 6 || n === 9 || n === 12) ? n / 3 : n * (4 / d);
      };
      const bpmOffset = activeSong.bpm - activeSong.originalBpm;
      const clockEntries: Array<{
        startSec: number;
        bpm: number;
        meterNumerator: number;
        meterDenominator: number;
      }> = [];
      if (activeSong.isMedley && activeSong.medleySegments && activeSong.medleySegments.length > 0) {
        for (const seg of activeSong.medleySegments) {
          const segBpm = Math.max(30, Math.min(300, (seg.sourceBpm || activeSong.bpm) + bpmOffset));
          clockEntries.push({
            startSec: seg.startTime,
            bpm: segBpm,
            meterNumerator: seg.sourceMeterNumerator || activeSong.timeSignatureNumerator || 4,
            meterDenominator: seg.sourceMeterDenominator || activeSong.timeSignatureDenominator || 4,
          });
        }
      } else if (activeSong.tempoMap && activeSong.tempoMap.length > 0) {
        const sorted = [...activeSong.tempoMap].sort((a, b) => a.bar - b.bar);
        let accSec = 0;
        let prevBar = 1;
        let prevBpm = activeSong.bpm;
        const bpb = beatsForMeter(
          activeSong.timeSignatureNumerator || 4,
          activeSong.timeSignatureDenominator || 4
        );
        for (const pt of sorted) {
          if (pt.bar > prevBar) {
            accSec += (pt.bar - prevBar) * (60 / Math.max(30, prevBpm)) * bpb;
          }
          const effBpm = Math.max(30, Math.min(300, pt.bpm + bpmOffset));
          clockEntries.push({
            startSec: accSec,
            bpm: effBpm,
            meterNumerator: activeSong.timeSignatureNumerator || 4,
            meterDenominator: activeSong.timeSignatureDenominator || 4,
          });
          prevBar = pt.bar;
          prevBpm = effBpm;
        }
      }
      void nativeAudioBridge.setClockMap(clockEntries);
    }
  }, [
    bundle.engineConfig.meterPeakHoldMs,
    activeSong?.id,
    activeSong?.bpm,
    activeSong?.originalBpm,
    activeSong?.timeSignatureNumerator,
    activeSong?.timeSignatureDenominator,
    activeSong?.isMedley,
    activeSong?.medleySegments,
    activeSong?.tempoMap,
  ]);

  // Build & push simultaneous MasterCues to Rust Master Brain when running natively
  useEffect(() => {
    if (!nativeAudioBridge.isTauriNative() || !activeSong) return;
    const cfg = bundle.engineConfig;
    const fsCfg = cfg.freeStyler ?? DEFAULT_FREESTYLER_CONFIG;
    const ppCfg = cfg.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;

    const beatsForMeter = (num: number, den: number) => {
      const n = Math.max(1, num || 4);
      const d = Math.max(2, den || 4);
      return d === 8 && (n === 6 || n === 9 || n === 12) ? n / 3 : n * (4 / d);
    };
    const bpmOffset = activeSong.bpm - activeSong.originalBpm;
    const sortedTempo = [...(activeSong.tempoMap ?? [])].sort((a, b) => a.bar - b.bar);
    const computeBarStartSec = (targetBar: number): number => {
      if (targetBar <= 1) return 0;
      let acc = 0;
      for (let b = 1; b < targetBar; b++) {
        const seg = activeSong.isMedley
          ? activeSong.medleySegments?.find((s) => b >= s.startBar && b < s.startBar + s.lengthBars)
          : undefined;
        let barBpm = activeSong.bpm;
        if (sortedTempo.length > 0) {
          let activeBase = activeSong.originalBpm;
          for (const pt of sortedTempo) {
            if (pt.bar <= b) activeBase = pt.bpm;
          }
          barBpm = Math.max(30, Math.min(300, activeBase + bpmOffset));
        } else if (seg?.sourceBpm) {
          barBpm = Math.max(30, Math.min(300, seg.sourceBpm + bpmOffset));
        }
        const mNum = seg?.sourceMeterNumerator ?? activeSong.timeSignatureNumerator ?? 4;
        const mDen = seg?.sourceMeterDenominator ?? activeSong.timeSignatureDenominator ?? 4;
        acc += (60 / Math.max(30, barBpm)) * Math.max(1, beatsForMeter(mNum, mDen));
      }
      return acc;
    };

    const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
    const sectionCues: MasterCue[] = activeSong.sections
      .filter((sec) =>
        Boolean(sec.dmxAction || sec.slideCue || sec.obsScene || resolveQlcSceneAddress(sec))
      )
      .map((sec) => {
        const triggerSec =
          typeof sec.startTimeSec === 'number'
            ? sec.startTimeSec
            : computeBarStartSec(sec.startBar);
        const fsCmd = sec.dmxAction ? resolveSectionDmxCommand(sec.dmxAction) : null;
        const cleanOsc = resolveQlcSceneAddress(sec) || undefined;
        const cleanOscVal = sec.oscValue ?? 1;
        return {
          id: `mc-${activeSong.id}-${sec.id}`,
          label: sec.label,
          bar: sec.startBar,
          triggerSec,
          freestyler:
            fsCfg.enabled && fsCmd
              ? { host: fsCfg.host, port: fsCfg.port, code: fsCmd.code, arg: fsCmd.arg }
              : undefined,
          propresenter:
            ppCfg.enabled && sec.slideCue
              ? {
                  host: ppCfg.host,
                  port: ppCfg.port,
                  action: sec.slideCue.action,
                  slideIndex: sec.slideCue.slideIndex,
                  playlistIndex: sec.slideCue.playlistIndex,
                  oscPort: ppCfg.oscPort,
                  useOsc: ppCfg.useOsc,
                }
              : undefined,
          qlc:
            qlcCfg.enabled && cleanOsc
              ? {
                  host: qlcCfg.host,
                  port: qlcCfg.port,
                  address: cleanOsc,
                  value: cleanOscVal,
                }
              : undefined,
          qlcSceneAddress: cleanOsc,
          oscAddress: cleanOsc,
          oscValue: cleanOsc ? cleanOscVal : undefined,
          obsScene: sec.obsScene || undefined,
          syncBroadcast: (cfg.syncRole ?? 'standalone') === 'master',
        };
      });

    const explicitMasterCues: MasterCue[] = (activeSong.masterCues ?? []).map((mc) => {
      const cleanOsc = resolveQlcSceneAddress(mc) || undefined;
      const cleanOscVal = mc.oscValue ?? 1;
      return {
        ...mc,
        qlc:
          qlcCfg.enabled && cleanOsc
            ? {
                host: qlcCfg.host,
                port: qlcCfg.port,
                address: cleanOsc,
                value: cleanOscVal,
              }
            : mc.qlc,
        qlcSceneAddress: cleanOsc,
        oscAddress: cleanOsc,
        oscValue: cleanOsc ? cleanOscVal : mc.oscValue,
      };
    });

    void nativeAudioBridge.setMasterCues([...sectionCues, ...explicitMasterCues]);
  }, [
    activeSong,
    bundle.engineConfig.freeStyler,
    bundle.engineConfig.proPresenter,
    bundle.engineConfig.qlcOsc,
    bundle.engineConfig.syncRole,
  ]);

  // Log MasterCues & handle gapless deck swaps fired by native Rust supervisor
  useEffect(() => {
    if (!nativeAudioBridge.isTauriNative()) return;
    let disposed = false;
    let unlistenCue: (() => void) | null = null;
    let unlistenSwap: (() => void) | null = null;
    void nativeAudioBridge
      .listenEvent<MasterCue>('pulso://master-cue-fired', (cue) => {
        if (disposed) return;
        appendMidiLog(`MasterCue [c.${cue.bar}]: ${cue.label}`);
      })
      .then((fn) => {
        unlistenCue = fn;
      });
    void nativeAudioBridge
      .listenEvent<string>('pulso://deck-swapped', (swappedSongId) => {
        if (disposed || !swappedSongId) return;
        const swappedTarget = bundleRef.current.songs.find((s) => s.id === swappedSongId);
        if (!swappedTarget) return;
        const cfg = bundleRef.current.engineConfig;
        const target = cfg.globalRoutingEnabled
          ? applyRoutingMapToSong(swappedTarget, cfg.globalRoutingMap)
          : swappedTarget;
        if (!padStateRef.current.presetLocked) {
          const rootKey = target.originalKey.endsWith('m')
            ? target.originalKey.slice(0, -1)
            : target.originalKey;
          setPadState((p) => ({ ...p, key: rootKey }));
        }
        setActiveSongId(target.id);
        audioEngine.loadSong(target, false);
        audioEngine.updateSongParams(target);
        appendMidiLog(`Auto-transición gapless (0 ms): ${target.title}`);
        const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
        if (qlcCfg.enabled) {
          const firstSecAddr = target.sections
            .map((s) => resolveQlcSceneAddress(s))
            .find(Boolean);
          const targetAddr = resolveQlcSceneAddress(target) || firstSecAddr || '';
          if (targetAddr) {
            void sendQlcSceneCue(qlcCfg, targetAddr, false).then((res) => {
              if (!res.skipped) appendMidiLog(`QLC+ OSC [${target.title}] → ${res.message}`);
            });
          }
        }
      })
      .then((fn) => {
        unlistenSwap = fn;
      });
    let unlistenMidi: (() => void) | null = null;
    let unlistenMidiDevs: (() => void) | null = null;
    void nativeAudioBridge
      .listenEvent<IncomingMidiMessage>('midi-message', (msg) => {
        if (disposed || !msg) return;
        midiManager.injectIncoming(msg);
      })
      .then((fn) => {
        unlistenMidi = fn;
      });
    void nativeAudioBridge
      .listenEvent<Array<{ id: string; name: string }>>('pulso://midi-devices', (ports) => {
        if (disposed || !Array.isArray(ports)) return;
        setMidiInputs(
          ports.map((p) => ({
            id: p.id,
            name: p.name,
            manufacturer: 'USB MIDI (midir)',
            state: 'connected',
          }))
        );
      })
      .then((fn) => {
        unlistenMidiDevs = fn;
      });
    return () => {
      disposed = true;
      unlistenCue?.();
      unlistenSwap?.();
      unlistenMidi?.();
      unlistenMidiDevs?.();
    };
  }, [appendMidiLog]);

  const handleFireMasterCueForSection = useCallback(
    (sectionId: string) => {
      const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      const sec = song?.sections.find((s) => s.id === sectionId);
      if (!song || !sec) return;

      const cfg = bundleRef.current.engineConfig;
      const fsCfg = cfg.freeStyler ?? DEFAULT_FREESTYLER_CONFIG;
      const ppCfg = cfg.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;
      const obsCfg = cfg.obs ?? DEFAULT_OBS_CONFIG;
      const fsCmd = sec.dmxAction ? resolveSectionDmxCommand(sec.dmxAction) : null;

      const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
      const cleanOsc = resolveQlcSceneAddress(sec) || undefined;
      const cleanOscVal = sec.oscValue ?? 1;

      const cue: MasterCue = {
        id: `mc-manual-${sec.id}-${Date.now()}`,
        label: sec.label,
        bar: sec.startBar,
        triggerSec: sec.startTimeSec ?? 0,
        freestyler:
          fsCfg.enabled && fsCmd
            ? { host: fsCfg.host, port: fsCfg.port, code: fsCmd.code, arg: fsCmd.arg }
            : undefined,
        propresenter:
          ppCfg.enabled && sec.slideCue
            ? {
                host: ppCfg.host,
                port: ppCfg.port,
                action: sec.slideCue.action,
                slideIndex: sec.slideCue.slideIndex,
                playlistIndex: sec.slideCue.playlistIndex,
                oscPort: ppCfg.oscPort,
                useOsc: ppCfg.useOsc,
              }
            : undefined,
        qlc:
          qlcCfg.enabled && cleanOsc
            ? {
                host: qlcCfg.host,
                port: qlcCfg.port,
                address: cleanOsc,
                value: cleanOscVal,
              }
            : undefined,
        qlcSceneAddress: cleanOsc,
        oscAddress: cleanOsc,
        oscValue: cleanOsc ? cleanOscVal : undefined,
        obsScene: sec.obsScene || undefined,
        syncBroadcast: true,
      };

      if (nativeAudioBridge.isTauriNative()) {
        void nativeAudioBridge.fireMasterCueNow(cue);
      } else {
        // Web preview fallback executing simultaneous triggers
        if (sec.dmxAction && fsCfg.enabled) {
          void sendFreeStylerAction(fsCfg, sec.dmxAction);
        }
        if (sec.slideCue && (ppCfg.enabled || ppCfg.midiFallbackEnabled)) {
          void propresenterBridge.executeSlideCue(ppCfg, sec.slideCue, selectedOutputIdRef.current);
        }
        if (sec.obsScene && obsCfg.enabled) {
          obsBridge.setProgramScene(sec.obsScene);
        }
        if (cleanOsc && qlcCfg.enabled) {
          void sendQlcSceneCue(qlcCfg, cleanOsc, false);
        }
      }
      appendMidiLog(`MasterCue disparado: ${sec.label}`);
    },
    [appendMidiLog]
  );

  const handleUpdateSong = useCallback((updated: Song) => {
    const prev = bundleRef.current.songs.find((s) => s.id === updated.id);
    if (prev && prev.transposeSemitones !== updated.transposeSemitones) {
      void nativeAudioBridge.setPitchSemitones(updated.id, updated.transposeSemitones);
    }
    setBundle((b) => ({
      ...b,
      songs: b.songs.map((s) => (s.id === updated.id ? updated : s)),
    }));
  }, []);

  const handleUpdateBus = useCallback(
    (busId: BusGroupId, patch: Partial<MixerBusState>) => {
      setBundle((prev) => ({
        ...prev,
        mixerBuses: (prev.mixerBuses ?? DEFAULT_MIXER_BUSES).map((bus) =>
          bus.id === busId ? { ...bus, ...patch } : bus
        ),
      }));
    },
    []
  );

  const handleUpdateStem = useCallback((stemId: string, patch: Partial<StemTrack>) => {
    const cfg = bundleRef.current.engineConfig;
    const active = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
    const targetStem = active?.stems.find((s) => s.id === stemId);

    if (patch.outputBusId) {
      const bus = buildOutputBuses(cfg.outputChannelCount).find(
        (b) => b.id === patch.outputBusId
      );
      if (bus) {
        void nativeAudioBridge.setStemOutputRouting(stemId, bus.id, bus.channelIndices);
      }
    }

    setBundle((prev) => {
      const shouldLockGlobal =
        Boolean(patch.outputBusId) &&
        prev.engineConfig.globalRoutingEnabled &&
        Boolean(targetStem);

      const nextRoutingMap = shouldLockGlobal && targetStem
        ? { ...prev.engineConfig.globalRoutingMap, [targetStem.role]: patch.outputBusId! }
        : prev.engineConfig.globalRoutingMap;

      return {
        ...prev,
        engineConfig: shouldLockGlobal
          ? { ...prev.engineConfig, globalRoutingMap: nextRoutingMap }
          : prev.engineConfig,
        songs: prev.songs.map((s) => {
          if (s.id === activeSongIdRef.current) {
            return {
              ...s,
              stems: s.stems.map((st) => (st.id === stemId ? { ...st, ...patch } : st)),
            };
          }
          if (shouldLockGlobal && targetStem) {
            return {
              ...s,
              stems: s.stems.map((st) =>
                st.role === targetStem.role ? { ...st, outputBusId: patch.outputBusId! } : st
              ),
            };
          }
          return s;
        }),
      };
    });
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<AudioEngineConfig>) => {
    const sanitizedPatch: Partial<AudioEngineConfig> = { ...patch };
    if ('masterVolume' in sanitizedPatch) {
      const n = Number(sanitizedPatch.masterVolume);
      if (!Number.isFinite(n)) {
        delete sanitizedPatch.masterVolume;
      } else {
        sanitizedPatch.masterVolume = Math.max(0, Math.min(2, n));
      }
    }
    setBundle((prev) => {
      const nextConfig = { ...prev.engineConfig, ...sanitizedPatch };
      const applyGlobal =
        sanitizedPatch.globalRoutingEnabled === true &&
        !prev.engineConfig.globalRoutingEnabled;
      return {
        ...prev,
        engineConfig: nextConfig,
        songs: applyGlobal
          ? prev.songs.map((s) => applyRoutingMapToSong(s, nextConfig.globalRoutingMap))
          : prev.songs,
      };
    });
  }, []);

  const handleUpdateSmpte = useCallback((patch: Partial<SmpteConfig>) => {
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        smpte: { ...prev.engineConfig.smpte, ...patch },
      },
    }));
  }, []);

  const handleUpdateFreeStyler = useCallback((patch: Partial<FreeStylerConfig>) => {
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        freeStyler: {
          ...(prev.engineConfig.freeStyler ?? DEFAULT_FREESTYLER_CONFIG),
          ...patch,
        },
      },
    }));
  }, []);

  const handleUpdateProPresenter = useCallback((patch: Partial<ProPresenterConfig>) => {
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        proPresenter: {
          ...(prev.engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG),
          ...patch,
        },
      },
    }));
  }, []);

  const handleUpdateAllSongs = useCallback((nextSongs: Song[]) => {
    setBundle((prev) => ({
      ...prev,
      songs: nextSongs,
    }));
  }, []);

  const handleChangeSectionColorRules = useCallback((nextRules: SectionColorRule[]) => {
    setBundle((prev) => ({
      ...prev,
      sectionColorRules: nextRules,
      songs: applyColorRulesToSongs(prev.songs, nextRules),
    }));
  }, []);

  const handleSmartRouting = useCallback(() => {
    setBundle((prev) => {
      const smartMap = computeSmartRoutingMap(prev.engineConfig.outputChannelCount);
      return {
        ...prev,
        engineConfig: { ...prev.engineConfig, globalRoutingMap: smartMap },
        songs: prev.songs.map((s) => {
          if (s.id === activeSongIdRef.current || prev.engineConfig.globalRoutingEnabled) {
            return applyRoutingMapToSong(s, smartMap);
          }
          return s;
        }),
      };
    });
    appendMidiLog(
      `SmartRouting™ aplicado (${bundleRef.current.engineConfig.outputChannelCount} salidas)`
    );
  }, [appendMidiLog]);

  const handleToggleAutoPan = useCallback(() => {
    setBundle((prev) => {
      const nextEnabled = !prev.engineConfig.autoPanEnabled;
      return {
        ...prev,
        engineConfig: { ...prev.engineConfig, autoPanEnabled: nextEnabled },
        songs: prev.songs.map((s) => ({
          ...s,
          stems: s.stems.map((st) => {
            const isCue = st.role === 'click' || st.role === 'guide';
            if (nextEnabled) {
              return {
                ...st,
                savedPan: st.savedPan !== undefined ? st.savedPan : st.pan,
                pan: isCue ? -1 : 1,
              };
            }
            return {
              ...st,
              pan: st.savedPan ?? 0,
              savedPan: undefined,
            };
          }),
        })),
      };
    });
  }, []);

  const handleToggleMd = useCallback(async () => {
    const next = !mdActive;
    setMdActive(next);
    const duckDb = bundleRef.current.engineConfig.mdTalkbackDuckDb ?? -8;
    const deviceId = bundleRef.current.engineConfig.mdTalkbackDeviceId;
    if (nativeAudioBridge.isTauriNative()) {
      void nativeAudioBridge.setTalkbackDuck(next, duckDb);
    }
    const res = await audioEngine.setMdTalkback(next, deviceId);
    appendMidiLog(
      next
        ? `MD Talkback ON AIR (${duckDb} dB ducking · ${res.micConnected ? 'Mic L → In-Ears' : 'Modo señal sin mic'})`
        : 'MD Talkback OFF'
    );
  }, [appendMidiLog, mdActive]);

  const handleSelectBandProfile = useCallback(
    (profileId: BandProfileId) => {
      const profile = BAND_MEMBER_PROFILES.find((p) => p.id === profileId);
      if (!profile) return;
      setActiveBandProfile(profileId);

      setBundle((prev) => ({
        ...prev,
        songs: prev.songs.map((s) => {
          if (s.id !== activeSongIdRef.current) return s;
          if (!baselineVolumesRef.current[s.id]) {
            baselineVolumesRef.current[s.id] = Object.fromEntries(
              s.stems.map((st) => [st.id, st.volume])
            );
          }
          const base = baselineVolumesRef.current[s.id];
          return {
            ...s,
            stems: s.stems.map((st) => {
              const origVol = base[st.id] ?? st.volume;
              if (profileId === 'normal') return { ...st, volume: origVol };
              const mult = profile.roleMultipliers[st.role] ?? 1;
              return {
                ...st,
                volume: Math.max(0.05, Math.min(1.25, Number((origVol * mult).toFixed(2)))),
              };
            }),
          };
        }),
      }));
      appendMidiLog(`Perfil de Banda: ${profile.label}`);
    },
    [appendMidiLog]
  );

  const handleSelectInterface = useCallback((interfaceId: string) => {
    const iface = AUDIO_INTERFACES.find((i) => i.id === interfaceId);
    if (!iface) return;
    setBundle((prev) => {
      const nextSmart = computeSmartRoutingMap(iface.channelCount);
      return {
        ...prev,
        engineConfig: {
          ...prev.engineConfig,
          interfaceId: iface.id,
          outputChannelCount: iface.channelCount,
          driver: iface.driver,
          globalRoutingMap: prev.engineConfig.globalRoutingEnabled
            ? nextSmart
            : prev.engineConfig.globalRoutingMap,
        },
        songs: prev.engineConfig.globalRoutingEnabled
          ? prev.songs.map((s) => applyRoutingMapToSong(s, nextSmart))
          : prev.songs,
      };
    });
    void nativeAudioBridge.configureDevice(
      iface.id,
      bundleRef.current.engineConfig.sampleRate,
      bundleRef.current.engineConfig.bufferSize
    );
  }, []);

  const handleCompleteOnboarding = useCallback((payload: OnboardingApplyPayload) => {
    setBundle((prev) => ({
      ...prev,
      onboarding_completed: true,
      customAuxLabels: payload.customAuxLabels
        ? { ...(prev.customAuxLabels ?? {}), ...payload.customAuxLabels }
        : prev.customAuxLabels,
      engineConfig: {
        ...prev.engineConfig,
        interfaceId: payload.interfaceId,
        driver: payload.driver,
        outputChannelCount: payload.outputChannelCount,
        sampleRate: payload.sampleRate,
        bufferSize: payload.bufferSize,
        autoPanEnabled: payload.autoPanEnabled,
        globalRoutingEnabled: payload.globalRoutingEnabled,
        globalRoutingMap: payload.globalRoutingMap,
        onboardingCompleted: true,
      },
      songs: prev.songs.map((s) =>
        payload.presetId === 'multichannel_4_discrete'
          ? {
              ...s,
              stems: s.stems.map((st) => ({
                ...st,
                outputBusId: resolveDiscrete4OutputBus(st.name, st.role),
              })),
            }
          : applyRoutingMapToSong(s, payload.globalRoutingMap)
      ),
    }));
    void nativeAudioBridge.configureDevice(
      payload.interfaceId,
      payload.sampleRate,
      payload.bufferSize
    );
    setShowOnboardingModal(false);
  }, []);

  const evaluateAndSendQlcAtBar = useCallback(
    (song: Song | undefined, bar: number, labelOverride?: string) => {
      const cfg = bundleRef.current.engineConfig;
      const qlcCfg = cfg.qlcOsc ?? DEFAULT_QLC_CONFIG;
      if (!qlcCfg.enabled || !song) return;

      // Pick the latest section at or before `bar` that has a QLC+ scene route
      const sorted = [...song.sections].sort((a, b) => a.startBar - b.startBar);
      let activeAddr = '';
      let matchedLabel = labelOverride ?? song.title;
      for (const sec of sorted) {
        if (sec.startBar <= bar + 0.001) {
          const candidate = resolveQlcSceneAddress(sec);
          if (candidate) {
            activeAddr = candidate;
            matchedLabel = labelOverride ?? sec.label;
          }
        }
      }
      if (!activeAddr) {
        activeAddr = resolveQlcSceneAddress(song);
      }
      if (!activeAddr) return;

      void sendQlcSceneCue(qlcCfg, activeAddr, false).then((res) => {
        if (!res.skipped) {
          appendMidiLog(`QLC+ OSC [${matchedLabel}] → ${res.message}`);
        }
      });
    },
    [appendMidiLog]
  );

  const handlePlayPause = useCallback(() => {
    const snap = audioEngine.getSnapshot();
    if (snap.isPlaying) {
      audioEngine.pause();
    } else {
      const rawMaster = Number(bundleRef.current.engineConfig.masterVolume);
      const safeMaster = Number.isFinite(rawMaster) ? Math.max(0, Math.min(2, rawMaster)) : 1.0;
      audioEngine.setMasterVolume(safeMaster);
      void nativeAudioBridge.setMasterVolume(safeMaster);
      audioEngine.cancelFadeOut(true);
      audioEngine.play();
      const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      evaluateAndSendQlcAtBar(song, snap.currentBar);
    }
  }, [evaluateAndSendQlcAtBar]);

  const handleStop = useCallback(() => {
    audioEngine.stopAndRewind();
    const qlcCfg = bundleRef.current.engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG;
    void triggerQlcBlackoutCue(qlcCfg, false).then((res) => {
      if (!res.skipped) appendMidiLog(`QLC+ OSC [Stop] → ${res.message}`);
    });
  }, [appendMidiLog]);

  const handleFadeOut = useCallback(() => {
    const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
    const secs = song?.fadeOutSeconds ?? bundleRef.current.engineConfig.fadeOutSeconds;
    audioEngine.fadeOut(secs);
    void nativeAudioBridge.triggerFadeOut(secs);
  }, []);

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const history = tapTimesRef.current.filter((t) => now - t < 2600);
    history.push(now);
    tapTimesRef.current = history.slice(-6);

    if (history.length >= 2) {
      let sum = 0;
      for (let i = 1; i < history.length; i++) {
        sum += history[i] - history[i - 1];
      }
      const avgMs = sum / (history.length - 1);
      const nextBpm = Math.max(50, Math.min(220, Math.round(60000 / avgMs)));
      const song = bundleRef.current.songs.find(
        (s) => s.id === activeSongIdRef.current
      );
      if (song) handleUpdateSong({ ...song, bpm: nextBpm });
    }
  }, [handleUpdateSong]);

  const handleCycleLoopSection = useCallback(
    (sectionId: string) => {
      audioEngine.cycleLoopSection(sectionId);
      const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      const sec = song?.sections.find((s) => s.id === sectionId);
      if (sec) {
        evaluateAndSendQlcAtBar(song, sec.startBar, sec.label);
      }
    },
    [evaluateAndSendQlcAtBar]
  );

  const handleReorderSections = useCallback((fromIdx: number, toIdx: number) => {
    setBundle((prev) => ({
      ...prev,
      songs: prev.songs.map((s) => {
        if (s.id !== activeSongIdRef.current) return s;
        if (
          fromIdx < 0 ||
          toIdx < 0 ||
          fromIdx >= s.sections.length ||
          toIdx >= s.sections.length ||
          fromIdx === toIdx
        ) {
          return s;
        }
        const copy = [...s.sections];
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        let cursor = 1;
        const recomputed = copy.map((sec) => {
          const nextSec = { ...sec, startBar: cursor };
          cursor += sec.lengthBars;
          return nextSec;
        });
        return { ...s, sections: recomputed };
      }),
    }));
  }, []);

  const handleRenameSection = useCallback(
    (sectionId: string, newLabel: string, newShortLabel: string, newColor: string) => {
      setBundle((prev) => ({
        ...prev,
        songs: prev.songs.map((s) => {
          if (s.id !== activeSongIdRef.current) return s;
          return {
            ...s,
            sections: s.sections.map((sec) =>
              sec.id === sectionId
                ? {
                    ...sec,
                    label: newLabel,
                    shortLabel: newShortLabel,
                    color: newColor,
                    cueText: newLabel,
                  }
                : sec
            ),
          };
        }),
      }));
    },
    []
  );

  const handleChangeTrim = useCallback((startBar: number, endBar: number) => {
    setBundle((prev) => ({
      ...prev,
      songs: prev.songs.map((s) => {
        if (s.id !== activeSongIdRef.current) return s;
        const clampedStart = Math.max(1, Math.min(s.totalBars - 1, Math.round(startBar)));
        const clampedEnd = Math.max(
          clampedStart + 1,
          Math.min(s.totalBars, Math.round(endBar))
        );
        return { ...s, trimStartBar: clampedStart, trimEndBar: clampedEnd };
      }),
    }));
  }, []);

  const handleResizeSectionBoundary = useCallback(
    (sectionIdx: number, newStartBar: number) => {
      setBundle((prev) => ({
        ...prev,
        songs: prev.songs.map((s) => {
          if (s.id !== activeSongIdRef.current) return s;
          if (sectionIdx <= 0 || sectionIdx >= s.sections.length) return s;
          const prevSec = s.sections[sectionIdx - 1];
          const currSec = s.sections[sectionIdx];
          const nextSec = s.sections[sectionIdx + 1];
          const minBar = prevSec.startBar + 1;
          const maxBar = (nextSec ? nextSec.startBar : s.totalBars + 1) - 1;
          const clamped = Math.max(minBar, Math.min(maxBar, newStartBar));
          if (clamped === currSec.startBar) return s;

          const sections = s.sections.map((sec, i) => {
            if (i === sectionIdx - 1) {
              return { ...sec, lengthBars: clamped - sec.startBar };
            }
            if (i === sectionIdx) {
              const endBar = nextSec ? nextSec.startBar : s.totalBars + 1;
              return { ...sec, startBar: clamped, lengthBars: Math.max(1, endBar - clamped) };
            }
            return sec;
          });
          return { ...s, sections };
        }),
      }));
    },
    []
  );

  const handleAddSection = useCallback(() => {
    setBundle((prev) => ({
      ...prev,
      songs: prev.songs.map((s) => {
        if (s.id !== activeSongIdRef.current) return s;
        const last = s.sections[s.sections.length - 1];
        const entry =
          SECTION_DICTIONARY.find((e) => e.type === 'vamp') ?? SECTION_DICTIONARY[0];
        const nextIdx = s.sections.length + 1;
        const newLen = 4;
        const startBar = last ? last.startBar + last.lengthBars : 1;
        const newTotal = Math.max(s.totalBars, startBar + newLen - 1);
        const rules = prev.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;
        const label = `${entry.labelEs} ${nextIdx}`;
        const newSec: SongSection = {
          id: `${s.id}-sec-add-${Date.now()}`,
          label,
          shortLabel: `${entry.shortPrefix}${nextIdx}`,
          startBar,
          lengthBars: newLen,
          color: resolveSectionColor(label, rules, entry.color),
          cueText: entry.labelEs,
          cueTextEn: entry.labelEs,
        };
        return {
          ...s,
          totalBars: newTotal,
          trimEndBar: newTotal,
          sections: [...s.sections, newSec],
        };
      }),
    }));
  }, []);

  const handleChangeGuideBarOffset = useCallback(
    (nextOffset: number) => {
      const delta = nextOffset - guideBarOffset;
      setGuideBarOffset(nextOffset);
      if (delta === 0) return;
      setBundle((prev) => ({
        ...prev,
        songs: prev.songs.map((s) => {
          if (s.id !== activeSongIdRef.current) return s;
          const beatsPerBar =
            s.timeSignatureDenominator === 8 && s.timeSignatureNumerator === 6
              ? 2
              : s.timeSignatureNumerator || 4;
          return {
            ...s,
            sections: applyBarOffsetToSections(
              s.sections,
              delta,
              s.totalBars,
              s.originalBpm,
              beatsPerBar
            ),
          };
        }),
      }));
      setLastGuideSummary(
        `Offset aplicado: ${nextOffset > 0 ? `+${nextOffset}` : nextOffset} compás(es) alineados a rejilla.`
      );
    },
    [guideBarOffset]
  );

  const handleRunGuideAnalysis = useCallback(
    (mode: 'sections' | 'bpm' | 'all') => {
      const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      if (!song) return;
      setIsAnalyzingGuide(true);

      const guideStem =
        song.stems.find((s) => s.id === guideStemId) ??
        song.stems.find((s) => s.role === 'guide');
      const clickStem = song.stems.find((s) => s.role === 'click');
      const drumStem = song.stems.find((s) => s.role === 'drums');

      const guideBuf = guideStem ? audioEngine.getCustomBuffer(guideStem.id) : undefined;
      const clickBuf = clickStem ? audioEngine.getCustomBuffer(clickStem.id) : undefined;
      const drumBuf = drumStem ? audioEngine.getCustomBuffer(drumStem.id) : undefined;

      // Collect harmonic buffers for real key detection
      const harmonicBuffers: AudioBuffer[] = [];
      for (const st of song.stems) {
        if (['pads', 'keys', 'guitar', 'bass', 'synth'].includes(st.role)) {
          const b = audioEngine.getCustomBuffer(st.id);
          if (b) harmonicBuffers.push(b);
        }
      }

      if (mode === 'bpm' && (clickBuf || drumBuf || guideBuf)) {
        const isClick = Boolean(clickBuf);
        const res = detectExactBpmFromClickBuffer(clickBuf ?? drumBuf ?? guideBuf!, isClick);
        handleUpdateSong({
          ...song,
          bpm: res.bpm,
          originalBpm: res.bpm,
          timeSignatureNumerator: res.meterNumerator,
          timeSignatureDenominator: res.meterDenominator,
          tempoMap: [{ id: `${song.id}-tm-1`, bar: 1, bpm: res.bpm, label: isClick ? 'Click exacto' : 'Transientes' }],
        });
        setLastGuideSummary(
          `BPM exacto: ${res.bpm} · ${res.meterNumerator}/${res.meterDenominator} (${isClick ? 'desde Click' : 'desde Batería/Guía'}, conf. ${Math.round(res.confidence * 100)}%).`
        );
        setIsAnalyzingGuide(false);
        return;
      }

      const keyResult =
        harmonicBuffers.length > 0
          ? detectRealKeyFromHarmonicBuffers(harmonicBuffers)
          : null;

      const colorRules = bundleRef.current.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;
      const result = guideBuf
        ? analyzeGuideAudioBuffer(guideBuf, {
            clickBuffer: clickBuf ?? drumBuf,
            fallbackBpm: song.originalBpm,
            meterNumerator: song.timeSignatureNumerator,
            meterDenominator: song.timeSignatureDenominator,
            sensitivity: guideSensitivity,
            barOffset: guideBarOffset,
            seedPrefix: song.id,
            colorRules,
          })
        : reanalyzeSongHeuristic(song, guideSensitivity, guideBarOffset, colorRules);

      setLastVoiceCues(result.voiceCues);

      if (mode === 'bpm') {
        handleUpdateSong({
          ...song,
          bpm: result.detectedBpm,
          originalBpm: result.detectedBpm,
          timeSignatureNumerator: result.detectedMeterNumerator,
          timeSignatureDenominator: result.detectedMeterDenominator,
        });
        setLastGuideSummary(`BPM ajustado a ${result.detectedBpm} (${result.meterLabel}).`);
      } else if (mode === 'sections') {
        handleUpdateSong({
          ...song,
          totalBars: result.totalBars,
          trimEndBar: result.totalBars,
          sections: result.sections,
        });
        setLastGuideSummary(
          `${result.sections.length} regiones cuantizadas al compás (${guideBuf ? 'Guía real aislada' : 'estructura ES/EN'}).`
        );
      } else {
        handleUpdateSong({
          ...song,
          bpm: result.detectedBpm,
          originalBpm: result.detectedBpm,
          timeSignatureNumerator: result.detectedMeterNumerator,
          timeSignatureDenominator: result.detectedMeterDenominator,
          originalKey: keyResult ? keyResult.key : song.originalKey,
          key: keyResult ? keyResult.key : song.originalKey,
          transposeSemitones: 0,
          totalBars: result.totalBars,
          trimEndBar: result.totalBars,
          sections: result.sections,
          tempoMap: result.tempoMap,
        });
        setLastGuideSummary(
          `Listo: ${result.detectedBpm} BPM · Tono ${keyResult?.key ?? song.originalKey} · ${result.meterLabel} · ${result.sections.length} secciones.`
        );
      }

      setIsAnalyzingGuide(false);
    },
    [guideBarOffset, guideSensitivity, guideStemId, handleUpdateSong]
  );

  const handleUploadGuideFile = useCallback(
    async (file: File) => {
      const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      if (!song) return;
      setIsAnalyzingGuide(true);
      try {
        const targetStem =
          song.stems.find((s) => s.id === guideStemId) ??
          song.stems.find((s) => s.role === 'guide') ??
          song.stems[0];
        if (!targetStem) return;

        const loaded = await audioEngine.loadCustomAudioFile(targetStem.id, file);
        const raw = await audioEngine.decodeFileForAnalysis(file);
        const clickStem = song.stems.find((s) => s.role === 'click');
        const clickBuf = clickStem ? audioEngine.getCustomBuffer(clickStem.id) : undefined;

        const result = analyzeGuideAudioBuffer(raw.buffer, {
          clickBuffer: clickBuf,
          fallbackBpm: song.bpm,
          meterNumerator: song.timeSignatureNumerator,
          meterDenominator: song.timeSignatureDenominator,
          sensitivity: guideSensitivity,
          barOffset: guideBarOffset,
          seedPrefix: song.id,
          colorRules: bundleRef.current.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES,
        });

        setCustomPeaks((prev) => ({ ...prev, [targetStem.id]: loaded.peaks }));
        setGuideStemId(targetStem.id);
        setLastVoiceCues(result.voiceCues);

        handleUpdateSong({
          ...song,
          bpm: result.detectedBpm,
          timeSignatureNumerator: result.detectedMeterNumerator,
          timeSignatureDenominator: result.detectedMeterDenominator,
          totalBars: result.totalBars,
          trimEndBar: result.totalBars,
          sections: result.sections,
          stems: song.stems.map((st) =>
            st.id === targetStem.id
              ? { ...st, hasCustomFile: true, customFileName: file.name }
              : st
          ),
        });
        setLastGuideSummary(
          `Guía "${file.name}" procesada: ${result.detectedBpm} BPM · ${result.sections.length} marcadores exactos.`
        );
      } catch {
        setLastGuideSummary('No se pudo leer ese archivo de audio de Guía.');
      } finally {
        setIsAnalyzingGuide(false);
      }
    },
    [guideBarOffset, guideSensitivity, guideStemId, handleUpdateSong]
  );

  const handleParseGuideTranscript = useCallback(
    (transcript: string) => {
      const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
      if (!song) return;
      const { sections, cues } = parseGuideTranscriptToSections(
        transcript,
        song.totalBars,
        guideBarOffset,
        song.id,
        bundleRef.current.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES
      );
      if (sections.length === 0) return;
      setLastVoiceCues(cues);
      handleUpdateSong({ ...song, sections });
      setLastGuideSummary(
        `${sections.length} secciones ES/EN creadas y cuantizadas desde tus comandos.`
      );
    },
    [guideBarOffset, handleUpdateSong]
  );

  const handleAddCustomCue = useCallback((cue: Omit<CustomBandCue, 'id'>) => {
    setBundle((prev) => ({
      ...prev,
      songs: prev.songs.map((s) =>
        s.id !== activeSongIdRef.current
          ? s
          : {
              ...s,
              customCues: [
                ...(s.customCues ?? []),
                { ...cue, id: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
              ],
            }
      ),
    }));
  }, []);

  const handleDeleteCustomCue = useCallback((cueId: string) => {
    setBundle((prev) => ({
      ...prev,
      songs: prev.songs.map((s) =>
        s.id !== activeSongIdRef.current
          ? s
          : {
              ...s,
              customCues: (s.customCues ?? []).filter((c) => c.id !== cueId),
            }
      ),
    }));
  }, []);

  const handleAutoGenerateDmx = useCallback(
    (paletteId: string) => {
      const pal = DMX_SECTION_PALETTES.find((p) => p.id === paletteId);
      if (!pal || !activeSong) return;

      const generated: MidiDmxCue[] = activeSong.sections.map((sec, idx) => {
        const lower = sec.label.toLowerCase();
        const key = lower.includes('intro')
          ? 'intro'
          : lower.includes('pre')
            ? 'pre'
            : lower.includes('coro') || lower.includes('chorus')
              ? 'coro'
              : lower.includes('puente') || lower.includes('bridge')
                ? 'puente'
                : lower.includes('final') || lower.includes('outro')
                  ? 'final'
                  : 'verso';
        const scene = pal.scenes[key];
        return {
          id: `dmx-auto-${Date.now()}-${idx}`,
          bar: sec.startBar,
          beat: 1,
          type: 'DMX',
          channel: 1,
          param1: scene.dmxScene,
          param2: scene.dimmer,
          label: `${sec.shortLabel} · ${scene.label}`,
          target: `Paleta ${pal.name}`,
        };
      });

      handleUpdateSong({ ...activeSong, cues: generated });
      appendMidiLog(`DMX automático "${pal.name}" generado (${generated.length} escenas)`);
    },
    [activeSong, appendMidiLog, handleUpdateSong]
  );

  const executeMidiAction = useCallback(
    (action: MidiActionId) => {
      const song = bundleRef.current.songs.find(
        (s) => s.id === activeSongIdRef.current
      );
      if (!song) return;

      switch (action) {
        case 'play_stop':
          handlePlayPause();
          break;
        case 'stop':
          handleStop();
          break;
        case 'fade_out':
          handleFadeOut();
          break;
        case 'toggle_pads':
          setPadState((p) => ({ ...p, enabled: !p.enabled }));
          break;
        case 'toggle_md':
          void handleToggleMd();
          break;
        case 'toggle_vamp':
          setVampMode((v) => !v);
          break;
        case 'toggle_autopan':
          handleToggleAutoPan();
          break;
        case 'next_song':
          handleNextSong(false);
          break;
        case 'prev_song':
          handlePrevSong();
          break;
        case 'toggle_loop': {
          const snap = audioEngine.getSnapshot();
          audioEngine.cycleLoopSection(
            snap.activeSectionId ?? song.sections[0]?.id ?? null
          );
          break;
        }
        case 'toggle_click_mute': {
          const clickStem = song.stems.find((s) => s.role === 'click');
          if (clickStem) {
            handleUpdateStem(clickStem.id, { muted: !clickStem.muted });
          }
          break;
        }
        case 'tap_tempo':
          handleTapTempo();
          break;
        case 'jump_section_1':
        case 'jump_section_2':
        case 'jump_section_3':
        case 'jump_section_4':
        case 'jump_section_5':
        case 'jump_section_6':
        case 'jump_section_7':
        case 'jump_section_8': {
          const idx = Number(action.split('_').pop()) - 1;
          const sec = song.sections[idx];
          if (sec) audioEngine.requestSectionJump(sec.id);
          break;
        }
      }
    },
    [
      handleFadeOut,
      handleNextSong,
      handlePlayPause,
      handlePrevSong,
      handleStop,
      handleTapTempo,
      handleToggleAutoPan,
      handleToggleMd,
      handleUpdateStem,
    ]
  );

  // Live Panic & Safety: Mute / Unmute ALL Click & Guide stems simultaneously (Key C)
  const clickGuideMuted = useMemo(() => {
    const cg = (activeSong?.stems ?? []).filter((s) => s.role === 'click' || s.role === 'guide');
    return cg.length > 0 && cg.every((s) => s.muted);
  }, [activeSong?.stems]);

  const handleToggleClickGuideMute = useCallback(() => {
    const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
    if (!song) return;
    const cgStems = song.stems.filter((s) => s.role === 'click' || s.role === 'guide');
    if (cgStems.length === 0) return;
    const nextMuted = !cgStems.every((s) => s.muted);
    cgStems.forEach((st) => handleUpdateStem(st.id, { muted: nextMuted }));
    appendMidiLog(nextMuted ? 'Click / Guía SILENCIADOS (Tecla C)' : 'Click / Guía ACTIVOS (Tecla C)');
  }, [appendMidiLog, handleUpdateStem]);

  // Live Panic & Safety: Smooth 3.5s Fade-out to Ambient Pad only (Key F)
  const handleFadeToAmbientPad = useCallback(() => {
    const song = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
    if (padFadeActive) {
      audioEngine.cancelPadFade();
      setPadFadeActive(false);
      setPadFadeFactor(1);
      if (song && nativeAudioBridge.isTauriNative()) {
        song.stems.forEach((s) => {
          void nativeAudioBridge.setStemMix(s.id, s.volume, s.pan, s.muted, s.solo);
        });
      }
      appendMidiLog('Pistas musicales restauradas desde Ambient Pad.');
      return;
    }
    if (song) {
      const keyNow = transposeKeyLabel(song.originalKey, song.transposeSemitones);
      void ambientPadsEngine.resumeAudio();
      setPadState((prev) => ({
        ...prev,
        enabled: true,
        muted: false,
        key: keyNow,
      }));
    }
    setPadFadeActive(true);
    setPadFadeFactor(1);
    audioEngine.fadeMusicalStemsToPad(3.5, (factor) => {
      setPadFadeFactor(factor);
    });
    appendMidiLog('Fade suave a Ambient Pad (3.5s) iniciado (Tecla F).');
  }, [appendMidiLog, padFadeActive]);

  // Listen to native Rust LAN WebSocket sync events & status
  useEffect(() => {
    if (!nativeAudioBridge.isTauriNative()) return;
    let unsubStatus: (() => void) | null = null;
    let unsubEvent: (() => void) | null = null;

    void nativeAudioBridge.listenEvent<NativeLanSyncStatus>('pulso://lan-sync-status', (st) => {
      setNativeLanStatus(st);
    }).then((fn) => {
      unsubStatus = fn;
    });

    void nativeAudioBridge.listenEvent<NativeLanSyncMessage>('pulso://lan-sync-event', (msg) => {
      if (bundleRef.current.engineConfig.syncRole !== 'receiver') return;
      switch (msg.kind) {
        case 'play':
          if (typeof msg.bar === 'number' && msg.bar >= 1) {
            audioEngine.seekToBar(msg.bar);
          }
          if (!audioEngine.getSnapshot().isPlaying) {
            void audioEngine.play();
          }
          break;
        case 'pause':
          audioEngine.pause();
          break;
        case 'stop':
          audioEngine.stopAndRewind();
          break;
        case 'seek':
          if (typeof msg.bar === 'number' && msg.bar >= 1) {
            audioEngine.seekToBar(msg.bar);
          }
          break;
        case 'load_song':
        case 'song_change':
          if (msg.songId) {
            handleSelectSong(msg.songId, false);
          }
          break;
        case 'trigger_section':
        case 'section_jump':
          if (msg.sectionId) {
            audioEngine.requestSectionJump(msg.sectionId);
          }
          break;
        case 'loop_vamp':
          if (msg.payloadJson) {
            try {
              const p = JSON.parse(msg.payloadJson) as { enabled?: boolean };
              if (typeof p.enabled === 'boolean') setVampMode(p.enabled);
            } catch {
              // ignore malformed payload
            }
          }
          break;
        case 'master_cue':
          if (msg.payloadJson) {
            try {
              const parsed = JSON.parse(msg.payloadJson) as {
                label?: string;
                oscAddress?: string;
                qlcSceneAddress?: string;
                obsScene?: string;
              };
              const addr = parsed.qlcSceneAddress || parsed.oscAddress;
              const qlcCfg = bundleRef.current.engineConfig.qlcOsc;
              if (addr && qlcCfg?.enabled) {
                void sendQlcSceneCue(qlcCfg, addr, false);
              }
              if (parsed.obsScene && bundleRef.current.engineConfig.obs?.enabled) {
                obsBridge.setProgramScene(parsed.obsScene);
              }
            } catch {
              // ignore malformed payload
            }
          }
          break;
      }
    }).then((fn) => {
      unsubEvent = fn;
    });

    return () => {
      unsubStatus?.();
      unsubEvent?.();
    };
  }, [handleSelectSong, setVampMode]);

  // Keep latest callbacks in refs so MIDI & keyboard listeners never suffer from stale closures
  const executeMidiActionRef = useRef(executeMidiAction);
  const handleToggleClickGuideMuteRef = useRef(handleToggleClickGuideMute);
  const handleFadeToAmbientPadRef = useRef(handleFadeToAmbientPad);
  handleToggleClickGuideMuteRef.current = handleToggleClickGuideMute;
  handleFadeToAmbientPadRef.current = handleFadeToAmbientPad;
  executeMidiActionRef.current = executeMidiAction;
  const appendMidiLogRef = useRef(appendMidiLog);
  appendMidiLogRef.current = appendMidiLog;

  useEffect(() => {
    const unsub = midiManager.subscribe((msg) => {
      setLastIncoming(msg);
      const learning = learningActionRef.current;
      if (learning) {
        setBundle((prev) => ({
          ...prev,
          midiMappings: prev.midiMappings.map((m) =>
            m.action === learning
              ? { ...m, type: msg.type, channel: msg.channel, data1: msg.data1 }
              : m
          ),
        }));
        setLearningAction(null);
        appendMidiLogRef.current(
          `Mapeado ${learning} → ${msg.type.toUpperCase()} CH ${msg.channel} #${msg.data1}`
        );
        return;
      }

      const match = bundleRef.current.midiMappings.find(
        (m) => m.type === msg.type && m.channel === msg.channel && m.data1 === msg.data1
      );
      if (match) {
        executeMidiActionRef.current(match.action);
        appendMidiLogRef.current(`Entrada ${msg.rawHex} → ${match.label}`);
      }
    });
    return unsub;
  }, []);

  // Global Stage Keyboard Shortcuts (registered once, always reads latest refs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const talkKey = (bundleRef.current.engineConfig.mdTalkbackKey ?? 't').toLowerCase();
      if (!e.repeat && e.key.toLowerCase() === talkKey) {
        const duckDb = bundleRef.current.engineConfig.mdTalkbackDuckDb ?? -8;
        const devId = bundleRef.current.engineConfig.mdTalkbackDeviceId;
        setMdActive(true);
        if (nativeAudioBridge.isTauriNative()) {
          void nativeAudioBridge.setTalkbackDuck(true, duckDb);
        }
        void audioEngine.setMdTalkback(true, devId);
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        executeMidiActionRef.current('play_stop');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        executeMidiActionRef.current('stop');
      } else if (e.key.toLowerCase() === 'f') {
        handleFadeToAmbientPadRef.current();
      } else if (e.key.toLowerCase() === 'p') {
        executeMidiActionRef.current('toggle_pads');
      } else if (e.key.toLowerCase() === 'm') {
        executeMidiActionRef.current('toggle_md');
      } else if (e.key.toLowerCase() === 'v') {
        executeMidiActionRef.current('toggle_vamp');
      } else if (e.key.toLowerCase() === 'a') {
        executeMidiActionRef.current('toggle_autopan');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        executeMidiActionRef.current('next_song');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        executeMidiActionRef.current('prev_song');
      } else if (e.key.toLowerCase() === 'l') {
        executeMidiActionRef.current('toggle_loop');
      } else if (e.key.toLowerCase() === 'c') {
        handleToggleClickGuideMuteRef.current();
      } else if (e.key.toLowerCase() === 't') {
        executeMidiActionRef.current('tap_tempo');
      } else if (['1', '2', '3', '4', '5', '6', '7', '8'].includes(e.key)) {
        executeMidiActionRef.current(`jump_section_${e.key}` as MidiActionId);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const talkKey = (bundleRef.current.engineConfig.mdTalkbackKey ?? 't').toLowerCase();
      if (e.key.toLowerCase() === talkKey) {
        setMdActive(false);
        if (nativeAudioBridge.isTauriNative()) {
          void nativeAudioBridge.setTalkbackDuck(false, bundleRef.current.engineConfig.mdTalkbackDuckDb ?? -8);
        }
        void audioEngine.setMdTalkback(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handleManualSave = () => {
    if (nativeAudioBridge.isTauriNative()) {
      const payload: SetlistBundle = {
        ...bundle,
        updatedAt: new Date().toISOString(),
      };
      void nativeAudioBridge.saveLibraryJson(JSON.stringify(payload, null, 2));
      void verifyBundlePaths(bundle);
    } else {
      saveBundleToStorage(bundle);
    }
    setSaveNotice(true);
    window.setTimeout(() => setSaveNotice(false), 1800);
  };

  const handleExportPortableShow = useCallback(async () => {
    const current = bundleRef.current;
    if (current.songs.length === 0) {
      setPortableShowStatus('Agrega al menos una canción al Setlist antes de exportar.');
      return;
    }
    if (!nativeAudioBridge.isTauriNative()) {
      exportBundleAsJson(current);
      setPortableShowStatus('Vista web: manifiesto JSON descargado (usa la app de escritorio para empaquetar stems WAV/FLAC).');
      return;
    }
    const destDir = await nativeAudioBridge.pickAudioFolderNative(
      'Elegir carpeta destino para Exportar Show Portátil'
    );
    if (!destDir) return;

    const sanitizeSegment = (s: string) =>
      s.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'item';

    const stemsToCopy: Array<{
      songId: string;
      stemId: string;
      sourcePath: string;
      relativePath: string;
    }> = [];

    const portableSongs = current.songs.map((song, sIdx) => {
      const songFolder = `${String(sIdx + 1).padStart(2, '0')}_${sanitizeSegment(song.title)}`;
      return {
        ...song,
        stems: song.stems.map((st, stIdx) => {
          if (!st.nativeFilePath) return st;
          const origName = st.nativeFilePath.split(/[\\/]/).pop() || `${sanitizeSegment(st.name)}.wav`;
          const safeFile = `${String(stIdx + 1).padStart(2, '0')}_${sanitizeSegment(origName)}`;
          const relPath = `stems/${songFolder}/${safeFile}`;
          stemsToCopy.push({
            songId: song.id,
            stemId: st.id,
            sourcePath: st.nativeFilePath,
            relativePath: relPath,
          });
          // Strip machine-specific absolute path from portable manifest; relativeFilePath is authoritative
          const { nativeFilePath: _oldAbsPath, ...portableStem } = st;
          return {
            ...portableStem,
            relativeFilePath: relPath,
          };
        }),
      };
    });

    const { library: _omitLocalLibrary, ...portableBase } = current;
    const manifestPayload = {
      ...portableBase,
      songs: portableSongs,
      exportedAt: new Date().toISOString(),
      format: 'pulso-portable-show-v1',
    };

    setPortableShowStatus('Empaquetando stems y generando show_manifest.json...');
    const res = await nativeAudioBridge.exportPortableShow(
      destDir,
      JSON.stringify(manifestPayload, null, 2),
      stemsToCopy
    );
    if (!res) {
      setPortableShowStatus('Error al exportar el Show Portátil.');
      return;
    }
    const mb = (res.totalBytes / (1024 * 1024)).toFixed(1);
    const missNote = res.missingFiles.length > 0 ? ` · ${res.missingFiles.length} ausente(s)` : '';
    setPortableShowStatus(`Show exportado: ${res.copiedFiles} stems (${mb} MB)${missNote}.`);
    appendMidiLog(`Show Portátil exportado en "${res.exportedDir}" (${res.copiedFiles} stems)`);
  }, [appendMidiLog]);

  const handleImportPortableShow = useCallback(async () => {
    if (!nativeAudioBridge.isTauriNative()) {
      setPortableShowStatus('La importación de carpetas con stems requiere la app de escritorio (Tauri).');
      return;
    }
    const sourceDir = await nativeAudioBridge.pickAudioFolderNative(
      'Seleccionar carpeta de Show Portátil (con show_manifest.json)'
    );
    if (!sourceDir) return;
    setPortableShowStatus('Resolviendo rutas relativas del Show Portátil...');
    const res = await nativeAudioBridge.importPortableShow(sourceDir);
    if (!res) {
      setPortableShowStatus('No se encontró un show_manifest.json válido en esa carpeta.');
      return;
    }
    try {
      const parsed = JSON.parse(res.manifestJson) as SetlistBundle;
      if (!parsed || !Array.isArray(parsed.songs)) {
        setPortableShowStatus('El manifiesto no contiene canciones válidas.');
        return;
      }
      const rules =
        parsed.sectionColorRules ??
        bundleRef.current.sectionColorRules ??
        DEFAULT_SECTION_COLOR_RULES;
      const importedSongs = parsed.songs.map((s) => normalizeSong(s, rules));
      const importedLibrary = Array.isArray(parsed.library)
        ? parsed.library.map((s) => normalizeSong(s, rules))
        : bundleRef.current.library ?? [];
      const nextBundle: SetlistBundle = {
        ...bundleRef.current,
        ...parsed,
        songs: importedSongs,
        library: importedLibrary,
        updatedAt: new Date().toISOString(),
      };
      setBundle(nextBundle);
      void nativeAudioBridge.saveLibraryJson(JSON.stringify(nextBundle, null, 2));
      void verifyBundlePaths(nextBundle);
      if (importedSongs[0]) {
        setActiveSongId(importedSongs[0].id);
        audioEngine.loadSong(importedSongs[0], true);
      }
      const missNote = res.missingFiles.length > 0 ? ` · ${res.missingFiles.length} no encontrado(s)` : '';
      setPortableShowStatus(`Show importado: ${res.resolvedFiles} stems enlazados${missNote}.`);
      appendMidiLog(`Show Portátil importado (${importedSongs.length} canciones, ${res.resolvedFiles} stems)`);
    } catch {
      setPortableShowStatus('Error leyendo show_manifest.json.');
    }
  }, [appendMidiLog, setActiveSongId, setBundle, verifyBundlePaths]);

  const handleAddSong = (
    title: string,
    bpm: number,
    originalKey: string,
    meterNum = 4,
    meterDen = 4
  ) => {
    const id = `song-${Date.now()}`;
    const cfg = bundleRef.current.engineConfig;
    const rules = bundleRef.current.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;
    const rawSections = autoGenerateSectionsForSong(48, id, bpm, meterNum).map((sec) => ({
      ...sec,
      color: resolveSectionColor(sec.label, rules, sec.color),
    }));
    const baseSong: Song = {
      id,
      title,
      artist: 'Setlist Local',
      originalBpm: bpm,
      bpm,
      timeSignatureNumerator: meterNum,
      timeSignatureDenominator: meterDen,
      originalKey,
      key: originalKey,
      transposeSemitones: 0,
      transitionMode: 'stop',
      autoNextDelayBars: 1,
      fadeInSeconds: 0,
      fadeOutSeconds: cfg.fadeOutSeconds,
      trimStartBar: 1,
      trimEndBar: 48,
      totalBars: 48,
      notes: 'Canción añadida localmente.',
      tempoMap: [{ id: `${id}-tm-1`, bar: 1, bpm, label: 'Base' }],
      stems: createBaseStems(id, 0.85),
      sections: rawSections,
      automations: [],
      slideCues: [],
      chordProgression: [
        { rootMidi: 48, intervals: [0, 4, 7], symbol: originalKey },
        { rootMidi: 43, intervals: [0, 4, 7], symbol: 'G' },
        { rootMidi: 45, intervals: [0, 3, 7], symbol: 'Am' },
        { rootMidi: 41, intervals: [0, 4, 7], symbol: 'F' },
      ],
      cues: [],
    };
    const enriched: Song = {
      ...baseSong,
      lyrics: buildDefaultLyricsForSong(baseSong),
      customCues: [],
    };
    const newSong = cfg.globalRoutingEnabled
      ? applyRoutingMapToSong(enriched, cfg.globalRoutingMap)
      : enriched;

    setBundle((prev) => ({
      ...prev,
      userModifiedSetlist: true,
      songs: [...prev.songs, newSong],
    }));
    audioEngine.stopAndRewind();
    setActiveSongId(id);
    audioEngine.loadSong(newSong, true);
  };

  const handleDeleteSong = useCallback((songId: string) => {
    setBundle((prev) => {
      const remaining = prev.songs.filter((s) => s.id !== songId);
      if (songId === activeSongIdRef.current) {
        audioEngine.stopAndRewind();
        const nextActive = remaining[0];
        setActiveSongId(nextActive?.id ?? '');
        if (nextActive) {
          audioEngine.loadSong(nextActive, true);
        }
      }
      return {
        ...prev,
        userModifiedSetlist: true,
        songs: remaining,
      };
    });
    appendMidiLog('Canción eliminada del Setlist (guardado localmente)');
  }, [appendMidiLog]);

  /** "+ Add Click" quick song generator (Click + Guide + Ambient Pad only) */
  const handleAddClickOnlySong = () => {
    const id = `click-song-${Date.now()}`;
    const cfg = bundleRef.current.engineConfig;
    const key = padState.key || 'C';
    const stems: StemTrack[] = [
      {
        id: `${id}-click`,
        name: 'Click',
        role: 'click',
        busGroupId: 'guides',
        category: 'guides',
        color: '#F45060',
        volume: 0.85,
        pan: -1,
        muted: false,
        solo: false,
        outputBusId: 'out-1',
        memoryMode: 'ram',
        formatLabel: 'Generado · Metrónomo',
        fileSizeMb: 0.1,
        language: 'all',
      },
      {
        id: `${id}-guide`,
        name: 'Guía',
        role: 'guide',
        busGroupId: 'guides',
        category: 'guides',
        color: '#FB7185',
        volume: 0.85,
        pan: -1,
        muted: false,
        solo: false,
        outputBusId: 'out-2',
        memoryMode: 'ram',
        formatLabel: 'TTS · Smart Cue',
        fileSizeMb: 0.1,
        language: 'all',
      },
      {
        id: `${id}-pads`,
        name: 'Pads',
        role: 'pads',
        busGroupId: 'keys',
        category: 'music',
        color: '#22C58B',
        volume: 0.72,
        pan: 0.5,
        muted: false,
        solo: false,
        outputBusId: 'out-3-4',
        memoryMode: 'ram',
        formatLabel: 'Sintetizado en Vivo',
        fileSizeMb: 0.1,
      },
    ];
    const song: Song = {
      id,
      title: `Solo Click · ${bundle.songs.length + 1}`,
      artist: 'Click + Pad',
      originalBpm: 120,
      bpm: 120,
      timeSignatureNumerator: 4,
      timeSignatureDenominator: 4,
      originalKey: key,
      transposeSemitones: 0,
      transitionMode: 'stop',
      autoNextDelayBars: 1,
      fadeInSeconds: 0,
      fadeOutSeconds: cfg.fadeOutSeconds,
      trimStartBar: 1,
      trimEndBar: 64,
      totalBars: 64,
      isClickOnly: true,
      notes: 'Pista ligera generada con Click + Guía + Pad.',
      tempoMap: [{ id: `${id}-tm`, bar: 1, bpm: 120, label: 'Base' }],
      stems,
      sections: autoGenerateSectionsForSong(64, id),
      automations: [],
      chordProgression: [{ rootMidi: 48, intervals: [0, 4, 7], symbol: key }],
      cues: [],
    };
    setBundle((prev) => ({ ...prev, songs: [...prev.songs, song] }));
    audioEngine.stopAndRewind();
    setActiveSongId(id);
    audioEngine.loadSong(song, true);
    setPadState((p) => ({ ...p, enabled: true }));
  };

  /** AI Audio Import (local DSP analysis + Demucs stem separation ready pipeline) */
  const handleImportAiAudioFile = async (file: File) => {
    setIsImportingFolder(true);
    setUploadError(null);
    const songId = `ai-${Date.now()}`;
    try {
      const decoded = await audioEngine.decodeFileForAnalysis(file);
      const analysis = analyzeAudioBufferDsp(decoded.buffer, songId, 4);
      const baseTitle = file.name.replace(/\.[^/.]+$/, '');
      const bpm = analysis.detectedBpm || 120;
      const totalBars = analysis.totalBars || 48;

      // Load original mix into a full-mix stem alongside generated Click & Guide
      const stemMainId = `${songId}-mix`;
      const nativePath = (file as File & { path?: string }).path;
      await audioEngine.loadCustomAudioFile(stemMainId, file);
      if (!nativeAudioBridge.isTauriNative()) {
        void saveAudioFileToVault(stemMainId, songId, file, file.name, nativePath);
      }

      const newSong: Song = {
        id: songId,
        title: `${baseTitle} (IA)`,
        artist: 'Importación Local IA',
        originalBpm: bpm,
        bpm,
        timeSignatureNumerator: analysis.detectedMeterNumerator,
        timeSignatureDenominator: analysis.detectedMeterDenominator,
        originalKey: analysis.detectedKey,
        key: analysis.detectedKey,
        durationSec: analysis.durationSec,
        transposeSemitones: 0,
        transitionMode: 'stop',
        autoNextDelayBars: 1,
        fadeInSeconds: 0,
        fadeOutSeconds: 3,
        trimStartBar: 1,
        trimEndBar: totalBars,
        totalBars,
        notes: `Analizado localmente desde "${file.name}". BPM: ${bpm} · Tono: ${analysis.detectedKey} · ${analysis.detectedMeterNumerator}/${analysis.detectedMeterDenominator}.`,
        tempoMap: analysis.tempoMap,
        stems: [
          {
            id: `${songId}-click`,
            name: 'Click',
            role: 'click',
            busGroupId: 'guides',
            category: 'guides',
            color: '#F45060',
            volume: 0.78,
            pan: -1,
            muted: false,
            solo: false,
            outputBusId: 'out-1',
            memoryMode: 'ram',
            formatLabel: 'Auto-Generado',
            fileSizeMb: 0.1,
            language: 'all',
          },
          {
            id: stemMainId,
            name: 'Mix IA',
            role: 'keys',
            busGroupId: 'keys',
            category: 'music',
            color: '#34B3F1',
            volume: 0.9,
            pan: 0,
            muted: false,
            solo: false,
            outputBusId: 'out-3-4',
            memoryMode: 'streaming',
            formatLabel: 'Estéreo · Fuente IA',
            fileSizeMb: Math.max(0.1, Number((file.size / (1024 * 1024)).toFixed(1))),
            hasCustomFile: true,
            customFileName: file.name,
            nativeFilePath: nativePath,
          },
        ],
        sections: analysis.sections,
        automations: [],
        chordProgression: [{ rootMidi: 48, intervals: [0, 4, 7], symbol: 'C' }],
        cues: [],
      };
      newSong.lyrics = buildDefaultLyricsForSong(newSong);
      newSong.customCues = [];

      setCustomPeaks((prev) => ({ ...prev, [stemMainId]: decoded.peaks }));
      setBundle((prev) => ({ ...prev, songs: [...prev.songs, newSong] }));
      audioEngine.stopAndRewind();
      setActiveSongId(songId);
      audioEngine.loadSong(newSong, true);
      appendMidiLog(`IA Local: "${baseTitle}" analizado (${bpm} BPM, ${analysis.sections.length} secciones)`);
    } catch {
      setUploadError('No se pudo decodificar el archivo de audio.');
    } finally {
      setIsImportingFolder(false);
    }
  };

  /**
   * Imports a local folder of multitracks (supports 19+ stems), automatically detects
   * Click & Guide tracks by name, calculates exact BPM from the Click AudioBuffer,
   * detects real original Key from harmonic stems (pitchSemitones = 0), and snaps
   * every Guide section to the exact metric bar grid (barDuration = 60/bpm * beatsPerBar).
   */
  const executeFolderImport = async (
    folderName: string,
    audioFiles: File[],
    forcedClickFileName: string | null = null,
    forcedGuideFileName: string | null = null
  ) => {
    setIsImportingFolder(true);
    setUploadError(null);
    const songId = `folder-${Date.now()}`;
    void nativeAudioBridge.loadMultitrackFolder(folderName);

    try {
      const stems: StemTrack[] = [];
      const newPeaks: Record<string, number[]> = {};
      const cfg = bundleRef.current.engineConfig;
      const colorRules = bundleRef.current.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;

      let clickBuffer: AudioBuffer | null = null;
      let guideBuffer: AudioBuffer | null = null;
      let drumBuffer: AudioBuffer | null = null;
      let detectedGuideStemId: string | null = null;
      const harmonicBuffers: AudioBuffer[] = [];
      let maxDurationSec = 0;

      const nameMeta = extractMetadataFromName(folderName);
      let fileHintBpm = nameMeta.bpm;
      let fileHintKey = nameMeta.key;
      const peakGainNotes: string[] = [];

      for (const file of audioFiles.slice(0, 32)) {
        const cls = classifyStemFileName(file.name);
        if (!fileHintBpm || !fileHintKey) {
          const fm = extractMetadataFromName(file.name);
          if (!fileHintBpm && fm.bpm) fileHintBpm = fm.bpm;
          if (!fileHintKey && fm.key) fileHintKey = fm.key;
        }
        const role: StemRole =
          forcedClickFileName && file.name === forcedClickFileName
            ? 'click'
            : forcedGuideFileName && file.name === forcedGuideFileName
              ? 'guide'
              : cls.role;
        const stemId = `${songId}-${stems.length}`;
        const loaded = await audioEngine.loadCustomAudioFile(stemId, file);
        const nativePath = (file as File & { path?: string }).path;
        if (!nativeAudioBridge.isTauriNative()) {
          void saveAudioFileToVault(stemId, songId, file, file.name, nativePath);
        }
        const decodedBuf = audioEngine.getCustomBuffer(stemId);
        newPeaks[stemId] = loaded.peaks;
        if (loaded.duration > maxDurationSec) maxDurationSec = loaded.duration;

        // Auto-Leveling (Peak Normalization targeting -6.0 dBFS headroom per stem)
        let initialVolume = 0.85;
        if (decodedBuf) {
          const norm = computeStemPeakGain(decodedBuf, -6.0);
          initialVolume = norm.gain;
          if (norm.peakDb > -6.0) {
            peakGainNotes.push(`${cls.cleanName}: ${norm.peakDb} dBFS`);
          }
          if (role === 'click' && !clickBuffer) {
            clickBuffer = decodedBuf;
          } else if (role === 'guide' && !guideBuffer) {
            guideBuffer = decodedBuf;
            detectedGuideStemId = stemId;
          } else if (role === 'drums' && !drumBuffer) {
            drumBuffer = decodedBuf;
          }
          if (['pads', 'keys', 'guitar', 'bass', 'synth'].includes(role)) {
            harmonicBuffers.push(decodedBuf);
          }
        }

        const ext = file.name.split('.').pop()?.toUpperCase() ?? 'AUDIO';
        const autoBus = cfg.globalRoutingEnabled
          ? cfg.globalRoutingMap[role] ?? cls.defaultBusId
          : cls.defaultBusId;

        stems.push({
          id: stemId,
          name: cls.cleanName,
          role,
          category: cls.category,
          busGroupId: inferBusGroup(role),
          color: cls.color,
          volume: initialVolume,
          pan: cfg.autoPanEnabled
            ? role === 'click' || role === 'guide'
              ? -1
              : 1
            : 0,
          muted: false,
          solo: false,
          outputBusId: autoBus,
          memoryMode: file.size > 40 * 1024 * 1024 ? 'streaming' : 'ram',
          formatLabel: `${ext} · ${(loaded.sampleRate / 1000).toFixed(1)} kHz`,
          fileSizeMb: Math.max(0.1, Number((file.size / (1024 * 1024)).toFixed(1))),
          hasCustomFile: true,
          customFileName: file.name,
          nativeFilePath: nativePath,
          isPad: Boolean(cls.isPad || role === 'pads'),
        });
      }

      const tempoSourceBuf = clickBuffer ?? drumBuffer ?? guideBuffer ?? harmonicBuffers[0] ?? null;
      const bpmInfo = tempoSourceBuf
        ? detectExactBpmFromClickBuffer(tempoSourceBuf, Boolean(clickBuffer))
        : { bpm: fileHintBpm ?? 120, beatsPerBar: 4, meterNumerator: 4, meterDenominator: 4, confidence: 0, onsetSamples: [], firstBeatSec: 0 };

      const exactBpm =
        fileHintBpm && (!clickBuffer || bpmInfo.confidence < 0.55)
          ? fileHintBpm
          : bpmInfo.bpm;
      const meterNum = bpmInfo.meterNumerator;
      const meterDen = bpmInfo.meterDenominator;
      const beatsPerBar = bpmInfo.beatsPerBar || 4;
      const barDuration = (60 / exactBpm) * beatsPerBar;
      const totalBars = maxDurationSec > 0 ? Math.max(8, Math.ceil(maxDurationSec / barDuration)) : 48;

      const keyResult = detectRealKeyFromHarmonicBuffers(
        harmonicBuffers.length > 0 ? harmonicBuffers : tempoSourceBuf ? [tempoSourceBuf] : []
      );
      const originalKey =
        fileHintKey && keyResult.confidence < 0.65 ? fileHintKey : keyResult.key;

      const guideResult = guideBuffer
        ? analyzeGuideAudioBuffer(guideBuffer, {
            clickBuffer: clickBuffer ?? drumBuffer,
            fallbackBpm: exactBpm,
            meterNumerator: meterNum,
            meterDenominator: meterDen,
            sensitivity: guideSensitivity,
            barOffset: guideBarOffset,
            seedPrefix: songId,
            colorRules,
          })
        : null;

      const sections = (
        guideResult?.sections ??
        autoGenerateSectionsForSong(totalBars, songId, exactBpm, beatsPerBar, colorRules)
      ).map((sec) => ({
        ...sec,
        color: resolveSectionColor(sec.label, colorRules, sec.color),
      }));

      const autoGainBuffers = [
        ...harmonicBuffers,
        ...(drumBuffer ? [drumBuffer] : []),
      ];
      const autoGain = computeSongAutoGain(autoGainBuffers);

      const newSong: Song = {
        id: songId,
        title: folderName,
        artist: 'Carpeta Local',
        originalBpm: exactBpm,
        bpm: exactBpm,
        timeSignatureNumerator: meterNum,
        timeSignatureDenominator: meterDen,
        originalKey,
        key: originalKey,
        durationSec: maxDurationSec > 0 ? maxDurationSec : undefined,
        transposeSemitones: 0,
        transitionMode: 'stop',
        autoNextDelayBars: 1,
        fadeInSeconds: 0,
        fadeOutSeconds: cfg.fadeOutSeconds,
        trimStartBar: 1,
        trimEndBar: totalBars,
        totalBars,
        trimGain: autoGain.trimGain,
        integratedRmsDb: autoGain.integratedRmsDb,
        peakDb: autoGain.peakDb,
        autoGainEnabled: true,
        notes: `Importada desde "${folderName}" (${stems.length} pistas). Click: ${clickBuffer ? 'Detectado' : 'Auto'} · Guía: ${guideBuffer ? 'Detectada' : 'Auto'} · ${exactBpm} BPM · Tono ${originalKey} · Auto-Gain ${(20 * Math.log10(Math.max(0.1, autoGain.trimGain))).toFixed(1)} dB.`,
        tempoMap: [
          {
            id: `${songId}-tm-1`,
            bar: 1,
            bpm: exactBpm,
            label: clickBuffer ? 'Click exacto' : drumBuffer ? 'Batería' : 'DSP',
          },
        ],
        stems,
        sections,
        automations: [],
        chordProgression: [{ rootMidi: 48, intervals: [0, 4, 7], symbol: originalKey }],
        cues: [],
      };
      newSong.lyrics = buildDefaultLyricsForSong(newSong);
      newSong.customCues = [];

      setCustomPeaks((prev) => ({ ...prev, ...newPeaks }));
      if (detectedGuideStemId) setGuideStemId(detectedGuideStemId);
      if (guideResult?.voiceCues) setLastVoiceCues(guideResult.voiceCues);
      setLastGuideSummary(
        `Importado: ${stems.length} pistas · ${exactBpm} BPM (${clickBuffer ? 'Click real' : 'DSP'}) · Tono ${originalKey} · ${sections.length} secciones con tus colores.`
      );

      setBundle((prev) => ({
        ...prev,
        library: [newSong, ...(prev.library ?? [])],
        songs: [...prev.songs, newSong],
        userModifiedSetlist: true,
      }));
      audioEngine.stopAndRewind();
      setActiveSongId(songId);
      audioEngine.loadSong(newSong, true);
    } catch {
      setUploadError('No se pudieron decodificar los archivos de la carpeta seleccionada.');
    } finally {
      setIsImportingFolder(false);
    }
  };

  const handleImportFolder = async (fileList: FileList) => {
    const audioFiles = Array.from(fileList).filter((f) =>
      /\.(alac|flac|aiff|aif|wav|mp3|aac|m4a|ogg|oga|wma)$/i.test(f.name)
    );
    if (audioFiles.length === 0) {
      setUploadError(
        'La carpeta no contiene archivos de audio compatibles (ALAC, FLAC, AIFF, WAV, MP3, AAC, OGG Vorbis, WMA).'
      );
      return;
    }

    const firstPath = (audioFiles[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const folderName = firstPath.split('/')[0] || 'Multitrack Local';

    let detectedClickFileName: string | null = null;
    let detectedGuideFileName: string | null = null;
    for (const f of audioFiles) {
      const cls = classifyStemFileName(f.name);
      if (cls.role === 'click' && !detectedClickFileName) detectedClickFileName = f.name;
      if (cls.role === 'guide' && !detectedGuideFileName) detectedGuideFileName = f.name;
    }

    // Reject automatic import if Click/Tempo or Guide/Cues is missing; ask user to assign manually or reject
    if (!detectedClickFileName || !detectedGuideFileName) {
      setPendingImport({
        folderName,
        files: audioFiles,
        detectedClickFileName,
        detectedGuideFileName,
      });
      return;
    }

    await executeFolderImport(folderName, audioFiles, detectedClickFileName, detectedGuideFileName);
  };

  /** Compiles Drag & Drop Medley Builder blocks into one continuous playable song */
  const handleCommitMedley = (
    title: string,
    targetBpm: number,
    targetKey: string,
    blocks: MedleyBlock[],
    autoAdjustBpm: boolean,
    crossfadeSec = 1.2,
    autoMatchKey = true
  ) => {
    const id = `medley-${Date.now()}`;
    const cfg = bundleRef.current.engineConfig;
    const sections: SongSection[] = [];
    const medleySegments: MedleySegment[] = [];
    const tempoMap: TempoMapPoint[] = [];
    let cursor = 1;
    let timeCursorSec = 0;

    blocks.forEach((b, i) => {
      const segLengthBars = b.lengthBars + b.transitionBars;
      const blockBpm = autoAdjustBpm ? targetBpm : b.originalBpm;
      const mNum = b.timeSignatureNumerator ?? 4;
      const mDen = b.timeSignatureDenominator ?? 4;
      const beatsPerBar =
        mDen === 8 && (mNum === 6 || mNum === 9 || mNum === 12)
          ? mNum / 3
          : mNum * (4 / Math.max(2, mDen));
      const barDurSec = (60 / Math.max(30, blockBpm)) * Math.max(1, beatsPerBar);
      const segStartSec = Number(timeCursorSec.toFixed(4));
      const segEndSec = Number((timeCursorSec + segLengthBars * barDurSec).toFixed(4));
      const secId = `${id}-sec-${i}`;
      const segXfade = i === 0 ? 0 : Math.max(0, Math.min(6, crossfadeSec));

      sections.push({
        id: secId,
        label: `${b.sectionLabel} (${b.sourceSongTitle.split(' ')[0]})`,
        shortLabel: b.shortLabel,
        startBar: cursor,
        lengthBars: segLengthBars,
        startTimeSec: segStartSec,
        endTimeSec: segEndSec,
        color: b.color,
        sourceSongId: b.sourceSongId,
        sourceBpm: b.originalBpm,
        sourceKey: b.originalKey,
        sourceMeterNumerator: mNum,
        sourceMeterDenominator: mDen,
        sourceStemMap: b.sourceStemMap,
        sourceStartOffsetSec: b.sourceStartOffsetSec,
        crossfadeSec: segXfade,
        medleyAutoMatchKey: autoMatchKey,
      });

      medleySegments.push({
        id: `${id}-seg-${i}`,
        sectionId: secId,
        sourceSongId: b.sourceSongId,
        sourceSongTitle: b.sourceSongTitle,
        label: b.sectionLabel,
        startBar: cursor,
        lengthBars: segLengthBars,
        startTime: segStartSec,
        endTime: segEndSec,
        sourceStartTime: b.sourceStartOffsetSec ?? 0,
        sourceBpm: b.originalBpm,
        sourceKey: b.originalKey,
        sourceMeterNumerator: mNum,
        sourceMeterDenominator: mDen,
        crossfadeSec: segXfade,
        autoMatchKey,
        sourceStemMap: b.sourceStemMap ?? {},
      });

      const lastTm = tempoMap[tempoMap.length - 1];
      if (!lastTm || lastTm.bpm !== blockBpm) {
        tempoMap.push({
          id: `${id}-tm-${i}`,
          bar: cursor,
          bpm: blockBpm,
          label: b.sourceSongTitle,
        });
      }

      cursor += segLengthBars;
      timeCursorSec = segEndSec;
    });

    const totalBars = Math.max(8, cursor - 1);
    const firstNum = blocks[0]?.timeSignatureNumerator ?? 4;
    const firstDen = blocks[0]?.timeSignatureDenominator ?? 4;
    const rawMedley: Song = {
      id,
      title,
      artist: 'Medley en Vivo',
      originalBpm: targetBpm,
      bpm: targetBpm,
      timeSignatureNumerator: firstNum,
      timeSignatureDenominator: firstDen,
      originalKey: targetKey,
      durationSec: timeCursorSec,
      transposeSemitones: 0,
      transitionMode: 'stop',
      autoNextDelayBars: 1,
      fadeInSeconds: 0,
      fadeOutSeconds: cfg.fadeOutSeconds,
      trimStartBar: 1,
      trimEndBar: totalBars,
      totalBars,
      isMedley: true,
      medleySegments,
      notes: `Medley unificado con ${blocks.length} secciones (Crossfade ${crossfadeSec.toFixed(1)}s${autoMatchKey ? ' · Tono igualado' : ''}).`,
      tempoMap,
      stems: createBaseStems(id, 1.25),
      sections,
      automations: [],
      chordProgression: blocks[0]?.chordProgression ?? [
        { rootMidi: 48, intervals: [0, 4, 7], symbol: 'C' },
      ],
      cues: [],
    };
    rawMedley.lyrics = buildDefaultLyricsForSong(rawMedley);
    rawMedley.customCues = [];
    const medleySong = cfg.globalRoutingEnabled
      ? applyRoutingMapToSong(rawMedley, cfg.globalRoutingMap)
      : rawMedley;

    const allKnown = Array.from(
      new Map([...(bundleRef.current.library ?? []), ...bundleRef.current.songs].map((s) => [s.id, s])).values()
    );
    const mappedCount = audioEngine.hydrateMedleyBuffers(medleySong, allKnown);
    appendMidiLog(`Medley "${title}" creado (${medleySegments.length} segmentos · ${mappedCount} canción(es) con audio real encadenado)`);

    setBundle((prev) => ({ ...prev, songs: [...prev.songs, medleySong] }));
    audioEngine.stopAndRewind();
    setActiveSongId(id);
    audioEngine.loadSong(medleySong, true);
    setActiveView('escenario');
  };

  const handleLoadStemFile = async (stemId: string, file: File) => {
    setUploadError(null);
    setLoadingStemId(stemId);
    try {
      const info = await audioEngine.loadCustomAudioFile(stemId, file);
      const nativePath = (file as File & { path?: string }).path;
      if (activeSongIdRef.current && !nativeAudioBridge.isTauriNative()) {
        void saveAudioFileToVault(stemId, activeSongIdRef.current, file, file.name, nativePath);
      }
      if (nativeAudioBridge.isTauriNative() && nativePath) {
        const cfg = bundleRef.current.engineConfig;
        const active = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
        const st = active?.stems.find((item) => item.id === stemId);
        const bus = buildOutputBuses(cfg.outputChannelCount).find(
          (b) => b.id === st?.outputBusId
        );
        void nativeAudioBridge.loadStemFile(stemId, nativePath, bus?.channelIndices ?? [0, 1]);
      }
      clearMissingStem(stemId);
      setCustomPeaks((prev) => ({ ...prev, [stemId]: info.peaks }));
      const sizeMb = Number((file.size / (1024 * 1024)).toFixed(1));
      const ext = file.name.split('.').pop()?.toUpperCase() ?? 'AUDIO';
      handleUpdateStem(stemId, {
        hasCustomFile: true,
        customFileName: file.name,
        nativeFilePath: nativePath,
        formatLabel: `${ext} · ${(info.sampleRate / 1000).toFixed(1)} kHz`,
        fileSizeMb: Math.max(0.1, sizeMb),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'formato inválido o archivo corrupto';
      setUploadError(
        `No se pudo decodificar "${file.name}". Usa un archivo WAV, AIFF, FLAC, MP3 o M4A válido.`
      );
      void nativeAudioBridge.appendDiagnosticLog(
        'ERROR',
        'AUDIO_LOAD',
        `Error al cargar "${file.name}": ${msg}`
      );
    } finally {
      setLoadingStemId(null);
    }
  };

  const handleRelocateStem = useCallback(
    async (stemId: string) => {
      if (nativeAudioBridge.isTauriNative()) {
        const selectedPath = await nativeAudioBridge.pickAudioFileNative(
          'Relocalizar pista de audio'
        );
        if (!selectedPath) return;
        const fileName = selectedPath.split(/[\\/]/).pop() || selectedPath;
        const ext = fileName.split('.').pop()?.toUpperCase() ?? 'AUDIO';
        const cfg = bundleRef.current.engineConfig;
        const active = bundleRef.current.songs.find((s) => s.id === activeSongIdRef.current);
        const st = active?.stems.find((item) => item.id === stemId);
        const bus = buildOutputBuses(cfg.outputChannelCount).find(
          (b) => b.id === st?.outputBusId
        );
        await nativeAudioBridge.loadStemFile(stemId, selectedPath, bus?.channelIndices ?? [0, 1]);
        handleUpdateStem(stemId, {
          nativeFilePath: selectedPath,
          customFileName: fileName,
          hasCustomFile: true,
          formatLabel: `${ext} · Disco local`,
        });
        clearMissingStem(stemId);
        appendMidiLog(`Archivo relocalizado: ${fileName}`);
        return;
      }
      relocateTargetStemIdRef.current = stemId;
      relocateFileInputRef.current?.click();
    },
    [appendMidiLog, clearMissingStem, handleUpdateStem]
  );

  const handleAddStemChannel = async (file: File) => {
    const currentSong = bundleRef.current.songs.find(
      (s) => s.id === activeSongIdRef.current
    );
    if (!currentSong) return;
    setUploadError(null);
    const stemId = `${currentSong.id}-ch-${Date.now()}`;
    setLoadingStemId(stemId);
    try {
      const cls = classifyStemFileName(file.name);
      const info = await audioEngine.loadCustomAudioFile(stemId, file);
      const nativePath = (file as File & { path?: string }).path;
      if (!nativeAudioBridge.isTauriNative()) {
        void saveAudioFileToVault(stemId, currentSong.id, file, file.name, nativePath);
      }
      setCustomPeaks((prev) => ({ ...prev, [stemId]: info.peaks }));

      const cfg = bundleRef.current.engineConfig;
      const ext = file.name.split('.').pop()?.toUpperCase() ?? 'AUDIO';
      const autoBus = cfg.globalRoutingEnabled
        ? cfg.globalRoutingMap[cls.role] ?? cls.defaultBusId
        : cls.defaultBusId;

      const newStem: StemTrack = {
        id: stemId,
        name: cls.cleanName,
        role: cls.role,
        category: cls.category,
        busGroupId: inferBusGroup(cls.role),
        color: cls.color,
        volume: 0.8,
        pan: cfg.autoPanEnabled
          ? cls.role === 'click' || cls.role === 'guide'
            ? -1
            : 1
          : 0,
        muted: false,
        solo: false,
        outputBusId: autoBus,
        memoryMode: file.size > 40 * 1024 * 1024 ? 'streaming' : 'ram',
        formatLabel: `${ext} · ${(info.sampleRate / 1000).toFixed(1)} kHz`,
        fileSizeMb: Math.max(0.1, Number((file.size / (1024 * 1024)).toFixed(1))),
        hasCustomFile: true,
        customFileName: file.name,
        nativeFilePath: nativePath,
      };

      if (nativeAudioBridge.isTauriNative() && nativePath) {
        const bus = buildOutputBuses(cfg.outputChannelCount).find((b) => b.id === autoBus);
        void nativeAudioBridge.loadStemFile(stemId, nativePath, bus?.channelIndices ?? [0, 1]);
      }

      const nextSong: Song = {
        ...currentSong,
        stems: [...currentSong.stems, newStem],
      };
      handleUpdateSong(nextSong);
      appendMidiLog(`Canal agregado: "${cls.cleanName}" (${ext})`);
    } catch {
      setUploadError(
        `No se pudo decodificar "${file.name}". Usa un archivo WAV, AIFF, FLAC, MP3 o M4A válido.`
      );
    } finally {
      setLoadingStemId(null);
    }
  };

  const handleRemoveStemChannel = (stemId: string) => {
    const currentSong = bundleRef.current.songs.find(
      (s) => s.id === activeSongIdRef.current
    );
    if (!currentSong) return;
    const removed = currentSong.stems.find((s) => s.id === stemId);
    const nextSong: Song = {
      ...currentSong,
      stems: currentSong.stems.filter((s) => s.id !== stemId),
    };
    handleUpdateSong(nextSong);
    setCustomPeaks((prev) => {
      const next = { ...prev };
      delete next[stemId];
      return next;
    });
    if (removed) {
      appendMidiLog(`Canal eliminado: "${removed.name}"`);
    }
  };

  const handleClearAllSoloMute = () => {
    if (!activeSong) return;
    handleUpdateSong({
      ...activeSong,
      stems: activeSong.stems.map((s) => ({ ...s, muted: false, solo: false })),
    });
    setBundle((prev) => ({
      ...prev,
      mixerBuses: (prev.mixerBuses ?? DEFAULT_MIXER_BUSES).map((b) => ({
        ...b,
        muted: false,
        solo: false,
      })),
    }));
  };

  const handleConnectMidi = async () => {
    const res = await midiManager.connect();
    setMidiInputs(res.inputs);
    setMidiOutputs(res.outputs);
    setMidiError(res.error);
    if (res.outputs.length > 0 && !selectedOutputId) {
      setSelectedOutputId(res.outputs[0].id);
    }
  };

  const handleLoadLooptimusPreset = () => {
    setBundle((prev) => ({
      ...prev,
      midiMappings: LOOPTIMUS_MIDI_MAPPINGS,
    }));
    appendMidiLog('Perfil preconfigurado Looptimus cargado (6 botones + Aux)');
  };

  const handleAddCue = (cueData: Omit<MidiDmxCue, 'id'>) => {
    if (!activeSong) return;
    const cue: MidiDmxCue = { ...cueData, id: `cue-${Date.now()}` };
    handleUpdateSong({ ...activeSong, cues: [...activeSong.cues, cue] });
  };

  const handleDeleteCue = (cueId: string) => {
    if (!activeSong) return;
    handleUpdateSong({
      ...activeSong,
      cues: activeSong.cues.filter((c) => c.id !== cueId),
    });
  };

  const handleFireCue = (cue: MidiDmxCue) => {
    const sent = midiManager.sendCue(cue, selectedOutputId);
    appendMidiLog(
      `[Prueba] ${cue.type} CH ${cue.channel} #${cue.param1} (${cue.param2}) · ${cue.label}${sent ? ' → MIDI Out' : ' (Simulado)'}`
    );
  };

  const handleClearMidiMapping = (action: MidiActionId) => {
    setBundle((prev) => ({
      ...prev,
      midiMappings: prev.midiMappings.map((m) =>
        m.action === action ? { ...m, type: null, channel: null, data1: null } : m
      ),
    }));
  };

  const handleRegenerateShareCode = () => {
    setBundle((prev) => ({ ...prev, shareCode: generateShareCode() }));
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SetlistBundle;
      if (!Array.isArray(parsed.songs) || parsed.songs.length === 0) return;
      audioEngine.stopAndRewind();
      setBundle({
        ...createDefaultBundle(),
        ...parsed,
        mixerBuses: parsed.mixerBuses ?? DEFAULT_MIXER_BUSES,
        engineConfig: {
          ...createDefaultBundle().engineConfig,
          ...(parsed.engineConfig ?? {}),
          smpte: {
            ...createDefaultBundle().engineConfig.smpte,
            ...(parsed.engineConfig?.smpte ?? {}),
          },
        },
      });
      setActiveSongId(parsed.songs[0].id);
      audioEngine.loadSong(parsed.songs[0], true);
      setSaveNotice(true);
      window.setTimeout(() => setSaveNotice(false), 1800);
    } catch {
      // ignore invalid file
    }
  };

  const handleResetAll = () => {
    audioEngine.stopAndRewind();
    smpteGenerator.stop();
    void clearAudioVault();
    const fresh = createDefaultBundle();
    setBundle(fresh);
    setActiveSongId(fresh.songs[0]?.id ?? '');
    if (fresh.songs[0]) {
      audioEngine.loadSong(fresh.songs[0], true);
    }
    setCustomPeaks({});
  };

  // Receptora listener (control_event + transport song/section changes):
  // executes FreeStyler DMX, ProPresenter, and OBS cues received from Master laptop
  useEffect(() => {
    const unsubControl = playbackSync.subscribeControlEvents((ev) => {
      const cfg = bundleRef.current.engineConfig;
      if (cfg.syncRole !== 'receiver') return;
      if (ev.dmxAction && (cfg.freeStyler?.enabled ?? false)) {
        void freestylerBridge.triggerSectionScene(cfg.freeStyler!, ev.dmxAction).then((res) => {
          appendMidiLog(`Receptora DMX [${ev.sectionLabel ?? ''}] → ${res.summary}`);
        });
      }
      if (ev.slideCue && (cfg.proPresenter?.enabled || cfg.proPresenter?.midiFallbackEnabled)) {
        void propresenterBridge.triggerSlideByIndex(
          cfg.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG,
          ev.slideCue.slideIndex,
          selectedOutputIdRef.current
        );
        appendMidiLog(`Receptora ProP [${ev.sectionLabel ?? ''}] → Slide ${ev.slideCue.slideIndex}`);
      }
      if (ev.obsScene && (cfg.obs?.enabled ?? false)) {
        const ok = obsBridge.setCurrentScene(ev.obsScene);
        if (ok) appendMidiLog(`Receptora OBS → "${ev.obsScene}"`);
      }
      if (ev.oscAddress?.trim() && (cfg.qlcOsc?.enabled ?? false)) {
        void sendQlcSceneCue(cfg.qlcOsc!, ev.oscAddress, false).then((res) => {
          if (!res.skipped) appendMidiLog(`Receptora QLC+ [${ev.sectionLabel ?? ''}] → ${res.message}`);
        });
      }
    });

    const unsubTransport = playbackSync.subscribe((payload) => {
      const cfg = bundleRef.current.engineConfig;
      if (cfg.syncRole !== 'receiver') return;
      const incomingSection = payload.currentSection ?? payload.activeSectionLabel ?? '';
      const triggerKey = `${payload.songId}::${incomingSection}`;
      if (triggerKey === lastReceiverTriggerRef.current) return;
      lastReceiverTriggerRef.current = triggerKey;

      const knownSongs = [...bundleRef.current.songs, ...(bundleRef.current.library ?? [])];
      const matchedSong = knownSongs.find((s) => s.id === payload.songId);
      if (matchedSong && payload.songId !== activeSongIdRef.current) {
        setActiveSongId(matchedSong.id);
      }

      const secIdx = (matchedSong?.sections ?? payload.songSnapshot?.sections ?? []).findIndex(
        (s) =>
          (payload.activeSectionId && s.id === payload.activeSectionId) ||
          (incomingSection && s.label.toLowerCase() === incomingSection.toLowerCase())
      );
      const sec =
        secIdx >= 0
          ? (matchedSong?.sections ?? payload.songSnapshot?.sections ?? [])[secIdx]
          : undefined;

      if (sec?.dmxAction && (cfg.freeStyler?.enabled ?? false)) {
        void freestylerBridge.triggerSectionScene(cfg.freeStyler!, sec.dmxAction).then((res) => {
          appendMidiLog(`Receptora Sync DMX [${sec.label}] → ${res.summary}`);
        });
      }
      if (cfg.proPresenter?.enabled || cfg.proPresenter?.midiFallbackEnabled) {
        const slideIdx = sec?.slideCue?.slideIndex ?? (secIdx >= 0 ? secIdx + 1 : 0);
        if (slideIdx > 0) {
          void propresenterBridge.triggerSlideByIndex(
            cfg.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG,
            slideIdx,
            selectedOutputIdRef.current
          );
          appendMidiLog(`Receptora Sync ProP [${incomingSection || payload.songTitle}] → Slide ${slideIdx}`);
        }
      }
      if (sec?.obsScene && (cfg.obs?.enabled ?? false)) {
        const ok = obsBridge.setCurrentScene(sec.obsScene);
        if (ok) appendMidiLog(`Receptora Sync OBS [${sec.label}] → "${sec.obsScene}"`);
      }
      const secQlc = resolveQlcSceneAddress(sec);
      if (secQlc && (cfg.qlcOsc?.enabled ?? false)) {
        void sendQlcSceneCue(cfg.qlcOsc!, secQlc, false).then((res) => {
          if (!res.skipped) appendMidiLog(`Receptora Sync QLC+ [${sec?.label ?? ''}] → ${res.message}`);
        });
      }
    });

    return () => {
      unsubControl();
      unsubTransport();
    };
  }, [appendMidiLog]);

  // Dedicated synced mobile / companion modes
  if (appMode === 'monitor') {
    return (
      <PersonalMonitorView
        initialSong={activeSong}
        shareCode={bundle.shareCode}
        onExit={() => setAppMode('console')}
      />
    );
  }

  if (appMode === 'teleprompter' && activeSong) {
    return (
      <div className="h-screen w-screen bg-[#0B0D11] p-3 flex flex-col gap-2">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setAppMode('console')}
            className="px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-white hover:bg-white/[0.12] cursor-pointer"
          >
            Volver a Consola
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <LyricsTeleprompterView
            song={activeSong}
            currentBar={snapshot.currentBar}
            displayBeat={snapshot.displayBeat}
            isPlaying={snapshot.isPlaying}
            vampMode={vampMode}
            shareCode={bundle.shareCode}
            onSeekBar={(bar) => audioEngine.seekToBar(bar)}
            onPlayPause={() => void handlePlayPause()}
            onToggleVamp={() => setVampMode((v) => !v)}
            onJumpSection={(secId) => audioEngine.requestSectionJump(secId)}
          />
        </div>
      </div>
    );
  }

  // --- Mi Librería & Settings handlers ---
  const handleAddLibraryToSetlist = (song: Song) => {
    const clone: Song = {
      ...song,
      id: `${song.id}-set-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setBundle((prev) => ({
      ...prev,
      songs: [...prev.songs, clone],
      userModifiedSetlist: true,
    }));
    if (!activeSongId) {
      setActiveSongId(clone.id);
    }
    appendMidiLog(`"${song.title}" agregada al Setlist`);
  };

  const handleCreateSongInLibrary = (title: string, artist: string, bpm: number, key: string) => {
    const id = `lib-${Date.now()}`;
    const stems = createBaseStems(id, 1);
    const created: Song = {
      id,
      title,
      artist,
      originalBpm: bpm,
      bpm,
      timeSignatureNumerator: 4,
      timeSignatureDenominator: 4,
      originalKey: key,
      key,
      transposeSemitones: 0,
      transitionMode: 'stop',
      autoNextDelayBars: 1,
      fadeInSeconds: 0,
      fadeOutSeconds: bundle.engineConfig.fadeOutSeconds,
      trimStartBar: 1,
      trimEndBar: 48,
      totalBars: 48,
      notes: 'Creada en Mi Librería',
      tempoMap: [{ id: `${id}-tm`, bar: 1, bpm, label: 'Base' }],
      automations: [],
      stems,
      sections: autoGenerateSectionsForSong(48, id, bpm, 4),
      chordProgression: [{ rootMidi: 48, intervals: [0, 4, 7], symbol: key }],
      cues: [],
      createdAt: new Date().toISOString(),
    };
    setBundle((prev) => ({
      ...prev,
      library: [created, ...(prev.library ?? [])],
    }));
  };

  const handleDeleteFromLibrary = (songId: string) => {
    void deleteSongAudioFromVault(songId);
    setBundle((prev) => ({
      ...prev,
      library: (prev.library ?? []).filter((s) => s.id !== songId),
    }));
  };

  const handleDownloadSongJson = (song: Song) => {
    const blob = new Blob([JSON.stringify(song, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'cancion'}.pulso.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleLoadDemoSongs = () => {
    const count = loadDemoProject();
    appendMidiLog(`${count} demos cargados en Mi Librería`);
  };

  const handleUpdateObs = (patch: Partial<ObsConfig>) => {
    setBundle((prev) => ({
      ...prev,
      engineConfig: {
        ...prev.engineConfig,
        obs: { ...(prev.engineConfig.obs ?? DEFAULT_OBS_CONFIG), ...patch },
      },
    }));
  };

  const handleUpdateDmxPatch = (next: DmxPatchFixture[]) => {
    setBundle((prev) => ({ ...prev, dmxPatch: next }));
  };

  const handleUpdateAuxLabel = (busId: string, label: string) => {
    setBundle((prev) => ({
      ...prev,
      customAuxLabels: { ...(prev.customAuxLabels ?? {}), [busId]: label },
    }));
  };

  const handleResetAuxLabels = () => {
    setBundle((prev) => ({ ...prev, customAuxLabels: {} }));
  };

  const handleUpdateMasterEq = (nextEq: SixBandEqConfig) => {
    setBundle((prev) => ({ ...prev, masterEq: nextEq }));
  };

  const handleUpdateBusGroups = (nextGroups: BusGroupConfig[]) => {
    setBundle((prev) => ({ ...prev, busGroups: nextGroups }));
  };

  const handleSaveLibrarySongMetadata = (updated: Song) => {
    setBundle((prev) => ({
      ...prev,
      library: (prev.library ?? []).map((s) => (s.id === updated.id ? updated : s)),
      songs: prev.songs.map((s) =>
        s.id === updated.id || s.id.startsWith(`${updated.id}-set-`)
          ? {
              ...s,
              title: updated.title,
              artist: updated.artist,
              description: updated.description,
              notes: updated.notes,
              coverImage: updated.coverImage,
              bpm: updated.bpm,
              originalBpm: updated.originalBpm,
              originalKey: updated.originalKey,
              key: updated.key,
              timeSignatureNumerator: updated.timeSignatureNumerator,
              timeSignatureDenominator: updated.timeSignatureDenominator,
              oscAddress: updated.oscAddress,
              oscValue: updated.oscValue,
            }
          : s
      ),
    }));
  };

  const resolvedBusGroups: BusGroupConfig[] =
    bundle.busGroups && bundle.busGroups.length > 0
      ? bundle.busGroups
      : mixerBuses.map((b) => ({
          id: b.id,
          label: b.label,
          shortLabel: b.label.slice(0, 10),
          color: b.color,
          outputBusId: 'out-1-2',
        }));

  const safeActiveSong = activeSong ?? EMPTY_FALLBACK_SONG;

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden transition-colors duration-200">
      {/* Official Pulso Dynamic Theme Studio Top Bar */}
      <header className="flex items-center justify-between gap-3 px-4 h-12 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] backdrop-blur-md shrink-0 z-30 transition-colors duration-200">
        {/* Left: Amber Waveform Brand Mark + Pulso */}
        <button
          type="button"
          onClick={() => setActiveView('escenario')}
          className="flex items-center gap-2 font-display text-[19px] font-bold tracking-tight text-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shadow-[0_0_16px_rgba(251,191,36,0.22)]">
            <AudioWaveform className="w-4 h-4 text-amber-400" />
          </span>
          <span className="text-amber-300">Pulso</span>
        </button>

        {/* Center: Compact Navigation Pills */}
        <nav
          className="flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.03] border border-white/[0.07] overflow-x-auto"
          aria-label="Navegación principal"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'text-[#8B93A4] hover:text-[#E5E7EB] hover:bg-white/[0.04]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right: ENSAYO | EN VIVO Switch + Re-analizar Guía + Compartir + Guardar */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center p-0.5 rounded-xl bg-[#090B10] border border-white/[0.09]">
            <button
              type="button"
              onClick={() => setStageMode('ensayo')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                stageMode === 'ensayo'
                  ? 'bg-amber-400 text-[#090A0D] shadow-[0_0_16px_rgba(251,191,36,0.4)]'
                  : 'text-[#8B93A4] hover:text-white'
              }`}
            >
              {stageMode === 'ensayo' && <span className="w-1.5 h-1.5 rounded-full bg-[#090A0D]" />}
              ENSAYO
            </button>
            <button
              type="button"
              onClick={() => {
                setStageMode('vivo');
                setShowGuideAnalyzer(false);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                stageMode === 'vivo'
                  ? 'bg-amber-400 text-[#090A0D] shadow-[0_0_16px_rgba(251,191,36,0.4)]'
                  : 'text-[#8B93A4] hover:text-white'
              }`}
            >
              {stageMode === 'vivo' && <span className="w-1.5 h-1.5 rounded-full bg-[#090A0D]" />}
              EN VIVO
            </button>
          </div>

          {stageMode === 'ensayo' && activeView === 'escenario' && (
            <button
              type="button"
              onClick={() => setShowGuideAnalyzer((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-xl border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                showGuideAnalyzer
                  ? 'bg-amber-400/25 border-amber-400/70 text-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.28)]'
                  : 'bg-amber-500/10 border-amber-400/35 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Re-analizar Guía
            </button>
          )}

          {proPresenterConnected && (
            <span
              className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-200 whitespace-nowrap"
              title="ProPresenter LAN API activa"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              ProPresenter Conectado
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowStageLanModal(true)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold rounded-xl border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              stageServerStatus.running
                ? 'bg-emerald-500/20 border-emerald-400/55 text-emerald-100'
                : 'bg-white/[0.04] border-white/[0.09] text-[#D1D5DB] hover:text-white hover:bg-white/[0.08]'
            }`}
            title="Abrir Stage View (Red Local) para celulares y tablets con código QR"
          >
            {stageServerStatus.running ? (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            ) : (
              <MonitorSmartphone className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline">Stage View</span>
          </button>

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="p-1.5 rounded-xl bg-white/[0.04] border border-white/[0.09] text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] transition-all shrink-0 cursor-pointer"
            title="Ajustes (Settings), Temas, AUX y Sync Master/Receptora"
            aria-label="Abrir Ajustes"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-xl bg-white/[0.04] border border-white/[0.09] text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Share className="w-3.5 h-3.5 text-[#9CA3AF]" />
            Compartir
          </button>
          <button
            type="button"
            onClick={handleManualSave}
            className="px-3.5 py-1.5 text-[11px] font-extrabold rounded-xl bg-amber-400 text-[#090A0D] hover:bg-amber-300 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_14px_rgba(251,191,36,0.25)]"
          >
            {saveNotice ? 'Guardado' : 'Guardar'}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 min-h-0 p-2.5 overflow-hidden relative">
        {activeView === 'escenario' && activeSong && (
          <StageView
            songs={bundle.songs}
            activeSong={activeSong}
            buses={mixerBuses}
            snapshot={snapshot}
            engineConfig={bundle.engineConfig}
            padState={padState}
            customPeaks={customPeaks}
            isImportingFolder={isImportingFolder}
            appMode={stageMode}
            mdActive={mdActive}
            vampMode={vampMode}
            shieldLocked={shieldLocked}
            activeBandProfile={activeBandProfile}
            guidePopover={
              showGuideAnalyzer && stageMode === 'ensayo' ? (
                <GuideAnalyzerPopover
                  song={activeSong}
                  selectedStemId={guideStemId}
                  sensitivity={guideSensitivity}
                  barOffset={guideBarOffset}
                  meterLabel={`${activeSong.timeSignatureNumerator}/${activeSong.timeSignatureDenominator}`}
                  lastVoiceCues={lastVoiceCues}
                  lastSummary={lastGuideSummary}
                  isAnalyzing={isAnalyzingGuide}
                  onSelectStemId={setGuideStemId}
                  onChangeSensitivity={setGuideSensitivity}
                  onChangeBarOffset={handleChangeGuideBarOffset}
                  onChangeMeter={(num, den) =>
                    handleUpdateSong({
                      ...activeSong,
                      timeSignatureNumerator: num,
                      timeSignatureDenominator: den,
                    })
                  }
                  onDetectSections={() => handleRunGuideAnalysis('sections')}
                  onDetectBpm={() => handleRunGuideAnalysis('bpm')}
                  onReanalyzeAll={() => handleRunGuideAnalysis('all')}
                  onUploadGuideFile={(file) => void handleUploadGuideFile(file)}
                  onParseTranscript={handleParseGuideTranscript}
                  onClose={() => setShowGuideAnalyzer(false)}
                />
              ) : undefined
            }
            onSelectSong={(id) => handleSelectSong(id, false)}
            onAddSong={handleAddSong}
            onDeleteSong={handleDeleteSong}
            onAddClickOnlySong={handleAddClickOnlySong}
            onAddSection={handleAddSection}
            onImportFolder={handleImportFolder}
            onToggleMd={() => void handleToggleMd()}
            onToggleVamp={() => setVampMode((v) => !v)}
            onToggleShield={() => setShieldLocked((v) => !v)}
            onToggleAutoPan={handleToggleAutoPan}
            onSelectBandProfile={handleSelectBandProfile}
            onOpenCustomCues={() => setShowCustomCuesModal(true)}
            onOpenSectionColors={() => setShowSectionColorsModal(true)}
            onOpenBusGroups={() => setShowBusGroupsModal(true)}
            sectionColorRules={bundle.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES}
            onFireMasterCue={handleFireMasterCueForSection}
            onOpenEq={(target) => {
              setEqInitialTarget(target);
              setActiveView('eq');
            }}
            onOpenPlaybackSync={() => setActiveView('sync')}
            onOpenArchitecture={() => setActiveView('arquitectura')}
            onOpenPadSculpt={() => setShowPadsPanel((v) => !v)}
            onChangePad={(patch) => setPadState((prev) => ({ ...prev, ...patch }))}
            onSelectInterface={handleSelectInterface}
            onUpdateBus={handleUpdateBus}
            onUpdateSong={handleUpdateSong}
            onUpdateStem={handleUpdateStem}
            onUpdateConfig={handleUpdateConfig}
            onPlayPause={handlePlayPause}
            onStop={handleStop}
            onFadeOut={handleFadeOut}
            onPrevSong={handlePrevSong}
            onNextSong={() => handleNextSong(false)}
            onTapTempo={handleTapTempo}
            onSeekBar={(bar) => {
              if (nativeAudioBridge.isTauriNative() && activeSong) {
                const beats =
                  activeSong.timeSignatureDenominator === 8 &&
                  (activeSong.timeSignatureNumerator === 6 ||
                    activeSong.timeSignatureNumerator === 9 ||
                    activeSong.timeSignatureNumerator === 12)
                    ? activeSong.timeSignatureNumerator / 3
                    : activeSong.timeSignatureNumerator * (4 / (activeSong.timeSignatureDenominator || 4));
                const secPerBar = (60 / Math.max(30, activeSong.bpm)) * Math.max(1, beats);
                void nativeAudioBridge.seekSeconds(Math.max(0, (bar - 1) * secPerBar));
              } else {
                audioEngine.seekToBar(bar);
              }
              evaluateAndSendQlcAtBar(activeSong, bar);
            }}
            onJumpSection={(secId) => {
              audioEngine.requestSectionJump(secId);
              const sec = activeSong?.sections.find((s) => s.id === secId);
              if (sec) evaluateAndSendQlcAtBar(activeSong, sec.startBar, sec.label);
            }}
            onCycleLoopSection={handleCycleLoopSection}
            onReorderSections={handleReorderSections}
            onResizeSectionBoundary={handleResizeSectionBoundary}
            onRenameSection={handleRenameSection}
            onChangeTrim={handleChangeTrim}
            onResetClips={handleResetClips}
            onAddStemChannel={(file) => void handleAddStemChannel(file)}
            onRemoveStemChannel={handleRemoveStemChannel}
            missingStemIds={missingStemIds}
            onRelocateStem={(stemId) => void handleRelocateStem(stemId)}
            midiLearnMode={midiLearnMode}
            learningAction={learningAction}
            midiMappings={bundle.midiMappings}
            onSelectMidiLearnAction={(action) => {
              setLearningAction((prev) => (prev === action ? null : action));
              appendMidiLog(`MIDI Learn: presiona un pedal/pad para asignar "${action}"`);
            }}
            clickGuideMuted={clickGuideMuted}
            onToggleClickGuideMute={handleToggleClickGuideMute}
            padFadeActive={padFadeActive}
            padFadeFactor={padFadeFactor}
            onFadeToAmbientPad={handleFadeToAmbientPad}
          />
        )}

        {activeView === 'libreria' && (
          <LibraryView
            library={bundle.library ?? []}
            setlistIds={new Set(bundle.songs.map((s) => s.id.split('-set-')[0]))}
            isImportingFolder={isImportingFolder}
            onAddToSetlist={handleAddLibraryToSetlist}
            onCreateSongInLibrary={handleCreateSongInLibrary}
            onDeleteFromLibrary={handleDeleteFromLibrary}
            onImportFolderToLibrary={(files) => {
              void handleImportFolder(files);
            }}
            onEditSong={(s) => setEditingLibrarySong(s)}
            onDownloadSongJson={handleDownloadSongJson}
            onLoadDemoProject={handleLoadDemoSongs}
            onToggleSongAutoGain={(songId) => {
              setBundle((prev) => ({
                ...prev,
                library: (prev.library ?? []).map((s) =>
                  s.id === songId
                    ? { ...s, autoGainEnabled: s.autoGainEnabled === false }
                    : s
                ),
                songs: prev.songs.map((s) =>
                  s.id === songId || s.id.startsWith(`${songId}-set-`)
                    ? { ...s, autoGainEnabled: s.autoGainEnabled === false }
                    : s
                ),
              }));
            }}
            onRecalculateAutoGain={(songId) => {
              const target = (bundle.library ?? []).find((s) => s.id === songId);
              if (!target) return;
              const musicalStemIds = target.stems
                .filter((st) => st.role !== 'click' && st.role !== 'guide')
                .map((st) => st.id);
              const bufs = audioEngine.getCustomBuffersForStems(musicalStemIds);
              if (bufs.length === 0) {
                appendMidiLog(`Carga "${target.title}" en el setlist para recalcular Auto-Gain.`);
                return;
              }
              const ag = computeSongAutoGain(bufs);
              setBundle((prev) => ({
                ...prev,
                library: (prev.library ?? []).map((s) =>
                  s.id === songId
                    ? { ...s, trimGain: ag.trimGain, integratedRmsDb: ag.integratedRmsDb, peakDb: ag.peakDb, autoGainEnabled: true }
                    : s
                ),
                songs: prev.songs.map((s) =>
                  s.id === songId || s.id.startsWith(`${songId}-set-`)
                    ? { ...s, trimGain: ag.trimGain, integratedRmsDb: ag.integratedRmsDb, peakDb: ag.peakDb, autoGainEnabled: true }
                    : s
                ),
              }));
              appendMidiLog(`Auto-Gain actualizado para "${target.title}": RMS ${ag.integratedRmsDb} dBFS · Trim ${ag.trimGain}x`);
            }}
          />
        )}

        {activeView === 'medleys' && (
          <MedleyBuilderView
            songs={Array.from(
              new Map(
                [...(bundle.library ?? []), ...bundle.songs].map((s) => [s.id, s])
              ).values()
            )}
            onCommitMedley={handleCommitMedley}
          />
        )}

        {activeView === 'mezclador' && activeSong && (
          <MixerView
            song={activeSong}
            buses={mixerBuses}
            snapshot={snapshot}
            engineConfig={bundle.engineConfig}
            loadingStemId={loadingStemId}
            uploadError={uploadError}
            onUpdateBus={handleUpdateBus}
            onUpdateStem={handleUpdateStem}
            onUpdateConfig={handleUpdateConfig}
            onSmartRouting={handleSmartRouting}
            onToggleAutoPan={handleToggleAutoPan}
            onLoadStemFile={handleLoadStemFile}
            onAddStemChannel={(file) => void handleAddStemChannel(file)}
            onRemoveStemChannel={handleRemoveStemChannel}
            onResetClips={handleResetClips}
            onClearAllSoloMute={handleClearAllSoloMute}
            onOpenBusGroups={() => setShowBusGroupsModal(true)}
            onOpenEq={(target) => {
              setEqInitialTarget(target);
              setActiveView('eq');
            }}
            missingStemIds={missingStemIds}
            onRelocateStem={(stemId) => void handleRelocateStem(stemId)}
          />
        )}

        {activeView === 'mezclador' && !activeSong && (
          <div className="h-full flex flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-8 text-center">
            <h2 className="text-base font-bold text-white">Mezclador listo</h2>
            <p className="text-xs text-[#8B93A4] max-w-md">
              Aún no hay una canción en el Setlist. Puedes configurar tus Agrupaciones o ecualizar Master/Pad desde la pestaña EQ.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowBusGroupsModal(true)}
                className="px-4 py-2 rounded-xl bg-amber-400 text-[#090A0D] text-xs font-bold cursor-pointer"
              >
                Configurar Agrupaciones
              </button>
              <button
                type="button"
                onClick={() => {
                  setEqInitialTarget('master');
                  setActiveView('eq');
                }}
                className="px-4 py-2 rounded-xl bg-white/[0.08] text-white text-xs font-semibold cursor-pointer"
              >
                Abrir EQ 6 Bandas
              </button>
            </div>
          </div>
        )}

        {activeView === 'eq' && (
          <ParametricEqView
            song={activeSong ?? null}
            masterEq={bundle.masterEq ?? createDefaultEq()}
            masterVolume={bundle.engineConfig.masterVolume}
            padState={padState}
            snapshot={snapshot}
            initialTarget={eqInitialTarget}
            onUpdateMasterEq={handleUpdateMasterEq}
            onUpdateMasterVolume={(v) => handleUpdateConfig({ masterVolume: v })}
            onUpdatePad={(patch) => setPadState((prev) => ({ ...prev, ...patch }))}
            onUpdateStem={handleUpdateStem}
            onResetClips={handleResetClips}
          />
        )}

        {activeView === 'sync' && (
          <SyncHubView
            bundle={bundle}
            activeSong={activeSong}
            activeBandProfile={activeBandProfile}
            backupActive={backupSynced}
            stageServerStatus={stageServerStatus}
            lanSyncStatus={nativeLanStatus}
            onStartStageLan={(port) => void handleStartStageLan(port)}
            onUpdateConfig={handleUpdateConfig}
            onSelectBandProfile={handleSelectBandProfile}
            onOpenTeleprompter={() => setAppMode('teleprompter')}
          />
        )}

        {activeView === 'escenario' && !activeSong && (
          <div className="h-full flex flex-col items-center justify-center gap-4 rounded-2xl bg-[#12161F] border border-white/[0.06] p-8 text-center">
            <input
              ref={emptySetlistFolderRef}
              type="file"
              multiple
              webkitdirectory=""
              accept=".alac,.flac,.aiff,.aif,.wav,.mp3,.aac,.m4a,.ogg,.oga,.wma,audio/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void handleImportFolder(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <h2 className="text-xl font-bold text-white">Tu Setlist está vacío</h2>
            <p className="text-xs text-[#8B93A4] max-w-md leading-relaxed">
              Pulso inicia 100% limpio sin canciones precargadas ni cues inventados. Sube una carpeta
              de multitracks reales o carga un demo opcional para probar todo el flujo.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => emptySetlistFolderRef.current?.click()}
                disabled={isImportingFolder}
                className="px-4 py-2.5 rounded-xl bg-amber-400 text-[#090A0D] text-xs font-bold hover:bg-amber-300 cursor-pointer disabled:opacity-60"
              >
                {isImportingFolder ? 'Analizando multitrack…' : 'Cargar Carpeta Multitrack'}
              </button>
              <button
                type="button"
                onClick={() => setActiveView('libreria')}
                className="px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-white hover:bg-white/[0.12] cursor-pointer"
              >
                Abrir Mi Librería
              </button>
            </div>
          </div>
        )}

        {activeView === 'midi' && (
          <MidiDmxView
            song={safeActiveSong}
            songs={bundle.songs}
            mappings={bundle.midiMappings}
            engineConfig={bundle.engineConfig}
            elapsedSeconds={snapshot.elapsedSeconds}
            midiInputs={midiInputs}
            midiOutputs={midiOutputs}
            selectedOutputId={selectedOutputId}
            midiError={midiError}
            learningAction={learningAction}
            midiLearnMode={midiLearnMode}
            onToggleMidiLearnMode={() => {
              setMidiLearnMode((v) => {
                const next = !v;
                if (!next) setLearningAction(null);
                return next;
              });
            }}
            ecoAudioMode={Boolean(bundle.engineConfig.ecoAudioMode)}
            onToggleEcoAudioMode={() =>
              handleUpdateConfig({ ecoAudioMode: !bundle.engineConfig.ecoAudioMode })
            }
            recentMidiEvents={recentMidiEvents}
            lastIncoming={lastIncoming}
            proPresenterConnected={proPresenterConnected}
            onProPresenterStatusChange={setProPresenterConnected}
            onConnectMidi={handleConnectMidi}
            onLoadLooptimusPreset={handleLoadLooptimusPreset}
            onUpdateSmpte={handleUpdateSmpte}
            onUpdateFreeStyler={handleUpdateFreeStyler}
            onUpdateProPresenter={handleUpdateProPresenter}
            onUpdateObs={handleUpdateObs}
            onUpdateQlc={handleUpdateQlc}
            qlcStatus={qlcStatus}
            qlcBusy={qlcBusy}
            onQlcConnect={handleQlcConnect}
            onQlcDisconnect={handleQlcDisconnect}
            onQlcToggleAutoConnect={handleQlcToggleAutoConnect}
            fsAppStatus={fsAppStatus}
            onFsConnect={() => handleFsConnect(false)}
            onFsDisconnect={handleFsDisconnect}
            onFsToggleAutoConnect={handleFsToggleAutoConnect}
            ppAppStatus={ppAppStatus}
            onPpConnect={() => handlePpConnect(false)}
            onPpDisconnect={handlePpDisconnect}
            onPpToggleAutoConnect={handlePpToggleAutoConnect}
            obsAppStatus={obsAppStatus}
            onObsConnect={() => handleObsConnect(false)}
            onObsDisconnect={handleObsDisconnect}
            onObsToggleAutoConnect={handleObsToggleAutoConnect}
            onConnectAllApps={handleConnectAllApps}
            onDisconnectAllApps={handleDisconnectAllApps}
            dmxPatch={bundle.dmxPatch ?? []}
            onUpdateDmxPatch={handleUpdateDmxPatch}
            onUpdateSong={handleUpdateSong}
            onUpdateAllSongs={handleUpdateAllSongs}
            onLogEvent={appendMidiLog}
            onSelectOutput={(id) => setSelectedOutputId(id)}
            onStartLearn={(action) => setLearningAction(action)}
            onSimulateAction={executeMidiAction}
            onClearMapping={handleClearMidiMapping}
            onAddCue={handleAddCue}
            onDeleteCue={handleDeleteCue}
            onFireCue={handleFireCue}
            onAutoGenerateDmx={handleAutoGenerateDmx}
          />
        )}

        {activeView === 'arquitectura' && (
          <ArchitectureView
            song={safeActiveSong}
            engineConfig={bundle.engineConfig}
            totalSongs={bundle.songs.length}
            onSelectInterface={handleSelectInterface}
            onUpdateConfig={handleUpdateConfig}
            onUpdateSong={handleUpdateSong}
            onUpdateStem={handleUpdateStem}
            onExportJson={() => exportBundleAsJson(bundle)}
            onImportJson={handleImportJson}
            onResetAll={handleResetAll}
          />
        )}
      </main>

      {/* Independent Ambient Pads Popover */}
      {showPadsPanel && activeSong && (
        <AmbientPadsPopover
          state={padState}
          songKey={activeSong.originalKey}
          onChange={(patch) => setPadState((prev) => ({ ...prev, ...patch }))}
          onOpenPadEq={() => {
            setShowPadsPanel(false);
            setEqInitialTarget('pad');
            setActiveView('eq');
          }}
          onClose={() => setShowPadsPanel(false)}
        />
      )}

      {/* Custom Band Cues Modal (Smart Cue Generator TTS) */}
      {showCustomCuesModal && activeSong && (
        <CustomBandCuesModal
          song={activeSong}
          currentBar={Math.max(1, Math.floor(snapshot.currentBar))}
          defaultLanguage={bundle.engineConfig.guideLanguage}
          onAddCue={handleAddCustomCue}
          onDeleteCue={handleDeleteCustomCue}
          onClose={() => setShowCustomCuesModal(false)}
        />
      )}

      {/* Deterministic Section Colors Modal */}
      {showSectionColorsModal && (
        <SectionColorsModal
          rules={bundle.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES}
          onChangeRules={handleChangeSectionColorRules}
          onClose={() => setShowSectionColorsModal(false)}
        />
      )}

      {/* Playback Sync, In-Ear Monitor, Band Profiles & AI Stem Import */}
      {showPlaybackSyncModal && (
        <PlaybackSyncModal
          bundle={bundle}
          activeBandProfile={activeBandProfile}
          backupActive={backupSynced}
          onUpdateConfig={handleUpdateConfig}
          onSelectBandProfile={handleSelectBandProfile}
          onOpenTeleprompter={() => {
            setShowPlaybackSyncModal(false);
            setAppMode('teleprompter');
          }}
          onOpenPersonalMonitor={() => {
            setShowPlaybackSyncModal(false);
            setAppMode('monitor');
          }}
          onImportAiAudioFile={(file) => void handleImportAiAudioFile(file)}
          onClose={() => setShowPlaybackSyncModal(false)}
        />
      )}

      {/* Shared Rehearsals by Session Code */}
      {showShareModal && (
        <ShareRehearsalModal
          bundle={bundle}
          onRegenerateCode={handleRegenerateShareCode}
          onExportJson={() => exportBundleAsJson(bundle)}
          onImportJson={handleImportJson}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* Versatile Settings Modal (Screenshot-inspired + AUX + Master/Receptora) */}
      {showSettingsModal && (
        <SettingsModal
          config={bundle.engineConfig}
          customAuxLabels={bundle.customAuxLabels ?? {}}
          shareCode={bundle.shareCode ?? 'PULSO'}
          onUpdateConfig={handleUpdateConfig}
          onSelectInterface={handleSelectInterface}
          onUpdateAuxLabel={handleUpdateAuxLabel}
          onResetAuxLabels={handleResetAuxLabels}
          onPreviewClick={(style) => audioEngine.previewClickSound(style)}
          onLoadDemoProject={handleLoadDemoSongs}
          midiLearnMode={midiLearnMode}
          onToggleMidiLearnMode={() => {
            setMidiLearnMode((v) => {
              const next = !v;
              if (!next) setLearningAction(null);
              return next;
            });
          }}
          onExportPortableShow={() => void handleExportPortableShow()}
          onImportPortableShow={() => void handleImportPortableShow()}
          portableShowStatus={portableShowStatus}
          qlcStatus={qlcStatus}
          qlcBusy={qlcBusy}
          onQlcConnect={handleQlcConnect}
          onQlcDisconnect={handleQlcDisconnect}
          onQlcToggleAutoConnect={handleQlcToggleAutoConnect}
          onOpenOnboardingWizard={() => setShowOnboardingModal(true)}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {/* First-Launch Audio Onboarding Wizard */}
      {showOnboardingModal && (
        <OnboardingWizardModal
          config={bundle.engineConfig}
          canDismiss={Boolean(
            bundle.onboarding_completed ?? bundle.engineConfig.onboardingCompleted
          )}
          onComplete={handleCompleteOnboarding}
          onClose={() => setShowOnboardingModal(false)}
        />
      )}

      {/* Custom Track Groupings / Bus Colors & OUT Routing */}
      {showBusGroupsModal && (
        <BusGroupsModal
          groups={resolvedBusGroups}
          outputChannelCount={bundle.engineConfig.outputChannelCount}
          customAuxLabels={bundle.customAuxLabels}
          activeSong={activeSong ?? null}
          onUpdateGroups={handleUpdateBusGroups}
          onUpdateStem={handleUpdateStem}
          onClose={() => setShowBusGroupsModal(false)}
        />
      )}

      {/* Library Song Full Metadata Editor */}
      {editingLibrarySong && (
        <SongMetadataModal
          song={editingLibrarySong}
          qlcConfig={bundle.engineConfig.qlcOsc}
          onSave={handleSaveLibrarySongMetadata}
          onClose={() => setEditingLibrarySong(null)}
        />
      )}

      {/* Strict Import Validator (Click / Guide required) */}
      {pendingImport && (
        <ImportValidationModal
          pending={pendingImport}
          onConfirm={(clkName, guiName) => {
            const p = pendingImport;
            setPendingImport(null);
            void executeFolderImport(p.folderName, p.files, clkName, guiName);
          }}
          onReject={() => {
            setPendingImport(null);
            setUploadError('Subida rechazada: se requiere especificar Click/Tempo y Guía/Cues.');
          }}
        />
      )}
      {/* Stage View (Red Local) QR & Control Modal */}
      {showStageLanModal && (
        <StageViewLanModal
          status={stageServerStatus}
          snapshot={stageLanSnapshot}
          configuredPort={bundle.engineConfig.stageViewPort ?? 8080}
          isNative={nativeAudioBridge.isTauriNative()}
          onStartServer={(port) => void handleStartStageLan(port)}
          onStopServer={() => void handleStopStageLan()}
          onChangePort={(port) => handleUpdateConfig({ stageViewPort: port })}
          onClose={() => setShowStageLanModal(false)}
        />
      )}

      {/* Crash & Power-Loss Session Recovery Modal */}
      {pendingRecovery && (
        <SessionRecoveryModal
          recovery={pendingRecovery}
          onRestore={handleRestoreSession}
          onDiscard={handleDiscardRecovery}
        />
      )}

      {/* Hidden fallback file picker for relocating missing stems in browser mode */}
      <input
        ref={relocateFileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.flac,.aiff,.aif,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const stemId = relocateTargetStemIdRef.current;
          e.target.value = '';
          relocateTargetStemIdRef.current = null;
          if (file && stemId) {
            void handleLoadStemFile(stemId, file);
          }
        }}
      />
      <OfflineIndicator />
    </div>
  );
}
