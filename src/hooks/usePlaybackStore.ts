import { useCallback, useEffect, useRef, useState } from 'react';
import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { audioEngine, EngineTickSnapshot } from '../engine/audioEngine';
import { MasterCue } from '../types/audio';

interface UsePlaybackStoreOptions {
  onMasterCueFired?: (cue: MasterCue) => void;
  ecoMode?: boolean;
}

/**
 * Isolated playback clock & telemetry store.
 * - Inside Tauri desktop (`window.__TAURI_INTERNALS__`), subscribes directly
 *   to `pulso://telemetry` pushed by the native Rust `cpal` engine via
 *   `audioEngine.subscribeTelemetry` (zero UI blocking, true stereo L/R peaks).
 * - In standard web browsers, falls back cleanly to `requestAnimationFrame`
 *   polling `audioEngine.getSnapshot()`.
 * - When `ecoMode` is enabled, throttles React UI/VU refreshes to 15 FPS (~66ms)
 *   for maximum stage stability on low-power laptops.
 */
export function usePlaybackStore(options: UsePlaybackStoreOptions = {}) {
  const [snapshot, setSnapshot] = useState<EngineTickSnapshot>(() =>
    audioEngine.getSnapshot()
  );
  const [mdActive, setMdActive] = useState(false);
  const [vampMode, setVampMode] = useState(false);

  const onMasterCueFiredRef = useRef(options.onMasterCueFired);
  useEffect(() => {
    onMasterCueFiredRef.current = options.onMasterCueFired;
  }, [options.onMasterCueFired]);

  const ecoModeRef = useRef(Boolean(options.ecoMode));
  useEffect(() => {
    ecoModeRef.current = Boolean(options.ecoMode);
  }, [options.ecoMode]);

  useEffect(() => {
    const ECO_FRAME_MS = 66; // ~15 FPS
    let lastEmitMs = 0;

    if (nativeAudioBridge.isTauriNative()) {
      const unsubTel = audioEngine.subscribeTelemetry((nextSnap) => {
        if (ecoModeRef.current) {
          const now = performance.now();
          if (now - lastEmitMs < ECO_FRAME_MS) return;
          lastEmitMs = now;
        }
        setSnapshot(nextSnap);
      });

      let disposed = false;
      let unlistenCue: (() => void) | null = null;
      void nativeAudioBridge
        .listenEvent<MasterCue>('pulso://master-cue-fired', (cue) => {
          if (disposed) return;
          onMasterCueFiredRef.current?.(cue);
        })
        .then((fn) => {
          unlistenCue = fn;
        });

      return () => {
        disposed = true;
        unsubTel();
        unlistenCue?.();
      };
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (!ecoModeRef.current || now - lastEmitMs >= ECO_FRAME_MS) {
        lastEmitMs = now;
        setSnapshot(audioEngine.getSnapshot());
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleResetClips = useCallback(() => {
    audioEngine.clearClips();
  }, []);

  return {
    snapshot,
    setSnapshot,
    mdActive,
    setMdActive,
    vampMode,
    setVampMode,
    handleResetClips,
  };
}
