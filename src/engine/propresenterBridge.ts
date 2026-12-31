import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { ProPresenterConfig, SlideCueAction } from '../types/audio';
import { midiManager } from './midiManager';

export const DEFAULT_PROPRESENTER_CONFIG: ProPresenterConfig = {
  enabled: false,
  host: '127.0.0.1',
  port: 1025,
  midiFallbackEnabled: true,
  playlistIndex: 1,
  autoConnect: true,
};

function baseUrl(config: ProPresenterConfig): string {
  const host = (config.host || '127.0.0.1').trim();
  const port = Math.max(1, Math.min(65535, config.port || 1025));
  return `http://${host}:${port}`;
}

async function safeFetch(url: string, options?: RequestInit, timeoutMs = 450): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Local LAN/localhost ProPresenter 7 HTTP API bridge.
 * Queries /v1/status/slide or /v1/version to validate live connection.
 */
export const propresenterBridge = {
  async testConnection(
    config: ProPresenterConfig
  ): Promise<{ ok: boolean; version?: string; message: string }> {
    if (nativeAudioBridge.isTauriNative()) {
      return nativeAudioBridge.testProPresenter(config.host, config.port);
    }
    const root = baseUrl(config);
    try {
      const verRes = await safeFetch(`${root}/v1/version`);
      if (verRes.ok) {
        const data = (await verRes.json().catch(() => ({}))) as { name?: string; host_description?: string };
        return {
          ok: true,
          version: data.name || data.host_description || 'ProPresenter API',
          message: `ProPresenter conectado en ${config.host}:${config.port}`,
        };
      }
      const statusRes = await safeFetch(`${root}/v1/status/slide`);
      if (statusRes.ok) {
        return {
          ok: true,
          version: 'v1',
          message: `ProPresenter conectado en ${config.host}:${config.port}`,
        };
      }
      return {
        ok: false,
        message: `Respuesta HTTP ${statusRes.status} desde ${config.host}:${config.port}`,
      };
    } catch {
      return {
        ok: false,
        message: `Sin respuesta LAN en ${config.host}:${config.port} (verifica Network/API en ProPresenter).`,
      };
    }
  },

  async triggerNextSlide(config: ProPresenterConfig, midiOutputId?: string | null): Promise<boolean> {
    if (config.enabled) {
      try {
        const res = await safeFetch(`${baseUrl(config)}/v1/trigger/next`, { method: 'GET' });
        if (res.ok) return true;
      } catch {
        // fall through to MIDI if enabled
      }
    }
    if (config.midiFallbackEnabled) {
      return midiManager.sendProPresenterMidi('next', 127, midiOutputId);
    }
    return false;
  },

  async triggerSlideByIndex(
    config: ProPresenterConfig,
    slideIndex: number,
    midiOutputId?: string | null
  ): Promise<boolean> {
    const idx = Math.max(0, slideIndex - 1); // ProPresenter API uses 0-indexed cues
    if (config.enabled) {
      try {
        const res = await safeFetch(`${baseUrl(config)}/v1/presentation/active/${idx}/trigger`, {
          method: 'GET',
        });
        if (res.ok) return true;
      } catch {
        // fall through
      }
    }
    if (config.midiFallbackEnabled) {
      return midiManager.sendProPresenterMidi('slide', Math.max(1, slideIndex), midiOutputId);
    }
    return false;
  },

  async triggerPresentationByIndex(
    config: ProPresenterConfig,
    playlistIndex: number,
    slideIndex: number,
    midiOutputId?: string | null
  ): Promise<boolean> {
    const pIdx = Math.max(0, playlistIndex - 1);
    const sIdx = Math.max(0, slideIndex - 1);
    if (config.enabled) {
      try {
        const res = await safeFetch(`${baseUrl(config)}/v1/playlist/${pIdx}/${sIdx}/trigger`, {
          method: 'GET',
        });
        if (res.ok) return true;
      } catch {
        // fall through
      }
    }
    if (config.midiFallbackEnabled) {
      midiManager.sendProPresenterMidi('playlist', Math.max(1, playlistIndex), midiOutputId);
      return midiManager.sendProPresenterMidi('slide', Math.max(1, slideIndex), midiOutputId);
    }
    return false;
  },

  async clearSlides(config: ProPresenterConfig, midiOutputId?: string | null): Promise<boolean> {
    if (config.enabled) {
      try {
        const res = await safeFetch(`${baseUrl(config)}/v1/clear/layer/slide`, { method: 'GET' });
        if (res.ok) return true;
      } catch {
        // fall through
      }
    }
    if (config.midiFallbackEnabled) {
      return midiManager.sendProPresenterMidi('clear', 127, midiOutputId);
    }
    return false;
  },

  async executeSlideCue(
    config: ProPresenterConfig,
    cue: { action: SlideCueAction; slideIndex: number; playlistIndex?: number },
    midiOutputId?: string | null
  ): Promise<boolean> {
    if (nativeAudioBridge.isTauriNative() && config.enabled) {
      try {
        const ok = await nativeAudioBridge.triggerProPresenterCue({
          host: config.host,
          port: config.port,
          action: cue.action,
          slideIndex: cue.slideIndex,
          playlistIndex: cue.playlistIndex,
          oscPort: config.oscPort,
          useOsc: config.useOsc,
        });
        if (ok) return true;
      } catch {
        // fall through to MIDI fallback if enabled
      }
    }
    if (cue.action === 'clear') {
      return this.clearSlides(config, midiOutputId);
    }
    if (cue.action === 'next') {
      return this.triggerNextSlide(config, midiOutputId);
    }
    if (typeof cue.playlistIndex === 'number' && cue.playlistIndex > 0) {
      return this.triggerPresentationByIndex(
        config,
        cue.playlistIndex,
        cue.slideIndex,
        midiOutputId
      );
    }
    return this.triggerSlideByIndex(config, cue.slideIndex, midiOutputId);
  },
};
