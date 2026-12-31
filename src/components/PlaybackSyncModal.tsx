import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Headphones,
  Laptop,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { BAND_MEMBER_PROFILES } from '../data/livePresets';
import { AudioEngineConfig, BandProfileId, SetlistBundle, SyncRole } from '../types/audio';

interface PlaybackSyncModalProps {
  bundle: SetlistBundle;
  activeBandProfile: BandProfileId;
  backupActive: boolean;
  onUpdateConfig: (patch: Partial<AudioEngineConfig>) => void;
  onSelectBandProfile: (profileId: BandProfileId) => void;
  onOpenTeleprompter: () => void;
  onOpenPersonalMonitor: () => void;
  onImportAiAudioFile: (file: File) => void;
  onClose: () => void;
}

export function PlaybackSyncModal({
  bundle,
  activeBandProfile,
  backupActive,
  onUpdateConfig,
  onSelectBandProfile,
  onOpenTeleprompter,
  onOpenPersonalMonitor,
  onImportAiAudioFile,
  onClose,
}: PlaybackSyncModalProps) {
  const [copiedUrl, setCopiedUrl] = useState<'monitor' | 'teleprompter' | null>(null);
  const aiInputRef = useRef<HTMLInputElement>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const code = bundle.shareCode ?? 'PULSO-LIVE';
  const syncRole: SyncRole = bundle.engineConfig.syncRole ?? 'standalone';
  const monitorUrl = `${origin}/?mode=monitor&code=${encodeURIComponent(code)}`;
  const teleprompterUrl = `${origin}/?mode=teleprompter&code=${encodeURIComponent(code)}`;

  const copyUrl = async (url: string, which: 'monitor' | 'teleprompter') => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore clipboard errors inside restricted iframe
    }
    setCopiedUrl(which);
    window.setTimeout(() => setCopiedUrl(null), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-label="Playback Sync y Herramientas Inteligentes"
    >
      <div className="w-full max-w-[660px] max-h-[90vh] flex flex-col bg-[#12151C]/95 border border-white/[0.1] rounded-2xl shadow-[0_28px_90px_rgba(0,0,0,0.8)] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
              <Radio className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Playback Sync, Monitor In-Ear y Herramientas IA
              </h2>
              <p className="text-[11px] text-[#8B93A4]">
                Sincronización local en tiempo real · Código{' '}
                <span className="font-mono text-sky-300">{code}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 0. Modo Master / Receptor entre 2 Computadoras */}
          <div className="p-3.5 rounded-2xl bg-[#0B0D11]/90 border border-cyan-500/25 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Laptop className="w-4 h-4 text-cyan-400" />
                Modo Master / Receptor (2 Computadoras en Red Local)
              </div>
              <span className="text-[10px] font-mono text-cyan-300 uppercase">
                {syncRole === 'master' ? 'EMISOR' : syncRole === 'receiver' ? 'ESCLAVO' : 'LOCAL'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'standalone',
                    title: 'Independiente',
                    desc: '1 laptop (Audio + Luces + OBS)',
                  },
                  {
                    id: 'master',
                    title: 'MASTER (Emisor de Audio y Tiempo)',
                    desc: 'Saca el sonido y envía { isPlaying, currentTime, currentSection, bpm }',
                  },
                  {
                    id: 'receiver',
                    title: 'RECEPTOR / ESCLAVO (Controlador de Show)',
                    desc: 'Silencia audio · Dispara FreeStyler DMX, ProPresenter y OBS',
                  },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onUpdateConfig({ syncRole: r.id })}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    syncRole === r.id
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-white/[0.03] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <div className="text-[11px] font-bold leading-snug">{r.title}</div>
                  <div className="text-[10px] opacity-80 mt-0.5 leading-tight">{r.desc}</div>
                </button>
              ))}
            </div>
            <label className="block">
              <span className="text-[10px] font-medium text-[#8B93A4] mb-1 block">
                URL Relay WebSocket LAN (Opcional para WiFi / Ethernet entre 2 laptops)
              </span>
              <input
                type="text"
                value={bundle.engineConfig.syncWsUrl ?? ''}
                onChange={(e) => onUpdateConfig({ syncWsUrl: e.target.value })}
                placeholder="ws://192.168.1.50:8787"
                className="w-full h-9 px-3 rounded-xl bg-[#12151C] border border-white/[0.1] text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </label>
          </div>

          {/* 1. Playback Sync + Hot-Swap Redundancy */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#0B0D11]/90 border border-white/[0.06] space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Smartphone className="w-4 h-4 text-emerald-400" />
                  Teleprompter por Rol
                </div>
                <span className="text-[10px] font-mono text-emerald-400">LIVE SYNC</span>
              </div>
              <p className="text-[11px] text-[#8B93A4]">
                Sincroniza letras, acordes transportados y notas dinámicas para Cantante, Guitarra, Teclado y Batería.
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenTeleprompter}
                  className="flex-1 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/30 cursor-pointer"
                >
                  Abrir Teleprompter
                </button>
                <button
                  type="button"
                  onClick={() => copyUrl(teleprompterUrl, 'teleprompter')}
                  className="p-2 rounded-xl bg-white/[0.05] border border-white/[0.08] text-[#D1D5DB] hover:text-white cursor-pointer"
                  title="Copiar enlace de sincronización"
                >
                  {copiedUrl === 'teleprompter' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#0B0D11]/90 border border-white/[0.06] space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Headphones className="w-4 h-4 text-amber-400" />
                  Monitor Personal In-Ear
                </div>
                <span className="text-[10px] font-mono text-amber-300">P16 / AVIOM</span>
              </div>
              <p className="text-[11px] text-[#8B93A4]">
                Cada músico mezcla su propia señal de audífonos (subir Click, bajar guitarras o mutear su instrumento) sin afectar PA.
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenPersonalMonitor}
                  className="flex-1 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-semibold hover:bg-amber-500/30 cursor-pointer"
                >
                  Abrir Mezcla In-Ear
                </button>
                <button
                  type="button"
                  onClick={() => copyUrl(monitorUrl, 'monitor')}
                  className="p-2 rounded-xl bg-white/[0.05] border border-white/[0.08] text-[#D1D5DB] hover:text-white cursor-pointer"
                  title="Copiar enlace para celular"
                >
                  {copiedUrl === 'monitor' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Hot-Swap Watchdog */}
          <div className="px-3.5 py-2.5 rounded-2xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className={`w-4 h-4 ${backupActive ? 'text-emerald-400' : 'text-sky-400'}`} />
              <div>
                <div className="text-xs font-semibold text-white">
                  Redundancia Hot-Swap (Watchdog 200 ms)
                </div>
                <div className="text-[11px] text-[#8B93A4]">
                  {backupActive
                    ? 'Dispositivo secundario sincronizado y en espera silenciosa.'
                    : 'Abre otra pestaña o laptop con el mismo enlace para respaldo automático.'}
                </div>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold ${
                backupActive
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-white/[0.06] text-[#9CA3AF]'
              }`}
            >
              {backupActive ? 'SYNC OK' : 'LISTO'}
            </span>
          </div>

          {/* 2. Band-Member Missing Smart Re-balance */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-400" />
              <h3 className="text-xs font-bold text-white">
                Band-Member Missing (Re-balanceo con 1 Clic)
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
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
                        : 'bg-[#0B0D11]/80 border-white/[0.06] text-[#D1D5DB] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="text-xs font-bold">{profile.shortLabel}</div>
                    <div className="text-[10px] text-[#8B93A4] leading-tight mt-0.5">
                      {profile.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. AI Stem Import (Local Demucs Bridge) */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-[#0B0D11] to-purple-500/10 border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 max-w-[400px]">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-white">
                  Separación IA Local (Demucs / MP3 → Stems + Click)
                </div>
                <p className="text-[11px] text-[#8B93A4] mt-0.5">
                  Carga cualquier MP3 o WAV estéreo: detectamos BPM y secciones al instante y preparamos pistas separadas (Batería, Bajo, Voces, Música, Click y Guías).
                </p>
              </div>
            </div>
            <input
              ref={aiInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.flac,.m4a,.aiff"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onImportAiAudioFile(file);
                  onClose();
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => aiInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 text-[#090A0D] text-xs font-bold hover:bg-amber-400 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar Audio IA
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
