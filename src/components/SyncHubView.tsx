import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Headphones,
  Laptop,
  Play,
  Radio,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Users,
  Wifi,
} from 'lucide-react';
import {
  nativeAudioBridge,
  NativeLanSyncStatus,
} from '../bridge/nativeAudioBridge';
import { BAND_MEMBER_PROFILES } from '../data/livePresets';
import { MAX_CONNECTED_PCS, playbackSync, SyncPeerInfo } from '../engine/playbackSync';
import {
  AudioEngineConfig,
  BandProfileId,
  SetlistBundle,
  Song,
  StageServerStatus,
  SyncRole,
} from '../types/audio';
import { UnifiedCuesTimeline } from './UnifiedCuesTimeline';

interface SyncHubViewProps {
  bundle: SetlistBundle;
  activeSong?: Song | null;
  activeBandProfile: BandProfileId;
  backupActive: boolean;
  stageServerStatus?: StageServerStatus;
  lanSyncStatus?: NativeLanSyncStatus | null;
  onStartStageLan?: (port: number) => void;
  onUpdateConfig: (patch: Partial<AudioEngineConfig>) => void;
  onSelectBandProfile: (profileId: BandProfileId) => void;
  onOpenTeleprompter: () => void;
}

export function SyncHubView({
  bundle,
  activeSong,
  activeBandProfile,
  backupActive,
  stageServerStatus,
  lanSyncStatus,
  onStartStageLan,
  onUpdateConfig,
  onSelectBandProfile,
  onOpenTeleprompter,
}: SyncHubViewProps) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [pcName, setPcName] = useState(playbackSync.getLocalName());
  const [wsPort, setWsPort] = useState<number>(8787);
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [localLanStatus, setLocalLanStatus] = useState<NativeLanSyncStatus | null>(
    lanSyncStatus ?? null
  );
  const [, forceTick] = useState(0);

  const isTauri = nativeAudioBridge.isTauriNative();

  useEffect(() => {
    if (lanSyncStatus) setLocalLanStatus(lanSyncStatus);
  }, [lanSyncStatus]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void nativeAudioBridge.getLanSyncStatus().then((st) => {
        if (active) setLocalLanStatus(st);
      });
    };
    refresh();
    const timer = isTauri ? window.setInterval(refresh, 2500) : null;
    const unsub = playbackSync.subscribeState(() => forceTick((n) => n + 1));
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
      unsub();
    };
  }, [isTauri]);

  const code = bundle.shareCode ?? 'PULSO-LIVE';
  const syncRole: SyncRole = bundle.engineConfig.syncRole ?? 'standalone';

  // Real detected LAN IPv4 (never a hardcoded fake IP)
  const detectedIp =
    (localLanStatus?.localIp && localLanStatus.localIp !== '127.0.0.1'
      ? localLanStatus.localIp
      : undefined) ??
    (stageServerStatus?.localIp && stageServerStatus.localIp !== '127.0.0.1'
      ? stageServerStatus.localIp
      : undefined) ??
    localLanStatus?.localIp ??
    stageServerStatus?.localIp ??
    '127.0.0.1';

  const masterWsUrl = `ws://${detectedIp}:${wsPort}`;

  const nativeMasterOnline = isTauri && localLanStatus?.role === 'master';
  const nativeSlaveActive = isTauri && localLanStatus?.role === 'slave';
  const nativeSlaveConnected = nativeSlaveActive && Boolean(localLanStatus?.connected);

  const masterOnline = isTauri ? nativeMasterOnline : playbackSync.isMasterOnline();
  const receiverSearching = isTauri
    ? nativeSlaveActive && !nativeSlaveConnected
    : playbackSync.isReceiverSearching();
  const connectedMasterId = isTauri
    ? nativeSlaveConnected
      ? localLanStatus?.masterAddr ?? 'master'
      : null
    : playbackSync.getConnectedMasterId();

  const nativePeers = localLanStatus?.peers ?? [];
  const webPeers: SyncPeerInfo[] = playbackSync.getPeers();
  const discoveredMasters = playbackSync.getDiscoveredMasters();
  const wsConnected = isTauri
    ? Boolean(localLanStatus?.connected)
    : playbackSync.isWsConnected();

  const totalOnlineCount = isTauri
    ? nativeMasterOnline
      ? 1 + nativePeers.length
      : nativeSlaveConnected
        ? 2
        : 1
    : masterOnline
      ? 1 + webPeers.length
      : connectedMasterId
        ? 2
        : 1;

  // Real Stage View HTTP/SSE base URL (port 8080)
  const stageBaseUrl = stageServerStatus?.url || `http://${detectedIp}:8080`;
  const stageRunning = Boolean(stageServerStatus?.running);
  const roleLinks = [
    { role: 'singer', label: 'Cantante', desc: 'Letras grandes y sección', url: `${stageBaseUrl}/stage?role=singer` },
    { role: 'band', label: 'Banda', desc: 'Acordes, pulso y notas', url: `${stageBaseUrl}/stage?role=band` },
    { role: 'md', label: 'Director MD', desc: 'Conteo y siguiente canción', url: `${stageBaseUrl}/stage?role=md` },
  ] as const;

  const copyUrl = async (url: string, key: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore clipboard restriction inside iframe
    }
    setCopiedUrl(key);
    window.setTimeout(() => setCopiedUrl(null), 1600);
  };

  const handleSelectStandalone = () => {
    playbackSync.stopMasterOnline();
    playbackSync.stopReceiverSearch();
    if (isTauri) {
      void nativeAudioBridge.stopLanSync().then(() =>
        nativeAudioBridge.getLanSyncStatus().then(setLocalLanStatus)
      );
    }
    onUpdateConfig({ syncRole: 'standalone' });
  };

  const handleToggleMasterOnline = async () => {
    playbackSync.setLocalName(pcName);
    if (masterOnline) {
      playbackSync.stopMasterOnline();
      if (isTauri) {
        await nativeAudioBridge.stopLanSync();
        setLocalLanStatus(await nativeAudioBridge.getLanSyncStatus());
      }
    } else {
      onUpdateConfig({ syncRole: 'master' });
      playbackSync.startMasterOnline(code);
      if (isTauri) {
        try {
          const st = await nativeAudioBridge.startLanMaster(code, pcName || 'Master', wsPort);
          setLocalLanStatus(st);
        } catch (err) {
          setLocalLanStatus((prev) => ({
            role: 'off',
            roomCode: code,
            localIp: detectedIp,
            wsPort,
            tcpPort: wsPort,
            wsUrl: masterWsUrl,
            connected: false,
            connectedPeers: 0,
            peers: [],
            masterAddr: null,
            lastError: err instanceof Error ? err.message : String(err),
            ...(prev ?? {}),
          }));
        }
      }
    }
  };

  const handleToggleReceiverSearch = async () => {
    playbackSync.setLocalName(pcName);
    if (receiverSearching || connectedMasterId) {
      playbackSync.stopReceiverSearch();
      if (isTauri) {
        await nativeAudioBridge.stopLanSync();
        setLocalLanStatus(await nativeAudioBridge.getLanSyncStatus());
      }
    } else {
      onUpdateConfig({ syncRole: 'receiver' });
      const manualTarget = (bundle.engineConfig.syncWsUrl ?? '').trim();
      playbackSync.startReceiverSearch(code);
      if (manualTarget) {
        playbackSync.configureWsRelay(manualTarget);
      }
      if (isTauri) {
        try {
          const st = await nativeAudioBridge.startLanSlave(
            code,
            manualTarget || undefined,
            pcName || 'Receptora',
            wsPort
          );
          setLocalLanStatus(st);
        } catch (err) {
          setLocalLanStatus((prev) => ({
            role: 'off',
            roomCode: code,
            localIp: detectedIp,
            wsPort,
            tcpPort: wsPort,
            wsUrl: manualTarget || masterWsUrl,
            connected: false,
            connectedPeers: 0,
            peers: [],
            masterAddr: null,
            lastError: err instanceof Error ? err.message : String(err),
            ...(prev ?? {}),
          }));
        }
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 lg:px-6 py-4 max-w-[1440px] mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400">
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">
              Sincronización en Red (Hasta {MAX_CONNECTED_PCS} PCs Simultáneas)
            </h1>
            <p className="text-xs text-[#8B93A4]">
              Servidor WebSocket LAN nativo en puerto <strong className="text-white font-mono">{wsPort}</strong> · IP real detectada:{' '}
              <strong className="text-cyan-300 font-mono">{masterWsUrl}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono font-bold border ${
              masterOnline || connectedMasterId
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#9CA3AF]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            {totalOnlineCount} / {MAX_CONNECTED_PCS} PCs
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs font-mono text-sky-300">
            {code}
          </span>
        </div>
      </div>

      {/* Multi-PC Master <-> Receiver Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Role & Quick Start Actions */}
        <div className="lg:col-span-2 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Laptop className="w-4 h-4 text-cyan-400" />
              Modo de esta Computadora
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-[#8B93A4]">
                <span>Puerto WS:</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={wsPort}
                  disabled={masterOnline || Boolean(connectedMasterId)}
                  onChange={(e) => setWsPort(Math.max(1024, Math.min(65535, Number(e.target.value) || 8787)))}
                  className="w-20 h-8 px-2 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white font-mono disabled:opacity-50"
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[#8B93A4]">
                <span>Nombre PC:</span>
                <input
                  type="text"
                  value={pcName}
                  onChange={(e) => {
                    setPcName(e.target.value);
                    playbackSync.setLocalName(e.target.value);
                  }}
                  className="w-32 h-8 px-2.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white font-mono"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'standalone' as SyncRole,
                  title: 'Independiente',
                  desc: '1 PC controla audio, luces y escenas.',
                },
                {
                  id: 'master' as SyncRole,
                  title: 'MASTER (Emisor)',
                  desc: `Abre servidor ws://${detectedIp}:${wsPort} y transmite transporte y cues a hasta 3 receptoras.`,
                },
                {
                  id: 'receiver' as SyncRole,
                  title: 'RECEPTORA (Esclavo)',
                  desc: 'Silencia audio local y dispara luces, ProPresenter y OBS en sincronía.',
                },
              ]
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  if (r.id === 'standalone') {
                    handleSelectStandalone();
                  } else {
                    onUpdateConfig({ syncRole: r.id });
                  }
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  syncRole === r.id
                    ? 'bg-cyan-500/20 border-cyan-400 text-white'
                    : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#9CA3AF] hover:text-white'
                }`}
              >
                <div className="text-xs font-bold">{r.title}</div>
                <div className="text-[11px] opacity-80 mt-0.5 leading-snug">{r.desc}</div>
              </button>
            ))}
          </div>

          {/* Primary Action Buttons: Master GO ONLINE / Receiver AUTO SEARCH */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleToggleMasterOnline()}
              className={`h-12 px-4 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                masterOnline
                  ? 'bg-emerald-500 text-[#05110B] shadow-[0_0_24px_rgba(16,185,129,0.45)]'
                  : 'bg-amber-400 hover:bg-amber-300 text-[#090A0D]'
              }`}
            >
              {masterOnline ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {masterOnline
                ? `MASTER EN LÍNEA (${detectedIp}:${wsPort}) · Detener`
                : 'MASTER: Empezar / Poner en Línea'}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleReceiverSearch()}
              className={`h-12 px-4 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                connectedMasterId
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : receiverSearching
                    ? 'bg-sky-500/25 border-sky-400 text-sky-200 animate-pulse'
                    : 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-200'
              }`}
            >
              <Search className="w-4 h-4" />
              {connectedMasterId
                ? 'CONECTADA AL MASTER · Desconectar'
                : receiverSearching
                  ? 'Buscando Master (watchdog)…'
                  : 'RECEPTORA: Empezar y Buscar Master'}
            </button>
          </div>

          {localLanStatus?.lastError && (
            <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-200 font-mono">
              {localLanStatus.lastError}
            </div>
          )}

          {/* Discovered Masters List (web/BroadcastChannel fallback) */}
          {discoveredMasters.length > 0 && !masterOnline && !isTauri && (
            <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-emerald-500/30 space-y-2">
              <div className="text-[11px] font-bold text-emerald-300">
                Master(s) En Línea Detectados:
              </div>
              {discoveredMasters.map((m) => (
                <div key={m.senderId} className="flex items-center justify-between gap-2 bg-white/[0.03] px-3 py-2 rounded-lg">
                  <div className="text-xs">
                    <span className="font-bold text-white">{m.peerName}</span>
                    <span className="text-[#8B93A4] font-mono ml-2">({m.shareCode})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => playbackSync.requestJoinMaster(m.senderId, m.shareCode)}
                    className="px-3 py-1 rounded-lg bg-emerald-500 text-[#05110B] text-[11px] font-bold cursor-pointer"
                  >
                    {connectedMasterId === m.senderId ? 'Conectada' : 'Conectar'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Master IP / WebSocket URL */}
          <label className="block pt-1">
            <span className="text-[11px] font-medium text-[#8B93A4] mb-1 flex items-center justify-between">
              <span>Dirección WebSocket del Master (dejar vacío en Receptora para auto-descubrimiento UDP)</span>
              <span className={`font-mono text-[10px] ${wsConnected ? 'text-emerald-400' : 'text-[#8B93A4]'}`}>
                {wsConnected ? 'WS ACTIVO' : isTauri ? 'LISTO EN RUST' : 'VISTA WEB LOCAL'}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={bundle.engineConfig.syncWsUrl ?? ''}
                onChange={(e) => {
                  onUpdateConfig({ syncWsUrl: e.target.value });
                  if (!isTauri) playbackSync.configureWsRelay(e.target.value);
                }}
                placeholder={masterWsUrl}
                className="flex-1 h-9 px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={() => void copyUrl(masterWsUrl, 'ws-master')}
                className="h-9 px-3 rounded-xl bg-white/[0.05] border border-white/[0.1] text-[11px] font-mono text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                title="Copiar dirección WebSocket real de esta PC"
              >
                {copiedUrl === 'ws-master' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl === 'ws-master' ? 'Copiado' : 'Copiar IP'}
              </button>
            </div>
          </label>
        </div>

        {/* Live Connected PCs Roster (Max 4) */}
        <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Equipos Conectados
            </h2>
            <span className="text-[10px] font-mono text-[#8B93A4]">Heartbeat 1s</span>
          </div>

          <div className="space-y-2 flex-1">
            {/* Local PC Slot */}
            <div className="p-2.5 rounded-xl bg-[var(--bg-primary)] border border-cyan-500/30 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{pcName} (Esta PC)</div>
                <div className="text-[10px] text-cyan-300 font-mono uppercase truncate">
                  {masterOnline ? `MASTER · ${detectedIp}:${wsPort}` : `${syncRole} · ${detectedIp}`}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-bold shrink-0">
                OK
              </span>
            </div>

            {isTauri
              ? nativePeers.map((p) => (
                  <div
                    key={p.id}
                    className="p-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{p.name}</div>
                      <div className="text-[10px] text-[#8B93A4] font-mono uppercase truncate">
                        {p.role} · {p.ip} · {p.latencyMs}ms · WS
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-bold shrink-0">
                      EN LÍNEA
                    </span>
                  </div>
                ))
              : webPeers.map((p) => (
                  <div
                    key={p.peerId}
                    className="p-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{p.name}</div>
                      <div className="text-[10px] text-[#8B93A4] font-mono uppercase truncate">
                        {p.role} · {p.latencyMs}ms · {p.transport}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shrink-0 ${
                        p.status === 'online'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300 animate-pulse'
                      }`}
                    >
                      {p.status === 'online' ? 'EN LÍNEA' : 'RECONECT.'}
                    </span>
                  </div>
                ))}

            {(isTauri ? nativePeers.length : webPeers.length) === 0 && (
              <div className="p-4 rounded-xl border border-dashed border-white/[0.1] text-center text-[11px] text-[#8B93A4]">
                Puedes conectar hasta <strong>{MAX_CONNECTED_PCS} PCs</strong> simultáneamente (1 Master + 3 Receptoras).
              </div>
            )}
          </div>

          <div className="text-[10px] text-[#8B93A4] border-t border-[var(--border-subtle)] pt-2">
            Watchdog: {backupActive ? 'Respaldo activo detectado.' : 'Reconexión automática habilitada.'}
          </div>
        </div>
      </div>

      {/* Unified Cues Preview / Dry Run inside Sync Hub */}
      <UnifiedCuesTimeline
        song={activeSong ?? bundle.songs[0] ?? null}
        engineConfig={bundle.engineConfig}
        compact
      />

      {/* REAL Role-Based Teleprompter connected to Stage View HTTP/SSE Server (port 8080) */}
      <div className="p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Smartphone className="w-4 h-4 text-emerald-400" />
            Teleprompter por Rol (Stage View LAN · Puerto {stageServerStatus?.port ?? 8080})
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                stageRunning
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                  : 'bg-white/[0.04] border-white/[0.1] text-[#8B93A4]'
              }`}
            >
              {stageRunning ? 'HTTP/SSE EN LÍNEA' : 'SERVIDOR DETENIDO'}
            </span>
            {!stageRunning && onStartStageLan && (
              <button
                type="button"
                onClick={() => onStartStageLan(stageServerStatus?.port ?? 8080)}
                className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#05110B] text-[10.5px] font-bold cursor-pointer"
              >
                Encender Stage View
              </button>
            )}
            <button
              type="button"
              onClick={onOpenTeleprompter}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white text-[10.5px] font-semibold cursor-pointer"
            >
              Abrir Local
            </button>
          </div>
        </div>

        <p className="text-[11px] text-[#8B93A4]">
          Envía letras, acordes, secciones y conteo de compases en tiempo real por red local a tablets y teléfonos.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {roleLinks.map((item) => (
            <div
              key={item.role}
              className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">{item.label}</div>
                <div className="text-[10px] text-[#8B93A4]">{item.desc}</div>
                <div className="text-[10px] font-mono text-emerald-300 truncate mt-1">
                  {item.url}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void copyUrl(item.url, item.role)}
                className="p-2 rounded-xl bg-white/[0.05] border border-white/[0.1] text-[#D1D5DB] hover:text-white cursor-pointer shrink-0"
                title={`Copiar enlace para ${item.label}`}
              >
                {copiedUrl === item.role ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Band-Member Missing Rebalance */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Users className="w-4 h-4 text-purple-400" />
          Band-Member Missing (Re-balanceo con 1 Clic)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {BAND_MEMBER_PROFILES.map((profile) => {
            const active = activeBandProfile === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectBandProfile(profile.id)}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-purple-500/20 border-purple-400/60 text-white'
                    : 'bg-[var(--bg-primary)] border-[var(--border-subtle)] text-[#D1D5DB] hover:border-white/[0.16]'
                }`}
              >
                <div className="text-[11px] font-bold">{profile.shortLabel}</div>
                <div className="text-[10px] text-[#8B93A4] leading-tight mt-0.5">{profile.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Collapsed "Próximamente (v2.0)" Roadmap Section (replaces non-native mockups) */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowUpcoming((v) => !v)}
          className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-white/[0.02] cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#9CA3AF]">
            <Clock className="w-3.5 h-3.5 text-amber-400/70" />
            Próximamente (v2.0) — Integraciones en desarrollo
          </div>
          {showUpcoming ? (
            <ChevronDown className="w-4 h-4 text-[#8B93A4]" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#8B93A4]" />
          )}
        </button>

        {showUpcoming && (
          <div className="px-5 pb-4 pt-1 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-[var(--border-subtle)]">
            <div className="p-3.5 rounded-xl bg-[var(--bg-primary)]/70 border border-white/[0.06] space-y-1.5 opacity-80">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[#D1D5DB]">
                  <Headphones className="w-3.5 h-3.5 text-amber-400/70" />
                  Monitor Personal In-Ear (P16 / Aviom)
                </div>
                <span className="text-[9.5px] font-mono text-amber-300/80 px-1.5 py-0.5 rounded bg-amber-500/10">
                  v2.0
                </span>
              </div>
              <p className="text-[11px] text-[#8B93A4]">
                Integración directa con consolas hardware Behringer P16 y Aviom A-Net para mezclas personales de audífonos.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--bg-primary)]/70 border border-white/[0.06] space-y-1.5 opacity-80">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[#D1D5DB]">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400/70" />
                  Separación IA Local (Audio → Stems)
                </div>
                <span className="text-[9.5px] font-mono text-amber-300/80 px-1.5 py-0.5 rounded bg-amber-500/10">
                  v2.0
                </span>
              </div>
              <p className="text-[11px] text-[#8B93A4]">
                Separación neuronal offline de pistas individuales (voz, batería, bajo, instrumentos) a partir de una mezcla estéreo.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
