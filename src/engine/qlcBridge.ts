import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { QlcOscConfig } from '../types/audio';

export const DEFAULT_QLC_CONFIG: QlcOscConfig = {
  enabled: false,
  host: '127.0.0.1',
  port: 7700,
  blackoutAddress: '/pulso/blackout',
  blackoutOnStop: true,
  autoConnect: true,
};

export interface QlcScenePreset {
  id: number;
  label: string;
  address: string;
}

export const QLC_SCENE_PRESETS: QlcScenePreset[] = Array.from({ length: 16 }, (_, idx) => {
  const n = idx + 1;
  return {
    id: n,
    label: `Escena ${n}`,
    address: `/pulso/scene/${n}`,
  };
});

export function normalizeOscAddress(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function resolveQlcSceneAddress(obj?: {
  qlcSceneAddress?: string;
  oscAddress?: string;
  qlc?: { address?: string };
}): string {
  if (!obj) return '';
  const raw = obj.qlcSceneAddress?.trim() || obj.oscAddress?.trim() || obj.qlc?.address?.trim() || '';
  return raw ? normalizeOscAddress(raw) : '';
}

export async function syncQlcConfigToNative(config?: Partial<QlcOscConfig>): Promise<void> {
  const enabled = Boolean(config?.enabled);
  const host = (config?.host ?? DEFAULT_QLC_CONFIG.host).trim() || DEFAULT_QLC_CONFIG.host;
  const port = Math.max(1, Math.min(65535, Number(config?.port) || DEFAULT_QLC_CONFIG.port));
  const blackoutOnStop = config?.blackoutOnStop !== false;
  const rawBlackout = config?.blackoutAddress ?? DEFAULT_QLC_CONFIG.blackoutAddress ?? '';
  const blackoutAddress = blackoutOnStop ? normalizeOscAddress(rawBlackout) : '';
  const autoConnect = config?.autoConnect !== false;
  await nativeAudioBridge.updateQlcConfig({
    enabled,
    host,
    port,
    blackoutAddress,
    autoConnect,
  });
}

export async function sendQlcSceneCue(
  config: Partial<QlcOscConfig> | undefined,
  address: string,
  force = false
): Promise<{ ok: boolean; skipped?: boolean; address: string; message: string }> {
  const cleanAddr = normalizeOscAddress(address);
  if (!cleanAddr) {
    return {
      ok: false,
      address: '',
      message: 'Asigna una ruta OSC válida (ej. /pulso/scene/1).',
    };
  }
  const host = (config?.host ?? DEFAULT_QLC_CONFIG.host).trim() || DEFAULT_QLC_CONFIG.host;
  const port = Math.max(1, Math.min(65535, Number(config?.port) || DEFAULT_QLC_CONFIG.port));

  // Keep native config aligned before forced test sends
  if (force) {
    await syncQlcConfigToNative(config);
  } else if (!config?.enabled) {
    return {
      ok: true,
      skipped: true,
      address: cleanAddr,
      message: 'QLC+ OSC desactivado.',
    };
  }

  const res = await nativeAudioBridge.sendQlcScene(cleanAddr, force);
  if (res.ok) {
    if (!res.sent) {
      return {
        ok: true,
        skipped: true,
        address: cleanAddr,
        message: `Escena ya activa (${cleanAddr}) — omitido para evitar toggle OFF.`,
      };
    }
    return {
      ok: true,
      address: cleanAddr,
      message: `Escena QLC+ enviada → ${host}:${port} ${cleanAddr} (1.0)`,
    };
  }
  return {
    ok: false,
    address: cleanAddr,
    message: res.error ?? `No se pudo enviar OSC a ${host}:${port}`,
  };
}

export async function triggerQlcBlackoutCue(
  config: Partial<QlcOscConfig> | undefined,
  force = false
): Promise<{ ok: boolean; skipped?: boolean; address: string; message: string }> {
  const host = (config?.host ?? DEFAULT_QLC_CONFIG.host).trim() || DEFAULT_QLC_CONFIG.host;
  const port = Math.max(1, Math.min(65535, Number(config?.port) || DEFAULT_QLC_CONFIG.port));
  const rawBlackout = config?.blackoutAddress ?? DEFAULT_QLC_CONFIG.blackoutAddress ?? '/pulso/blackout';
  const cleanAddr = normalizeOscAddress(rawBlackout);

  if (force) {
    return sendQlcSceneCue(config, cleanAddr || '/pulso/blackout', true);
  }
  if (!config?.enabled || config?.blackoutOnStop === false || !cleanAddr) {
    nativeAudioBridge.resetQlcLastSent();
    return { ok: true, skipped: true, address: cleanAddr, message: 'Blackout omitido.' };
  }

  const res = await nativeAudioBridge.triggerQlcBlackout(false);
  if (res.ok) {
    return {
      ok: true,
      address: cleanAddr,
      message: `Blackout OSC enviado → ${host}:${port} ${cleanAddr}`,
    };
  }
  return {
    ok: false,
    address: cleanAddr,
    message: res.error ?? `No se pudo enviar Blackout a ${host}:${port}`,
  };
}

export async function sendQlcOscCue(
  config: Partial<QlcOscConfig> | undefined,
  address: string,
  value = 1.0
): Promise<{ ok: boolean; address: string; message: string }> {
  const host = (config?.host ?? DEFAULT_QLC_CONFIG.host).trim() || DEFAULT_QLC_CONFIG.host;
  const port = Math.max(1, Math.min(65535, Number(config?.port) || DEFAULT_QLC_CONFIG.port));
  const cleanAddr = normalizeOscAddress(address);
  if (!cleanAddr) {
    return {
      ok: false,
      address: '',
      message: 'Asigna una ruta OSC válida (ej. /pulso/coro).',
    };
  }
  const safeVal = Number.isFinite(Number(value)) ? Number(value) : 1.0;
  const res = await nativeAudioBridge.sendQlcOsc(host, port, cleanAddr, safeVal);
  if (res.ok) {
    return {
      ok: true,
      address: cleanAddr,
      message: `OSC enviado → ${host}:${port} ${cleanAddr} (${safeVal})`,
    };
  }
  return {
    ok: false,
    address: cleanAddr,
    message: res.error ?? `No se pudo enviar OSC a ${host}:${port}`,
  };
}
