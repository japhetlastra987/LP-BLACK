import {
  DEFAULT_ENGINE_CONFIG,
  DEFAULT_MIDI_MAPPINGS,
  DEFAULT_MIXER_BUSES,
  DEFAULT_SONGS,
} from '../data/defaultSetlist';
import {
  buildDefaultLyricsForSong,
} from '../data/livePresets';
import {
  DEFAULT_SECTION_COLOR_RULES,
  resolveSectionColor,
} from '../data/sectionColors';
import { DEFAULT_FREESTYLER_CONFIG } from './freestylerBridge';
import { DEFAULT_PROPRESENTER_CONFIG } from './propresenterBridge';
import {
  BusGroupId,
  SectionColorRule,
  SetlistBundle,
  Song,
  StemCategory,
  StemTrack,
} from '../types/audio';

const STORAGE_KEY = 'pulso_stage_bundle_v4';

function inferCategory(role: StemTrack['role']): StemCategory {
  if (role === 'click' || role === 'guide') return 'guides';
  if (role === 'drums' || role === 'bass') return 'rhythm';
  if (role === 'vocals' || role === 'fx') return 'vocals';
  return 'music';
}

function inferBusGroup(role: StemTrack['role']): BusGroupId {
  if (role === 'click' || role === 'guide') return 'guides';
  if (role === 'drums') return 'drums';
  if (role === 'bass') return 'bass';
  if (role === 'guitar') return 'guitars';
  if (role === 'vocals' || role === 'fx') return 'vocals';
  return 'keys';
}

export function normalizeSong(song: Song, colorRules: SectionColorRule[]): Song {
  const base: Song = {
    ...song,
    createdAt: song.createdAt ?? new Date().toISOString(),
    transitionMode:
      (song.transitionMode as string) === 'manual' ? 'stop' : song.transitionMode ?? 'stop',
    fadeInSeconds: song.fadeInSeconds ?? 0,
    fadeOutSeconds: song.fadeOutSeconds ?? 3,
    trimStartBar: song.trimStartBar ?? 1,
    trimEndBar: song.trimEndBar ?? song.totalBars,
    automations: Array.isArray(song.automations) ? song.automations : [],
    slideCues: Array.isArray(song.slideCues) ? song.slideCues : [],
    tempoMap:
      Array.isArray(song.tempoMap) && song.tempoMap.length > 0
        ? song.tempoMap
        : [{ id: `${song.id}-tm-base`, bar: 1, bpm: song.originalBpm, label: 'Base' }],
    sections: song.sections.map((sec) => ({
      ...sec,
      color: resolveSectionColor(sec.label, colorRules, sec.color),
    })),
    stems: song.stems.map((st) => ({
      ...st,
      busGroupId: st.busGroupId ?? inferBusGroup(st.role),
      category: st.category ?? inferCategory(st.role),
      outputBusId: st.outputBusId.replace('bus-', 'out-'),
    })),
  };
  return {
    ...base,
    lyrics:
      Array.isArray(base.lyrics) && base.lyrics.length > 0
        ? base.lyrics
        : buildDefaultLyricsForSong(base),
    customCues: Array.isArray(base.customCues) ? base.customCues : [],
  };
}

export function getDemoSongsSeed(colorRules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES): Song[] {
  return DEFAULT_SONGS.map((s) =>
    normalizeSong({ ...s, createdAt: new Date().toISOString() }, colorRules)
  );
}

export function generateShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (n: number) =>
    Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `PULSO-${pick(4)}-${pick(2)}`;
}

export function createDefaultBundle(): SetlistBundle {
  return {
    version: 4,
    onboarding_completed: false,
    shareCode: generateShareCode(),
    name: 'Show Principal',
    venue: 'Escenario Principal',
    updatedAt: new Date().toISOString(),
    userModifiedSetlist: false,
    songs: [],
    library: [],
    customAuxLabels: {},
    dmxPatch: [],
    mixerBuses: DEFAULT_MIXER_BUSES,
    engineConfig: {
      ...DEFAULT_ENGINE_CONFIG,
      dynamicGuideOnJump: true,
      countInBarsAfterPause: 0,
      autoPadOnBridge: false,
      autoPadOnSongChange: true,
      freeStyler: DEFAULT_FREESTYLER_CONFIG,
      proPresenter: DEFAULT_PROPRESENTER_CONFIG,
    },
    midiMappings: DEFAULT_MIDI_MAPPINGS,
    sectionColorRules: DEFAULT_SECTION_COLOR_RULES,
  };
}

export function loadBundleFromStorage(): SetlistBundle {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultBundle();
    const parsed = JSON.parse(raw) as Partial<SetlistBundle>;
    const isLegacyDefaultRules =
      Array.isArray(parsed.sectionColorRules) &&
      parsed.sectionColorRules.some((r) => r.id === 'rule-verso' && r.color === '#00FFFF') &&
      parsed.sectionColorRules.some((r) => r.id === 'rule-coro' && r.color === '#FF0000') &&
      parsed.sectionColorRules.some((r) => r.id === 'rule-en-blanco' && r.color === '#696969');

    const colorRules =
      Array.isArray(parsed.sectionColorRules) &&
      parsed.sectionColorRules.length > 0 &&
      !isLegacyDefaultRules
        ? parsed.sectionColorRules
        : DEFAULT_SECTION_COLOR_RULES;

    const safeSongs = Array.isArray(parsed.songs)
      ? parsed.songs.map((s) => normalizeSong(s, colorRules))
      : [];
    const safeLibrary = Array.isArray(parsed.library)
      ? parsed.library.map((s) => normalizeSong(s, colorRules))
      : [];

    const rawMasterVol = Number(parsed.engineConfig?.masterVolume);
    const safeMasterVol = Number.isFinite(rawMasterVol)
      ? Math.max(0, Math.min(2, rawMasterVol))
      : DEFAULT_ENGINE_CONFIG.masterVolume;

    const onboardingDone = Boolean(
      parsed.onboarding_completed ?? parsed.engineConfig?.onboardingCompleted
    );

    return {
      version: 4,
      onboarding_completed: onboardingDone,
      shareCode: parsed.shareCode ?? generateShareCode(),
      name: parsed.name ?? 'Show Principal',
      venue: parsed.venue ?? 'Escenario Principal',
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      userModifiedSetlist: Boolean(parsed.userModifiedSetlist),
      songs: safeSongs,
      library: safeLibrary,
      customAuxLabels: parsed.customAuxLabels ?? {},
      dmxPatch: Array.isArray(parsed.dmxPatch) ? parsed.dmxPatch : [],
      mixerBuses:
        Array.isArray(parsed.mixerBuses) && parsed.mixerBuses.length > 0
          ? parsed.mixerBuses
          : DEFAULT_MIXER_BUSES,
      engineConfig: {
        ...DEFAULT_ENGINE_CONFIG,
        ...(parsed.engineConfig ?? {}),
        onboardingCompleted: onboardingDone,
        masterVolume: safeMasterVol,
        dynamicGuideOnJump: parsed.engineConfig?.dynamicGuideOnJump ?? true,
        countInBarsAfterPause: parsed.engineConfig?.countInBarsAfterPause ?? 0,
        autoPadOnBridge: parsed.engineConfig?.autoPadOnBridge ?? false,
        autoPadOnSongChange: parsed.engineConfig?.autoPadOnSongChange ?? true,
        smpte: {
          ...DEFAULT_ENGINE_CONFIG.smpte,
          ...(parsed.engineConfig?.smpte ?? {}),
        },
        freeStyler: {
          ...DEFAULT_FREESTYLER_CONFIG,
          ...(parsed.engineConfig?.freeStyler ?? {}),
        },
        proPresenter: {
          ...DEFAULT_PROPRESENTER_CONFIG,
          ...(parsed.engineConfig?.proPresenter ?? {}),
        },
        obs: {
          ...(DEFAULT_ENGINE_CONFIG.obs!),
          ...(parsed.engineConfig?.obs ?? {}),
        },
      },
      midiMappings:
        Array.isArray(parsed.midiMappings) && parsed.midiMappings.length > 0
          ? parsed.midiMappings
          : DEFAULT_MIDI_MAPPINGS,
      sectionColorRules: colorRules,
    };
  } catch {
    return createDefaultBundle();
  }
}

export function saveBundleToStorage(bundle: SetlistBundle): void {
  try {
    const updated: SetlistBundle = {
      ...bundle,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors
  }
}

export function exportBundleAsJson(bundle: SetlistBundle): void {
  const json = JSON.stringify(bundle, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pulso-setlist-${bundle.name.toLowerCase().replace(/\s+/g, '-')}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function encodeRehearsalShareUrl(bundle: SetlistBundle): string {
  const compact = {
    code: bundle.shareCode ?? generateShareCode(),
    name: bundle.name,
    songs: bundle.songs.map((s) => ({
      t: s.title,
      b: s.bpm,
      k: s.originalKey,
      tr: s.transposeSemitones,
    })),
  };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(compact))));
  const base = window.location.origin + window.location.pathname;
  return `${base}?ensayo=${encodeURIComponent(b64)}`;
}

export function formatTimeMmSs(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const DB_FADER_MIN = -60;
export const DB_FADER_MAX = 6;
export const MAX_LINEAR_GAIN = Math.pow(10, DB_FADER_MAX / 20); // ~1.9953 (+6.0 dB)

export function linearToDb(gain: number): number {
  const numeric = Number(gain);
  if (!Number.isFinite(numeric) || numeric <= 0.001) return DB_FADER_MIN;
  return Math.max(DB_FADER_MIN, Math.min(DB_FADER_MAX, 20 * Math.log10(numeric)));
}

export function dbToLinear(db: number): number {
  const numeric = Number(db);
  if (!Number.isFinite(numeric) || numeric <= DB_FADER_MIN + 0.05) return 0;
  return Math.max(0, Math.min(MAX_LINEAR_GAIN, Math.pow(10, Math.min(DB_FADER_MAX, numeric) / 20)));
}

/** Converts linear gain (0..~2.0) to normalized 0..1000 fader position with 0.0 dB at ~78% */
export function gainToFaderPos(gain: number): number {
  const numeric = Number(gain);
  if (!Number.isFinite(numeric) || numeric <= 0.001) return 0;
  const db = linearToDb(numeric);
  // Piecewise smooth console taper: -60..-24 (0..280), -24..0 (280..780), 0..+6 (780..1000)
  if (db <= -24) return Math.round(((db - DB_FADER_MIN) / 36) * 280);
  if (db <= 0) return Math.round(280 + ((db + 24) / 24) * 500);
  return Math.round(780 + (db / DB_FADER_MAX) * 220);
}

/** Converts normalized 0..1000 fader position back to linear gain (0..~2.0) */
export function faderPosToGain(pos: number): number {
  const clamped = Math.max(0, Math.min(1000, Number(pos) || 0));
  if (clamped <= 2) return 0;
  let db: number;
  if (clamped <= 280) {
    db = DB_FADER_MIN + (clamped / 280) * 36;
  } else if (clamped <= 780) {
    db = -24 + ((clamped - 280) / 500) * 24;
  } else {
    db = ((clamped - 780) / 220) * DB_FADER_MAX;
  }
  return Math.abs(db) < 0.08 ? 1.0 : dbToLinear(db);
}

export function gainToDbString(gain: number, withUnit = true): string {
  const numeric = Number(gain);
  if (!Number.isFinite(numeric) || numeric <= 0.001) return withUnit ? '-∞ dB' : '-∞';
  const db = linearToDb(numeric);
  const rounded = Math.abs(db) < 0.05 ? 0 : db;
  const sign = rounded > 0 ? '+' : '';
  return withUnit ? `${sign}${rounded.toFixed(1)} dB` : `${sign}${rounded.toFixed(1)}`;
}

// ---------------------------------------------------------------------------
// Persistent Audio Vault (IndexedDB) for Browser & Hybrid Offline Playback
// ---------------------------------------------------------------------------
const AUDIO_DB_NAME = 'pulso_audio_vault_v1';
const AUDIO_STORE_NAME = 'stem_files';

export interface StoredStemAudioRecord {
  stemId: string;
  songId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  nativePath?: string;
  savedAt: string;
}

function openAudioVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(AUDIO_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
          const store = db.createObjectStore(AUDIO_STORE_NAME, { keyPath: 'stemId' });
          store.createIndex('songId', 'songId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAudioFileToVault(
  stemId: string,
  songId: string,
  file: Blob,
  fileName: string,
  nativePath?: string
): Promise<boolean> {
  const db = await openAudioVaultDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUDIO_STORE_NAME);
      const record: StoredStemAudioRecord = {
        stemId,
        songId,
        fileName,
        mimeType: file.type || 'audio/wav',
        blob: file,
        nativePath,
        savedAt: new Date().toISOString(),
      };
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadAudioFileFromVault(
  stemId: string
): Promise<StoredStemAudioRecord | null> {
  const db = await openAudioVaultDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
      const req = tx.objectStore(AUDIO_STORE_NAME).get(stemId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredStemAudioRecord | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteSongAudioFromVault(songId: string): Promise<void> {
  const db = await openAudioVaultDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUDIO_STORE_NAME);
      const idx = store.index('songId');
      const req = idx.getAllKeys(songId);
      req.onsuccess = () => {
        for (const key of req.result ?? []) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAudioVault(): Promise<void> {
  const db = await openAudioVaultDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
      tx.objectStore(AUDIO_STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
