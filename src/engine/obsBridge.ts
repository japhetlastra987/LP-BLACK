import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { ObsConfig } from '../types/audio';

export const DEFAULT_OBS_CONFIG: ObsConfig = {
  enabled: false,
  host: '127.0.0.1',
  port: 4455,
  password: '',
  autoConnect: true,
  availableScenes: [],
};

async function sha256Base64(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

/**
 * Lightweight OBS WebSocket v5 client (ws://host:port)
 * Allows scene switching (SetCurrentProgramScene) & scene discovery straight from Pulso or a Receptora laptop.
 */
class ObsWebSocketBridge {
  private ws: WebSocket | null = null;
  private connected = false;
  private listeners: Set<(connected: boolean, scenes?: string[]) => void> = new Set();
  private reqCounter = 1;

  public isConnected(): boolean {
    if (nativeAudioBridge.isTauriNative()) {
      return this.connected;
    }
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public subscribe(cb: (connected: boolean, scenes?: string[]) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(connected: boolean, scenes?: string[]) {
    this.connected = connected;
    this.listeners.forEach((cb) => cb(connected, scenes));
  }

  public disconnect() {
    if (nativeAudioBridge.isTauriNative()) {
      void nativeAudioBridge.disconnectObs();
    }
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
    this.emit(false);
  }

  public connect(config: ObsConfig): Promise<{ ok: boolean; scenes: string[]; message: string }> {
    if (nativeAudioBridge.isTauriNative()) {
      return nativeAudioBridge
        .connectObs(config.host.trim() || '127.0.0.1', config.port || 4455, config.password)
        .then((res) => {
          this.emit(res.ok, res.scenes);
          return res;
        });
    }
    return new Promise((resolve) => {
      this.disconnect();
      const url = `ws://${config.host.trim() || '127.0.0.1'}:${config.port || 4455}`;
      let settled = false;
      const done = (ok: boolean, scenes: string[], message: string) => {
        if (settled) return;
        settled = true;
        resolve({ ok, scenes, message });
      };

      const timeout = window.setTimeout(() => {
        done(false, [], `Tiempo agotado al conectar con OBS (${url})`);
      }, 2800);

      let socket: WebSocket;
      try {
        socket = new WebSocket(url, 'obswebsocket.json');
      } catch (err) {
        window.clearTimeout(timeout);
        done(false, [], err instanceof Error ? err.message : `URL inválida: ${url}`);
        return;
      }

      this.ws = socket;

      socket.onmessage = async (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          // op 0: Hello
          if (msg.op === 0) {
            const auth = msg.d?.authentication;
            const identifyPayload: Record<string, unknown> = {
              rpcVersion: 1,
            };
            if (auth && config.password) {
              const secret = await sha256Base64(config.password + auth.salt);
              identifyPayload.authentication = await sha256Base64(secret + auth.challenge);
            }
            socket.send(JSON.stringify({ op: 1, d: identifyPayload }));
          }
          // op 2: Identified
          if (msg.op === 2) {
            this.emit(true);
            socket.send(
              JSON.stringify({
                op: 6,
                d: {
                  requestType: 'GetSceneList',
                  requestId: `scenes-${this.reqCounter++}`,
                },
              })
            );
          }
          // op 7: RequestResponse
          if (msg.op === 7 && String(msg.d?.requestId ?? '').startsWith('scenes-')) {
            window.clearTimeout(timeout);
            const rawScenes: { sceneName: string }[] = msg.d?.responseData?.scenes ?? [];
            const names = rawScenes.map((s) => s.sceneName).reverse();
            this.emit(true, names);
            done(true, names, `Conectado a OBS Studio (${names.length} escenas)`);
          }
        } catch {
          // ignore malformed frame
        }
      };

      socket.onerror = () => {
        window.clearTimeout(timeout);
        this.emit(false);
        done(false, [], `No se pudo abrir ${url}. Activa WebSocket Server en OBS (Herramientas → WebSocket).`);
      };

      socket.onclose = () => {
        this.emit(false);
      };
    });
  }

  public setProgramScene(sceneName: string): boolean {
    if (!sceneName.trim()) return false;
    if (nativeAudioBridge.isTauriNative()) {
      void nativeAudioBridge.setObsScene(sceneName.trim());
      return true;
    }
    if (!this.isConnected() || !this.ws) return false;
    try {
      this.ws.send(
        JSON.stringify({
          op: 6,
          d: {
            requestType: 'SetCurrentProgramScene',
            requestId: `switch-${this.reqCounter++}`,
            requestData: { sceneName: sceneName.trim() },
          },
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  public setCurrentScene(sceneName: string): boolean {
    return this.setProgramScene(sceneName);
  }
}

export const obsBridge = new ObsWebSocketBridge();
