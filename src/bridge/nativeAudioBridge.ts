import { AUDIO_INTERFACES } from '../data/defaultSetlist';
import {
  AudioInterfaceProfile,
  MasterCue,
  MeterReading,
  OutputBusId,
  TempoMapPoint,
} from '../types/audio';

export type NativeRuntimeHost = 'tauri' | 'electron' | 'web-preview';

export interface DiscoveredNativeStem {
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  extension: string;
}

export interface NativeEngineTelemetry {
  isPlaying: boolean;
  positionFrames: number;
  elapsedSeconds: number;
  sampleRate: number;
  activeChannels: number;
  backendDriver: string;
  bpm: number;
  meterNumerator: number;
  meterDenominator: number;
  currentBar: number;
  displayBar: number;
  displayBeat: number;
  beatProgress: number;
  loopEnabled: boolean;
  loopStartFrame: number;
  loopEndFrame: number;
  masterMeter: MeterReading;
  masterPeakL?: number;
  masterPeakR?: number;
  activeDeckSongId?: string | null;
  nextDeckSongId?: string | null;
  nextDeckLoading?: boolean;
  nextDeckReady?: boolean;
  stemMeters: Record<string, MeterReading>;
}

export interface AudioPathStatus {
  path: string;
  exists: boolean;
  sizeBytes: number;
}

export interface NativeLanSyncPeer {
  id: string;
  name: string;
  ip: string;
  role: 'master' | 'slave';
  connectedAtMs: number;
  lastSeenMs: number;
  latencyMs: number;
}

export interface NativeLanSyncStatus {
  role: 'off' | 'master' | 'slave';
  roomCode: string;
  localIp?: string;
  wsPort?: number;
  tcpPort: number;
  wsUrl?: string;
  connected?: boolean;
  connectedPeers: number;
  peers?: NativeLanSyncPeer[];
  masterAddr?: string | null;
  lastError?: string | null;
}

export interface NativeLanSyncMessage {
  kind:
    | 'heartbeat'
    | 'hello'
    | 'pong'
    | 'play'
    | 'pause'
    | 'stop'
    | 'seek'
    | 'load_song'
    | 'song_change'
    | 'trigger_section'
    | 'section_jump'
    | 'loop_vamp'
    | 'master_cue'
    | 'md_command';
  roomCode: string;
  senderName: string;
  timestampMs: number;
  positionSec?: number;
  bar?: number;
  bpm?: number;
  songId?: string;
  sectionId?: string;
  payloadJson?: string;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  __TAURI__?: {
    event?: {
      listen: <T>(
        event: string,
        handler: (ev: { payload: T }) => void
      ) => Promise<() => void>;
    };
  };
  electronAudioAPI?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

export interface BridgeCommandLog {
  id: string;
  command: string;
  payloadSummary: string;
  host: NativeRuntimeHost;
  timestamp: string;
}

/**
 * Bridge connecting the React/TypeScript UI directly to the native
 * Tauri v2 + Rust multitrack engine (`cpal` + `symphonia` + `rusqlite` + `midir`):
 * - Windows: ASIO / WASAPI Exclusive
 * - macOS Universal: CoreAudio
 * - Ubuntu / ChromeOS (Crostini): ALSA / JACK
 * - Huawei MatePad / HarmonyOS / Android: Oboe (AAudio / OpenSL ES over USB-C)
 */
class NativeAudioBridge {
  public logs: BridgeCommandLog[] = [];

  public getRuntimeHost(): NativeRuntimeHost {
    if (typeof window === 'undefined') return 'web-preview';
    const w = window as TauriWindow;
    if (w.__TAURI_INTERNALS__?.invoke) return 'tauri';
    if (w.electronAudioAPI?.invoke) return 'electron';
    return 'web-preview';
  }

  public isTauriNative(): boolean {
    return this.getRuntimeHost() === 'tauri';
  }

  private record(command: string, payload: Record<string, unknown>) {
    const entry: BridgeCommandLog = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      command,
      payloadSummary: JSON.stringify(payload).slice(0, 120),
      host: this.getRuntimeHost(),
      timestamp: new Date().toLocaleTimeString('es-ES', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    };
    this.logs = [entry, ...this.logs].slice(0, 16);
  }

  private async invoke<T>(
    command: string,
    payload: Record<string, unknown>,
    webFallback: () => T | Promise<T>
  ): Promise<T> {
    this.record(command, payload);
    const w = typeof window !== 'undefined' ? (window as TauriWindow) : null;
    if (w?.__TAURI_INTERNALS__?.invoke) {
      return w.__TAURI_INTERNALS__.invoke<T>(command, payload);
    }
    if (w?.electronAudioAPI?.invoke) {
      return w.electronAudioAPI.invoke<T>(command, payload);
    }
    return webFallback();
  }

  /** Rust `cpal`: Enumerate ASIO, WASAPI, CoreAudio, ALSA/JACK, or Oboe USB-C devices */
  public detectAudioInterfaces(): Promise<AudioInterfaceProfile[]> {
    return this.invoke('audio_detect_interfaces', {}, () => AUDIO_INTERFACES);
  }

  /** Rust `cpal`: Configure interface, sample rate & low-latency buffer size */
  public configureDevice(interfaceId: string, sampleRate: number, bufferSize: number) {
    return this.invoke(
      'audio_configure_device',
      { interfaceId, sampleRate, bufferSize },
      () => ({ ok: true })
    );
  }

  /** Rust `symphonia`: Decode WAV/AIFF/FLAC/MP3/M4A stem natively from real OS path */
  public loadStemFile(stemId: string, filePath: string, channelIndices: number[]) {
    return this.invoke(
      'audio_load_stem',
      { stemId, filePath, channelIndices },
      () => ({ sampleRate: 48000, channels: 2, durationSec: 0 })
    );
  }

  /** Rust: Route an individual stem to a discrete physical output or stereo pair */
  public setStemOutputRouting(stemId: string, busId: OutputBusId, channelIndices: number[]) {
    return this.invoke(
      'audio_set_stem_routing',
      { stemId, busId, channelIndices },
      () => ({ ok: true })
    );
  }

  /** Rust: Update real-time volume, pan, mute, and solo for one stem */
  public setStemMix(stemId: string, volume: number, pan: number, muted: boolean, solo: boolean) {
    return this.invoke(
      'audio_set_stem_mix',
      { stemId, volume, pan, muted, solo },
      () => ({ ok: true })
    );
  }

  /** Rust: Update linear Master gain hot (0.0 to 2.0) without affecting stem mutes or playback */
  public setMasterVolume(volume: number) {
    const numeric = Number(volume);
    if (!Number.isFinite(numeric)) {
      return Promise.resolve({ ok: false });
    }
    const safeGain = Math.max(0, Math.min(2, numeric));
    return this.invoke(
      'audio_set_master_volume',
      { volume: safeGain },
      () => ({ ok: true })
    );
  }

  /** Rust: Background RAM preloading of the next song in setlist (0ms switch) */
  public preloadNextSong(songId: string, stems: Array<[string, string, number[]]>) {
    return this.invoke(
      'audio_preload_next_song',
      { songId, stems },
      () => 0
    );
  }

  /** Rust: Instant 0ms swap to a preloaded song in RAM */
  public swapToPreloadedSong(songId: string): Promise<boolean> {
    return this.invoke(
      'audio_swap_to_preloaded',
      { songId },
      () => false
    );
  }

  /** Rust: Instant 0ms pointer swap from `next_deck` → `active_deck` preserving Ambient Pads */
  public swapToNextDeck(): Promise<string | null> {
    return this.invoke('audio_swap_to_next_deck', {}, () => null);
  }

  /** Rust: Smooth MD Talkback Auto-Ducking (-8 dB default) */
  public setTalkbackDuck(active: boolean, duckDb = -8) {
    return this.invoke(
      'audio_set_talkback_duck',
      { active, duckDb },
      () => ({ ok: true })
    );
  }

  /** Rust: Smooth 2.5s Vamp / Spontaneous fade keeping Click + Pad active */
  public setVampMode(enabled: boolean) {
    return this.invoke(
      'audio_set_vamp_mode',
      { enabled },
      () => ({ ok: true })
    );
  }

  /** Rust: Native OS Wake-Lock (prevents sleep/screen-off during live service) */
  public setWakeLock(enabled: boolean) {
    return this.invoke(
      'system_set_wake_lock',
      { enabled },
      () => ({ ok: true })
    );
  }

  /** Rust: Sample-accurate master transport controls */
  public play() {
    return this.invoke('audio_play', {}, () => ({ ok: true }));
  }

  public pause() {
    return this.invoke('audio_pause', {}, () => ({ ok: true }));
  }

  public stop() {
    return this.invoke('audio_stop', {}, () => ({ ok: true }));
  }

  /** Rust: Sample-accurate seek directly to seconds from 0.000s (bar-grid aligned) */
  public seekSeconds(targetSec: number) {
    return this.invoke('audio_seek_seconds', { targetSec }, () => ({ ok: true }));
  }

  /** Rust: Program atomic sample-accurate section loop in hardware audio callback */
  public setSectionLoop(enabled: boolean, startSec: number, endSec: number) {
    return this.invoke(
      'audio_set_section_loop',
      { enabled, startSec, endSec },
      () => ({ ok: true })
    );
  }

  /** Rust: Pull native engine telemetry */
  public getTelemetry(): Promise<NativeEngineTelemetry | null> {
    return this.invoke('audio_get_telemetry', {}, () => null);
  }

  /** Rust/C++: Push variable BPM tempo map for time-stretching */
  public setTempoMap(songId: string, tempoMap: TempoMapPoint[]) {
    return this.invoke('audio_set_tempo_map', { songId, tempoMap }, () => ({ ok: true }));
  }

  /** Rust/C++: Real-time pitch shift without altering playback speed */
  public setPitchSemitones(songId: string, semitones: number) {
    return this.invoke('audio_set_pitch_shift', { songId, semitones }, () => ({ ok: true }));
  }

  /** Rust/C++: Smooth master fade out over durationSec */
  public triggerFadeOut(durationSec: number) {
    return this.invoke('audio_trigger_fade_out', { durationSec }, () => ({ ok: true }));
  }

  /** Tauri FS: Scan real OS folder path and bookmark it inside SQLite offline DB */
  public loadMultitrackFolder(
    folderPath: string,
    songId?: string
  ): Promise<DiscoveredNativeStem[] | { ok: true }> {
    return this.invoke('library_load_folder', { folderPath, songId }, () => ({ ok: true }));
  }

  /** Tauri SQLite: Persist entire setlist offline */
  public saveSetlistOffline(id: string, jsonPayload: string, updatedAt: string) {
    return this.invoke(
      'storage_save_setlist',
      { id, jsonPayload, updatedAt },
      () => ({ ok: true })
    );
  }

  /** Tauri SQLite: Load persisted offline setlist */
  public loadSetlistOffline(id: string): Promise<string | null> {
    return this.invoke('storage_load_setlist', { id }, () => null);
  }

  /** Tauri FS: Atomically persist library JSON into `appDataDir/pulso_library.json` + `.bak.json` backup */
  public saveLibraryJson(jsonPayload: string): Promise<string | null> {
    return this.invoke(
      'storage_save_library_json',
      { jsonPayload },
      () => null
    );
  }

  /** Tauri FS: Load `pulso_library.json` with automatic fallback to `pulso_library.bak.json` */
  public loadLibraryJson(): Promise<string | null> {
    return this.invoke('storage_load_library_json', {}, () => null);
  }

  /** Tauri FS: Verify absolute audio stem file paths exist on disk */
  public verifyAudioPaths(paths: string[]): Promise<AudioPathStatus[]> {
    return this.invoke(
      'storage_verify_audio_paths',
      { paths },
      () => paths.map((path) => ({ path, exists: true, sizeBytes: 0 }))
    );
  }

  /** Tauri FS: Export self-contained portable show folder with copied audio stems and `show_manifest.json` */
  public exportPortableShow(
    destDir: string,
    manifestJson: string,
    stems: Array<{
      songId: string;
      stemId: string;
      sourcePath: string;
      relativePath: string;
    }>
  ): Promise<{
    exportedDir: string;
    manifestPath: string;
    copiedFiles: number;
    missingFiles: string[];
    totalBytes: number;
  } | null> {
    return this.invoke(
      'storage_export_portable_show',
      { destDir, manifestJson, stems },
      () => null
    );
  }

  /** Tauri FS: Import a portable show folder resolving relative paths to the local OS directory */
  public importPortableShow(sourceDir: string): Promise<{
    sourceDir: string;
    manifestJson: string;
    resolvedFiles: number;
    missingFiles: string[];
  } | null> {
    return this.invoke(
      'storage_import_portable_show',
      { sourceDir },
      () => null
    );
  }

  /** Rust (`midir`): List currently connected native USB MIDI input ports */
  public listMidiPorts(): Promise<Array<{ id: string; name: string }>> {
    return this.invoke('midi_list_ports', {}, () => []);
  }

  /** Rust (`midir`): Force immediate scan and reconnect of USB MIDI controllers */
  public reconnectMidi() {
    return this.invoke('midi_reconnect', {}, () => ({ ok: true }));
  }

  /** Tauri Dialog: Open native OS audio file picker returning the absolute disk path */
  public async pickAudioFileNative(title = 'Seleccionar pista de audio'): Promise<string | null> {
    const w = typeof window !== 'undefined' ? (window as TauriWindow) : null;
    if (!w?.__TAURI_INTERNALS__?.invoke) return null;
    try {
      const selected = await w.__TAURI_INTERNALS__.invoke<string | string[] | null>(
        'plugin:dialog|open',
        {
          options: {
            title,
            multiple: false,
            directory: false,
            filters: [
              {
                name: 'Audio Multitrack',
                extensions: ['wav', 'mp3', 'flac', 'aiff', 'aif', 'm4a', 'ogg'],
              },
            ],
          },
        }
      );
      if (typeof selected === 'string') return selected;
      if (Array.isArray(selected) && typeof selected[0] === 'string') return selected[0];
      return null;
    } catch {
      return null;
    }
  }

  /** Tauri Dialog: Open native OS folder picker returning the absolute directory path */
  public async pickAudioFolderNative(title = 'Seleccionar carpeta de multitrack'): Promise<string | null> {
    const w = typeof window !== 'undefined' ? (window as TauriWindow) : null;
    if (!w?.__TAURI_INTERNALS__?.invoke) return null;
    try {
      const selected = await w.__TAURI_INTERNALS__.invoke<string | string[] | null>(
        'plugin:dialog|open',
        {
          options: {
            title,
            multiple: false,
            directory: true,
          },
        }
      );
      if (typeof selected === 'string') return selected;
      if (Array.isArray(selected) && typeof selected[0] === 'string') return selected[0];
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Native Google Drive OAuth 2.0 PKCE Loopback (zero Google Play Services).
   * Opens the system browser via `tauri-plugin-opener` on Windows, Mac, Linux,
   * ChromeOS, and Huawei MatePad / HarmonyOS.
   */
  public requestGoogleDriveSync(folderName: string, clientId?: string) {
    return this.invoke(
      'cloud_sync_google_drive',
      { folderName, clientId },
      () => ({
        connected: false,
        message:
          'Conector PKCE loopback listo para Tauri v2 (abre el navegador del sistema sin depender de Google Play Services).',
      })
    );
  }
  /** Tauri TCP/IP: Send exact 9-byte Big-Endian FreeStyler FSOC packet (non-blocking 250ms timeout) */
  public sendFreeStylerPacket(
    host: string,
    port: number,
    code: number,
    arg: number
  ): Promise<{ ok: boolean }> {
    return this.invoke(
      'send_freestyler_packet',
      { host, port, code, arg },
      () => ({ ok: true })
    );
  }

  /** Tauri TCP/IP: Probe FreeStyler FSOC server reachability (default 127.0.0.1:3332) */
  public testFreeStylerConnection(
    host: string,
    port: number
  ): Promise<{ connected: boolean; message?: string }> {
    return this.invoke(
      'test_freestyler_connection',
      { host, port },
      () => ({
        connected: false,
        message: `Vista web: paquete FSOC preparado para app nativa en ${host}:${port}`,
      })
    );
  }

  /** Rust: Configure authoritative musical clock & Peak-Hold duration */
  public setClockConfig(
    bpm: number,
    meterNumerator: number,
    meterDenominator: number,
    peakHoldMs?: number
  ) {
    return this.invoke(
      'audio_set_clock_config',
      { bpm, meterNumerator, meterDenominator, peakHoldMs },
      () => ({ ok: true })
    );
  }

  /** Rust: Load sample-accurate Medley / TempoMap BPM & meter changes */
  public setClockMap(
    entries: Array<{
      startSec: number;
      bpm: number;
      meterNumerator: number;
      meterDenominator: number;
    }>
  ) {
    return this.invoke('audio_set_clock_map', { entries }, () => ({ ok: true }));
  }

  /** Rust: Upload timeline MasterCues executed lock-free by audio callback supervisor */
  public setMasterCues(cues: MasterCue[]) {
    return this.invoke('audio_set_master_cues', { cues }, () => ({ ok: true }));
  }

  /** Rust: Fire a single MasterCue immediately across FreeStyler + ProPresenter + OBS + LAN */
  public fireMasterCueNow(cue: MasterCue) {
    return this.invoke('master_cue_fire_now', { cue }, () => ({ ok: true }));
  }

  /** Rust: Reset hardware/callback clip latches and peak-hold markers */
  public resetClips() {
    return this.invoke('audio_reset_clips', {}, () => ({ ok: true }));
  }

  /** Rust: Native ProPresenter 7 HTTP API test (zero CORS) */
  public testProPresenter(
    host: string,
    port: number
  ): Promise<{ ok: boolean; version?: string; message: string }> {
    return this.invoke(
      'propresenter_test',
      { host, port },
      () => ({ ok: false, message: 'web-fallback' })
    );
  }

  /** Rust: Native ProPresenter 7 HTTP / UDP OSC cue trigger (zero CORS) */
  public triggerProPresenterCue(cmd: {
    host: string;
    port: number;
    action: string;
    slideIndex: number;
    playlistIndex?: number;
    oscPort?: number;
    useOsc?: boolean;
  }): Promise<boolean> {
    return this.invoke('propresenter_trigger', { cmd }, () => false);
  }

  /** Tracks last sent QLC+ OSC address in web/fallback mode to mirror Rust deduplication */
  private lastQlcSceneSent: string | null = null;

  /** Rust: Send QLC+ OSC message over UDP outside the real-time audio thread */
  public async sendQlcOsc(
    host: string,
    port: number,
    address: string,
    value = 1.0
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const ok = await this.invoke<boolean>(
        'qlc_send_osc',
        { host, port, address, value },
        () => false
      );
      if (ok === false && !this.isTauriNative()) {
        return {
          ok: false,
          error: 'OSC UDP requiere la app nativa (Tauri).',
        };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }

  /** Cached QLC+ runtime state used for web preview fallback */
  private fallbackQlcStatus = {
    enabled: false,
    autoConnect: true,
    isConnected: false,
    host: '127.0.0.1',
    port: 7700,
    blackoutAddress: '/pulso/blackout',
    lastError: null as string | null,
    webApiReachable: false,
  };

  /** Rust: Sync runtime QLC+ OSC configuration (enabled, host, port, blackoutAddress, autoConnect) */
  public async updateQlcConfig(cfg: {
    enabled: boolean;
    host: string;
    port: number;
    blackoutAddress: string;
    autoConnect?: boolean;
  }): Promise<void> {
    this.fallbackQlcStatus = {
      ...this.fallbackQlcStatus,
      enabled: cfg.enabled,
      host: cfg.host || '127.0.0.1',
      port: cfg.port || 7700,
      blackoutAddress: cfg.blackoutAddress,
      autoConnect: cfg.autoConnect ?? this.fallbackQlcStatus.autoConnect,
    };
    await this.invoke(
      'qlc_update_config',
      {
        enabled: cfg.enabled,
        host: cfg.host,
        port: cfg.port,
        blackoutAddress: cfg.blackoutAddress,
        autoConnect: cfg.autoConnect ?? null,
      },
      () => undefined
    );
  }

  /** Rust: Manual QLC+ connect (validates UDP target, sends /pulso/ping, probes optional port 9999) */
  public async connectQlc(): Promise<{
    enabled: boolean;
    autoConnect: boolean;
    isConnected: boolean;
    host: string;
    port: number;
    blackoutAddress: string;
    lastError: string | null;
    webApiReachable: boolean;
  }> {
    return this.invoke('qlc_connect', {}, () => {
      const next = {
        ...this.fallbackQlcStatus,
        isConnected: false,
        lastError: 'Conexión OSC UDP nativa disponible en la app de escritorio (Tauri).',
      };
      this.fallbackQlcStatus = next;
      return next;
    });
  }

  /** Rust: Manual QLC+ disconnect (stops OSC dispatch & pauses auto-reconnect until re-enabled) */
  public async disconnectQlc(): Promise<{
    enabled: boolean;
    autoConnect: boolean;
    isConnected: boolean;
    host: string;
    port: number;
    blackoutAddress: string;
    lastError: string | null;
    webApiReachable: boolean;
  }> {
    this.lastQlcSceneSent = null;
    return this.invoke('qlc_disconnect', {}, () => {
      const next = {
        ...this.fallbackQlcStatus,
        enabled: false,
        isConnected: false,
        lastError: null,
        webApiReachable: false,
      };
      this.fallbackQlcStatus = next;
      return next;
    });
  }

  /** Rust: Toggle 5-second background auto-connect monitor */
  public async setQlcAutoConnect(enabled: boolean): Promise<{
    enabled: boolean;
    autoConnect: boolean;
    isConnected: boolean;
    host: string;
    port: number;
    blackoutAddress: string;
    lastError: string | null;
    webApiReachable: boolean;
  }> {
    this.fallbackQlcStatus = {
      ...this.fallbackQlcStatus,
      autoConnect: enabled,
    };
    return this.invoke('qlc_set_auto_connect', { enabled }, () => ({
      ...this.fallbackQlcStatus,
    }));
  }

  /** Rust: Fetch current QLC+ connection status */
  public async getQlcStatus(): Promise<{
    enabled: boolean;
    autoConnect: boolean;
    isConnected: boolean;
    host: string;
    port: number;
    blackoutAddress: string;
    lastError: string | null;
    webApiReachable: boolean;
  }> {
    return this.invoke('qlc_get_status', {}, () => ({
      ...this.fallbackQlcStatus,
    }));
  }

  public resetQlcLastSent(): void {
    this.lastQlcSceneSent = null;
  }

  /** Rust: Send QLC+ scene trigger (1.0) with anti-duplicate protection unless force=true */
  public async sendQlcScene(
    address: string,
    force = false
  ): Promise<{ ok: boolean; sent: boolean; error?: string }> {
    const clean = address.trim();
    if (!clean) {
      return { ok: false, sent: false, error: 'Dirección OSC vacía.' };
    }
    if (!this.isTauriNative()) {
      if (!force && this.lastQlcSceneSent === clean) {
        return { ok: true, sent: false };
      }
      this.lastQlcSceneSent = clean;
      return {
        ok: false,
        sent: false,
        error: 'OSC UDP requiere la app nativa (Tauri).',
      };
    }
    try {
      const sent = await this.invoke<boolean>(
        'qlc_send_scene',
        { address: clean, force },
        () => false
      );
      if (sent) {
        this.lastQlcSceneSent = clean;
      }
      return { ok: true, sent: Boolean(sent) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, sent: false, error: msg };
    }
  }

  /** Rust: Reset deduplication cache and fire QLC+ blackout route over UDP */
  public async triggerQlcBlackout(
    force = false
  ): Promise<{ ok: boolean; sent: boolean; error?: string }> {
    this.lastQlcSceneSent = null;
    if (!this.isTauriNative()) {
      return {
        ok: false,
        sent: false,
        error: 'OSC UDP requiere la app nativa (Tauri).',
      };
    }
    try {
      const sent = await this.invoke<boolean>(
        'qlc_trigger_blackout',
        { force },
        () => false
      );
      return { ok: true, sent: Boolean(sent) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, sent: false, error: msg };
    }
  }

  /** Rust: Native OBS Studio WebSocket v5 connect (no CORS/mixed-content block) */
  public connectObs(
    host: string,
    port: number,
    password: string
  ): Promise<{ ok: boolean; scenes: string[]; message: string }> {
    return this.invoke(
      'obs_connect',
      { host, port, password },
      () => ({ ok: false, scenes: [], message: 'web-fallback' })
    );
  }

  public disconnectObs() {
    return this.invoke('obs_disconnect', {}, () => ({ ok: true }));
  }

  public setObsScene(sceneName: string): Promise<boolean> {
    return this.invoke('obs_set_scene', { sceneName }, () => false);
  }

  /** Rust: Start offline LAN WebSocket Master hub (default port 8787 + UDP beacon 47832) */
  public startLanMaster(
    roomCode: string,
    deviceName: string,
    port = 8787
  ): Promise<NativeLanSyncStatus> {
    return this.invoke(
      'lan_sync_start_master',
      { roomCode, deviceName, port },
      () => ({
        role: 'off' as const,
        roomCode,
        localIp: '127.0.0.1',
        wsPort: port,
        tcpPort: port,
        wsUrl: `ws://127.0.0.1:${port}`,
        connected: false,
        connectedPeers: 0,
        peers: [],
        masterAddr: null,
        lastError: 'Servidor WebSocket LAN nativo disponible en la app de escritorio (Tauri).',
      })
    );
  }

  /** Rust: Start offline LAN WebSocket Slave listener with watchdog reconnect & UDP auto-discovery */
  public startLanSlave(
    roomCode: string,
    masterIp?: string,
    deviceName?: string,
    port = 8787
  ): Promise<NativeLanSyncStatus> {
    return this.invoke(
      'lan_sync_start_slave',
      {
        roomCode,
        masterIp: masterIp || null,
        deviceName: deviceName || null,
        port,
      },
      () => ({
        role: 'off' as const,
        roomCode,
        localIp: '127.0.0.1',
        wsPort: port,
        tcpPort: port,
        wsUrl: masterIp ? `ws://${masterIp}` : `ws://127.0.0.1:${port}`,
        connected: false,
        connectedPeers: 0,
        peers: [],
        masterAddr: null,
        lastError: 'Cliente WebSocket LAN nativo disponible en la app de escritorio (Tauri).',
      })
    );
  }

  public getLanSyncStatus(): Promise<NativeLanSyncStatus> {
    return this.invoke(
      'lan_sync_get_status',
      {},
      () => ({
        role: 'off' as const,
        roomCode: 'PULSO-LIVE',
        localIp: '127.0.0.1',
        wsPort: 8787,
        tcpPort: 8787,
        wsUrl: 'ws://127.0.0.1:8787',
        connected: false,
        connectedPeers: 0,
        peers: [],
        masterAddr: null,
        lastError: null,
      })
    );
  }

  public stopLanSync() {
    return this.invoke('lan_sync_stop', {}, () => ({ ok: true }));
  }

  public broadcastLanCue(msg: NativeLanSyncMessage) {
    return this.invoke('lan_sync_broadcast_cue', { msg }, () => ({ ok: true }));
  }

  /** Rust: Atomically save `appDataDir/pulso_session_recovery.json` (debounced from UI) */
  public saveSessionRecovery(jsonPayload: string): Promise<boolean> {
    return this.invoke(
      'storage_save_session_recovery',
      { jsonPayload },
      () => {
        try {
          window.localStorage.setItem('pulso_session_recovery_v1', jsonPayload);
          return true;
        } catch {
          return false;
        }
      }
    ).then((res) => res !== false);
  }

  /** Rust: Load `appDataDir/pulso_session_recovery.json` if present */
  public loadSessionRecovery(): Promise<string | null> {
    return this.invoke('storage_load_session_recovery', {}, () => {
      try {
        return window.localStorage.getItem('pulso_session_recovery_v1');
      } catch {
        return null;
      }
    });
  }

  /** Rust: Flip `clean_exit` flag in `pulso_session_recovery.json` */
  public markSessionCleanExit(cleanExit: boolean): Promise<boolean> {
    return this.invoke(
      'storage_mark_session_clean_exit',
      { cleanExit },
      () => {
        try {
          const raw = window.localStorage.getItem('pulso_session_recovery_v1');
          if (!raw) return true;
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          parsed.clean_exit = cleanExit;
          window.localStorage.setItem('pulso_session_recovery_v1', JSON.stringify(parsed));
          return true;
        } catch {
          return false;
        }
      }
    ).then((res) => res !== false);
  }

  /** Rust: Append critical event to `appDataDir/pulso_diagnostics.log` */
  public appendDiagnosticLog(
    level: 'INFO' | 'WARN' | 'ERROR',
    category: string,
    message: string
  ): Promise<void> {
    return this.invoke(
      'storage_append_diagnostic_log',
      { level, category, message },
      () => {
        try {
          const key = 'pulso_diagnostics_log_v1';
          const prev = window.localStorage.getItem(key) ?? '';
          const ts = Math.floor(Date.now() / 1000);
          const safe = message.replace(/[\r\n]+/g, ' ');
          const lines = `${prev}[${ts}] [${level}] [${category}] ${safe}\n`
            .split('\n')
            .filter(Boolean);
          const trimmed = lines.slice(-200).join('\n') + '\n';
          window.localStorage.setItem(key, trimmed);
        } catch {
          // ignore storage quota errors in web preview
        }
      }
    ).then(() => undefined);
  }

  /** Rust: Read trailing lines of `appDataDir/pulso_diagnostics.log` */
  public readDiagnosticsLog(maxLines = 200): Promise<string> {
    return this.invoke(
      'storage_read_diagnostics_log',
      { maxLines },
      () => {
        try {
          return window.localStorage.getItem('pulso_diagnostics_log_v1') ?? '';
        } catch {
          return '';
        }
      }
    );
  }

  /** Rust: Clear `appDataDir/pulso_diagnostics.log` */
  public clearDiagnosticsLog(): Promise<void> {
    return this.invoke('storage_clear_diagnostics_log', {}, () => {
      try {
        window.localStorage.removeItem('pulso_diagnostics_log_v1');
      } catch {
        // ignore
      }
    }).then(() => undefined);
  }

  /** Rust: Start lightweight LAN HTTP/SSE Stage View server on configurable port */
  public startStageServer(port: number): Promise<{
    running: boolean;
    port: number;
    localIp: string;
    url: string;
    lastError: string | null;
  }> {
    return this.invoke('stage_server_start', { port }, () => ({
      running: false,
      port,
      localIp: '127.0.0.1',
      url:
        typeof window !== 'undefined'
          ? window.location.origin
          : `http://127.0.0.1:${port}`,
      lastError:
        'El servidor HTTP/SSE en red local está disponible en la app de escritorio (Tauri).',
    }));
  }

  public stopStageServer(): Promise<void> {
    return this.invoke('stage_server_stop', {}, () => undefined).then(() => undefined);
  }

  public getStageServerStatus(): Promise<{
    running: boolean;
    port: number;
    localIp: string;
    url: string;
    lastError: string | null;
  }> {
    return this.invoke('stage_server_status', {}, () => ({
      running: false,
      port: 8080,
      localIp: '127.0.0.1',
      url:
        typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8080',
      lastError: null,
    }));
  }

  public updateStageServerState(snapshot: {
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
    lyricsLines?: Array<{
      sectionTag: string;
      bar: number;
      chords: string;
      text: string;
      noteSinger?: string;
      noteGuitar?: string;
      noteKeys?: string;
      noteMd?: string;
    }>;
  }): Promise<void> {
    return this.invoke('stage_server_update_state', { snapshot }, () => undefined).then(
      () => undefined
    );
  }

  /** Subscribes to native Tauri events (`pulso://telemetry`, `pulso://master-cue-fired`, etc.) */
  public async listenEvent<T>(
    eventName: string,
    handler: (payload: T) => void
  ): Promise<() => void> {
    const w = typeof window !== 'undefined' ? (window as TauriWindow) : null;
    if (w?.__TAURI__?.event?.listen) {
      return w.__TAURI__.event.listen<T>(eventName, (ev) => handler(ev.payload));
    }
    return () => {};
  }
}

export const nativeAudioBridge = new NativeAudioBridge();

export const RECOMMENDED_FOLDER_STRUCTURE = `pulso-live/
├── src-tauri/                              # Proyecto nativo Tauri v2 + Rust
│   ├── Cargo.toml                          # Backends condicionales: ASIO/WASAPI, CoreAudio, ALSA/JACK, Oboe
│   ├── tauri.conf.json                     # Escritorio (Win/Mac/Linux/ChromeOS) + Móvil (Huawei/Android)
│   ├── build.rs                            # Script de compilación Tauri v2
│   ├── capabilities/default.json           # Permisos fs, dialog, opener (100% offline)
│   ├── gen/android/app/
│   │   ├── build.gradle.kts                # APK/AAB sin Google Play Services (compatible HarmonyOS)
│   │   └── src/main/AndroidManifest.xml    # USB Host, audio baja latencia, landscape tablet
│   └── src/
│       ├── main.rs                         # Entrada de escritorio
│       ├── lib.rs                          # Entrada estándar Tauri v2 (Desktop + Mobile)
│       ├── audio_engine.rs                 # Motor cpal + symphonia sample-accurate multicanal
│       ├── storage.rs                      # SQLite local (rusqlite) + escaneo de carpetas reales
│       └── oauth_drive.rs                  # OAuth 2.0 PKCE Loopback (navegador del sistema)
└── src/                                    # Frontend React + TypeScript + Tailwind v4
    ├── bridge/nativeAudioBridge.ts         # Puente IPC unificado Tauri v2 / Web preview
    ├── engine/dspAnalyzer.ts               # Detección Click/Guía, BPM exacto y tono por Cromagrama
    ├── engine/guideAnalyzer.ts             # Cuantización Zero-Latency Snap a rejilla de compás
    └── engine/audioEngine.ts               # Motor Web Audio con loops/saltos atómicos al hardware`;
