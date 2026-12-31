import { nativeAudioBridge } from '../bridge/nativeAudioBridge';

export interface AppUpdateCheckResult {
  status: 'up-to-date' | 'available' | 'installed' | 'unsupported' | 'error';
  version?: string;
  notes?: string;
  message: string;
}

/**
 * Safely checks, downloads, installs, and relaunches the desktop Tauri v2 app
 * using `@tauri-apps/plugin-updater` and `@tauri-apps/plugin-process`.
 * Never throws in web preview mode.
 */
export async function checkForAppUpdate(options?: {
  autoInstall?: boolean;
  onProgress?: (message: string) => void;
}): Promise<AppUpdateCheckResult> {
  if (!nativeAudioBridge.isTauriNative()) {
    return {
      status: 'unsupported',
      message: 'Las actualizaciones automáticas están disponibles en la app de escritorio instalada.',
    };
  }

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      return {
        status: 'up-to-date',
        message: 'Ya tienes la última versión de Pulso.',
      };
    }

    if (options?.autoInstall) {
      options.onProgress?.(`Descargando Pulso v${update.version}...`);
      let downloaded = 0;
      let total = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0;
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (total > 0) {
            const pct = Math.min(100, Math.round((downloaded / total) * 100));
            options.onProgress?.(`Descargando v${update.version}: ${pct}%`);
          }
        } else if (event.event === 'Finished') {
          options.onProgress?.('Instalando actualización y reiniciando...');
        }
      });

      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
      return {
        status: 'installed',
        version: update.version,
        notes: update.body ?? undefined,
        message: `Actualización v${update.version} instalada. Reiniciando...`,
      };
    }

    return {
      status: 'available',
      version: update.version,
      notes: update.body ?? undefined,
      message: `Nueva versión v${update.version} disponible.`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      status: 'error',
      message: `No se pudo comprobar actualizaciones: ${detail}`,
    };
  }
}
