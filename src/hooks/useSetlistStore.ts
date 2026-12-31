import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { DEFAULT_MIDI_MAPPINGS } from '../data/defaultSetlist';
import { DEFAULT_SECTION_COLOR_RULES } from '../data/sectionColors';
import {
  createDefaultBundle,
  getDemoSongsSeed,
  loadBundleFromStorage,
  normalizeSong,
  saveBundleToStorage,
} from '../engine/storage';
import { SetlistBundle, Song } from '../types/audio';

/**
 * Isolated setlist & library store with ref-backed latest state.
 * - Desktop Tauri: persists strictly to `appDataDir/pulso_library.json`
 *   (with automatic `pulso_library.bak.json` backup), storing ONLY metadata
 *   and absolute disk file paths — never duplicating audio blobs in browser memory.
 * - Web Preview fallback: uses `localStorage`.
 * - Missing-file checker: automatically verifies `nativeFilePath` entries on load
 *   and exposes `missingStemIds` for instant one-click relocation alerts.
 */
export function useSetlistStore() {
  const isTauri = nativeAudioBridge.isTauriNative();

  const [bundle, setBundle] = useState<SetlistBundle>(() =>
    isTauri ? createDefaultBundle() : loadBundleFromStorage()
  );
  const [diskHydrated, setDiskHydrated] = useState<boolean>(() => !isTauri);
  const [activeSongId, setActiveSongId] = useState<string>(() => {
    if (isTauri) return '';
    const initial = loadBundleFromStorage();
    return initial.songs[0]?.id ?? '';
  });
  const [missingStemIds, setMissingStemIds] = useState<Record<string, string>>({});

  const bundleRef = useRef<SetlistBundle>(bundle);
  const activeSongIdRef = useRef<string>(activeSongId);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    bundleRef.current = bundle;
  }, [bundle]);

  useEffect(() => {
    activeSongIdRef.current = activeSongId;
  }, [activeSongId]);

  // Verify absolute disk paths across all songs without decoding audio bytes
  const verifyBundlePaths = useCallback(async (targetBundle: SetlistBundle) => {
    if (!nativeAudioBridge.isTauriNative()) return;
    const stemsWithPaths: Array<{ id: string; path: string }> = [];
    for (const song of [...targetBundle.songs, ...(targetBundle.library ?? [])]) {
      for (const st of song.stems) {
        if (st.nativeFilePath && st.nativeFilePath.trim().length > 0) {
          stemsWithPaths.push({ id: st.id, path: st.nativeFilePath });
        }
      }
    }
    if (stemsWithPaths.length === 0) {
      setMissingStemIds({});
      return;
    }
    const uniquePaths = Array.from(new Set(stemsWithPaths.map((s) => s.path)));
    const statuses = await nativeAudioBridge.verifyAudioPaths(uniquePaths).catch(() => []);
    const existsMap = new Map<string, boolean>();
    statuses.forEach((st) => existsMap.set(st.path, st.exists));
    const missing: Record<string, string> = {};
    for (const item of stemsWithPaths) {
      if (existsMap.get(item.path) === false) {
        missing[item.id] = item.path;
      }
    }
    setMissingStemIds(missing);
    const missingCount = Object.keys(missing).length;
    if (missingCount > 0) {
      const sample = Object.values(missing).slice(0, 3).join(', ');
      void nativeAudioBridge.appendDiagnosticLog(
        'WARN',
        'FILE_MISSING',
        `${missingCount} pista(s) con ruta de audio no encontrada: ${sample}`
      );
    }
  }, []);

  // Desktop Tauri startup hydration from `appDataDir/pulso_library.json` (`.bak.json` fallback)
  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    void nativeAudioBridge
      .loadLibraryJson()
      .then((rawJson) => {
        if (cancelled) return;
        if (!rawJson) {
          setDiskHydrated(true);
          return;
        }
        try {
          const parsed = JSON.parse(rawJson) as SetlistBundle;
          if (parsed && Array.isArray(parsed.songs)) {
            const rules = parsed.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;
            const existingMappings = Array.isArray(parsed.midiMappings) ? parsed.midiMappings : [];
            const existingActions = new Set(existingMappings.map((m) => m.action));
            const mergedMappings = [
              ...existingMappings,
              ...DEFAULT_MIDI_MAPPINGS.filter((d) => !existingActions.has(d.action)),
            ];
            const base = createDefaultBundle();
            const onboardingDone = Boolean(
              parsed.onboarding_completed ?? parsed.engineConfig?.onboardingCompleted
            );
            const normalized: SetlistBundle = {
              ...base,
              ...parsed,
              onboarding_completed: onboardingDone,
              engineConfig: {
                ...base.engineConfig,
                ...(parsed.engineConfig ?? {}),
                onboardingCompleted: onboardingDone,
              },
              midiMappings: mergedMappings,
              songs: parsed.songs.map((s) => normalizeSong(s, rules)),
              library: (parsed.library ?? []).map((s) => normalizeSong(s, rules)),
            };
            setBundle(normalized);
            setActiveSongId(normalized.songs[0]?.id ?? '');
            void verifyBundlePaths(normalized);
          }
        } catch {
          // Leave clean default bundle if disk JSON is unreadable
        } finally {
          setDiskHydrated(true);
        }
      })
      .catch(() => {
        if (!cancelled) setDiskHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isTauri, verifyBundlePaths]);

  // Persist changes: atomic JSON+backup on Tauri desktop, localStorage on web preview
  useEffect(() => {
    if (!diskHydrated) return;
    if (isTauri) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        const payload: SetlistBundle = {
          ...bundle,
          updatedAt: new Date().toISOString(),
        };
        void nativeAudioBridge.saveLibraryJson(JSON.stringify(payload, null, 2));
      }, 240);
      return () => {
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
        }
      };
    }
    saveBundleToStorage(bundle);
  }, [bundle, diskHydrated, isTauri]);

  const activeSong: Song | undefined = useMemo(
    () => bundle.songs.find((s) => s.id === activeSongId) ?? bundle.songs[0],
    [bundle.songs, activeSongId]
  );

  // Re-verify active song paths whenever user switches tracks
  useEffect(() => {
    if (!isTauri || !diskHydrated || !activeSong) return;
    const paths = activeSong.stems
      .map((s) => s.nativeFilePath)
      .filter((p): p is string => Boolean(p && p.trim().length > 0));
    if (paths.length === 0) return;
    void nativeAudioBridge.verifyAudioPaths(paths).then((statuses) => {
      const existsMap = new Map(statuses.map((s) => [s.path, s.exists]));
      setMissingStemIds((prev) => {
        const next = { ...prev };
        for (const st of activeSong.stems) {
          if (!st.nativeFilePath) {
            delete next[st.id];
          } else if (existsMap.get(st.nativeFilePath) === false) {
            next[st.id] = st.nativeFilePath;
          } else if (existsMap.get(st.nativeFilePath) === true) {
            delete next[st.id];
          }
        }
        return next;
      });
    });
  }, [activeSong, diskHydrated, isTauri]);

  const clearMissingStem = useCallback((stemId: string) => {
    setMissingStemIds((prev) => {
      if (!(stemId in prev)) return prev;
      const next = { ...prev };
      delete next[stemId];
      return next;
    });
  }, []);

  const loadDemoProject = useCallback((): number => {
    const rules = bundleRef.current.sectionColorRules ?? DEFAULT_SECTION_COLOR_RULES;
    const demos = getDemoSongsSeed(rules);
    setBundle((prev) => ({
      ...prev,
      library: [...demos, ...(prev.library ?? [])],
    }));
    return demos.length;
  }, []);

  const resetCleanProject = useCallback(() => {
    const clean = createDefaultBundle();
    setBundle(clean);
    setActiveSongId('');
    setMissingStemIds({});
  }, []);

  return {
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
    resetCleanProject,
    diskHydrated,
  };
}
