import React, { useRef, useState } from 'react';
import {
  CheckSquare,
  Cloud,
  Cpu,
  Download,
  FolderTree,
  HardDrive,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  RECOMMENDED_FOLDER_STRUCTURE,
  nativeAudioBridge,
} from '../bridge/nativeAudioBridge';
import { AUDIO_INTERFACES } from '../data/defaultSetlist';
import {
  AudioEngineConfig,
  ClickSubdivision,
  DriverType,
  Song,
  StemTrack,
  TempoMapPoint,
} from '../types/audio';

interface ArchitectureViewProps {
  song: Song;
  engineConfig: AudioEngineConfig;
  totalSongs: number;
  onSelectInterface: (interfaceId: string) => void;
  onUpdateConfig: (patch: Partial<AudioEngineConfig>) => void;
  onUpdateSong: (song: Song) => void;
  onUpdateStem: (stemId: string, patch: Partial<StemTrack>) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onResetAll: () => void;
}

const DESKTOP_CHECKLIST = [
  { id: 'stack', group: 'Stack', title: 'Tauri (Rust) + React/TS o C++ con JUCE', detail: 'Un solo código base para .exe/.msi y .dmg/.app.' },
  { id: 'asio', group: 'Drivers', title: 'Windows: ASIO y WASAPI exclusivo', detail: 'Detección dinámica de Focusrite, Behringer, M-Audio, XR18.' },
  { id: 'coreaudio', group: 'Drivers', title: 'macOS: CoreAudio multicanal nativo', detail: 'Enrutamiento directo de 2/4/8/12+ salidas.' },
  { id: 'dsp', group: 'DSP', title: 'Rubber Band / SoundTouch en tiempo real', detail: 'Time-Stretching con Tempo Map y Pitch-Shifting limpio.' },
  { id: 'drive', group: 'Cloud Opcional', title: 'Google Drive API del propio usuario', detail: 'Sincronización sin pagar servidores ni suscripción.' },
  { id: 'sign', group: 'Distribución', title: 'Apple Notarization + Windows Code Signing', detail: 'Evita bloqueos Gatekeeper y SmartScreen.' },
];

export function ArchitectureView({
  song,
  engineConfig,
  totalSongs,
  onSelectInterface,
  onUpdateConfig,
  onUpdateSong,
  onExportJson,
  onImportJson,
  onResetAll,
}: ArchitectureViewProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>(['stack', 'asio', 'coreaudio']);
  const [tmBar, setTmBar] = useState(17);
  const [tmBpm, setTmBpm] = useState(song.bpm + 4);
  const [tmLabel, setTmLabel] = useState('Subida Coro');
  const [driveStatus, setDriveStatus] = useState<string | null>(null);

  const toggleCheck = (id: string) =>
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const oneWayLatencyMs = (engineConfig.bufferSize / engineConfig.sampleRate) * 1000;
  const roundTripLatencyMs =
    oneWayLatencyMs * 2 + (engineConfig.driver === 'Web Audio (Navegador)' ? 8.5 : 1.4);

  const handleAddTempoPoint = (e: React.FormEvent) => {
    e.preventDefault();
    const pt: TempoMapPoint = {
      id: `tm-${Date.now()}`,
      bar: Math.max(1, Math.min(song.totalBars, tmBar)),
      bpm: Math.max(50, Math.min(220, tmBpm)),
      label: tmLabel.trim() || `Cambio c.${tmBar}`,
    };
    const nextMap = [...(song.tempoMap ?? []), pt].sort((a, b) => a.bar - b.bar);
    onUpdateSong({ ...song, tempoMap: nextMap });
    void nativeAudioBridge.setTempoMap(song.id, nextMap);
  };

  const handleRemoveTempoPoint = (id: string) => {
    const nextMap = (song.tempoMap ?? []).filter((t) => t.id !== id);
    onUpdateSong({ ...song, tempoMap: nextMap });
    void nativeAudioBridge.setTempoMap(song.id, nextMap);
  };

  const handleDriveTest = async () => {
    const res = await nativeAudioBridge.requestGoogleDriveSync('Mis Multitracks');
    setDriveStatus(res.message);
  };

  return (
    <div className="flex flex-col gap-4 h-full overflow-y-auto pr-0.5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Audio Engine, Dynamic 2/4/8/12-ch Profiles & Variable Tempo Map */}
        <section className="xl:col-span-7 flex flex-col gap-4">
          <div className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-5 space-y-4 shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center shrink-0">
                <Cpu className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white">
                  Interfaz de Audio, Metrónomo y Puente Nativo
                </h1>
                <p className="text-xs text-[#8B93A4]">
                  Host detectado:{' '}
                  <span className="font-mono text-amber-400">
                    {nativeAudioBridge.getRuntimeHost()}
                  </span>{' '}
                  · Comandos IPC listos para Tauri (Rust) o JUCE (C++)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {AUDIO_INTERFACES.map((iface) => {
                const selected = engineConfig.interfaceId === iface.id;
                return (
                  <button
                    key={iface.id}
                    type="button"
                    onClick={() => onSelectInterface(iface.id)}
                    className={`p-3 rounded-xl border text-left transition-all duration-200 cursor-pointer ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400/60 text-white shadow-[0_0_18px_rgba(245,158,11,0.16)]'
                        : 'bg-[#0B0D11]/80 border-white/[0.06] text-[#D1D5DB] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="text-xs font-bold font-mono text-amber-400">
                      {iface.channelCount} canales
                    </div>
                    <div className="text-xs font-semibold mt-0.5 truncate">
                      {iface.name.split(' (')[0]}
                    </div>
                    <div className="text-[10px] text-[#8B93A4] mt-0.5 truncate">
                      {iface.driver}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/[0.06]">
              <label className="text-xs text-[#9CA3AF]">
                Driver
                <select
                  value={engineConfig.driver}
                  onChange={(e) => onUpdateConfig({ driver: e.target.value as DriverType })}
                  className="mt-1 w-full px-2.5 py-2 text-xs rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
                >
                  <option value="ASIO">Windows · ASIO</option>
                  <option value="WASAPI Exclusivo">Windows · WASAPI</option>
                  <option value="CoreAudio">macOS · CoreAudio</option>
                  <option value="Web Audio (Navegador)">Web Audio</option>
                </select>
              </label>

              <label className="text-xs text-[#9CA3AF]">
                Frecuencia
                <select
                  value={engineConfig.sampleRate}
                  onChange={(e) =>
                    onUpdateConfig({ sampleRate: Number(e.target.value) as 44100 | 48000 })
                  }
                  className="mt-1 w-full px-2.5 py-2 text-xs font-mono rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
                >
                  <option value={44100}>44.1 kHz</option>
                  <option value={48000}>48.0 kHz</option>
                </select>
              </label>

              <label className="text-xs text-[#9CA3AF]">
                Búfer ({roundTripLatencyMs.toFixed(1)} ms ida/vuelta)
                <select
                  value={engineConfig.bufferSize}
                  onChange={(e) =>
                    onUpdateConfig({
                      bufferSize: Number(e.target.value) as 64 | 128 | 256 | 512 | 1024,
                    })
                  }
                  className="mt-1 w-full px-2.5 py-2 text-xs font-mono rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
                >
                  <option value={64}>64 samples</option>
                  <option value={128}>128 samples</option>
                  <option value={256}>256 samples</option>
                  <option value={512}>512 samples</option>
                  <option value={1024}>1024 samples</option>
                </select>
              </label>
            </div>

            {/* Configurable Internal Metronome & Global Routing */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-white/[0.06] items-center">
              <div>
                <div className="text-[11px] text-[#9CA3AF] mb-1">Subdivisión del clic</div>
                <div className="flex items-center p-0.5 rounded-xl bg-[#0B0D11]/90 border border-white/[0.08]">
                  {(['1/4', '1/8', '1/16'] as ClickSubdivision[]).map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => onUpdateConfig({ clickSubdivision: sub })}
                      className={`flex-1 py-1.5 text-xs font-mono font-bold rounded-lg transition-all duration-200 cursor-pointer ${
                        engineConfig.clickSubdivision === sub
                          ? 'bg-amber-500 text-[#090A0D]'
                          : 'text-[#8B93A4] hover:text-white'
                      }`}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#0B0D11]/80 border border-white/[0.06] text-xs text-[#E5E7EB] cursor-pointer mt-4 sm:mt-0">
                <span>Acento en tiempo 1</span>
                <input
                  type="checkbox"
                  checked={engineConfig.clickAccentEnabled}
                  onChange={(e) => onUpdateConfig({ clickAccentEnabled: e.target.checked })}
                  className="accent-amber-500 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#0B0D11]/80 border border-white/[0.06] text-xs text-[#E5E7EB] cursor-pointer mt-4 sm:mt-0">
                <span>Enrutamiento global</span>
                <input
                  type="checkbox"
                  checked={engineConfig.globalRoutingEnabled}
                  onChange={(e) => onUpdateConfig({ globalRoutingEnabled: e.target.checked })}
                  className="accent-amber-500 w-4 h-4"
                />
              </label>
            </div>
          </div>

          {/* Variable Tempo Map Editor */}
          <div className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-5 space-y-3 shadow-[0_12px_36px_rgba(0,0,0,0.3)]">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Mapa de Tempo Variable · {song.title}
                </h2>
                <p className="text-xs text-[#8B93A4]">
                  Define cambios automáticos de BPM dentro de la misma canción (se reflejan en la onda)
                </p>
              </div>
              <span className="text-xs font-mono text-[#8B93A4]">
                {(song.tempoMap ?? []).length} puntos
              </span>
            </div>

            <div className="space-y-1.5">
              {(song.tempoMap ?? []).map((tm) => (
                <div
                  key={tm.id}
                  className="px-3 py-2 rounded bg-[#0C0E13] border border-[#222731] flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-amber-400">c.{tm.bar}</span>
                    <span className="font-mono text-white font-semibold">{tm.bpm} BPM</span>
                    <span className="text-[#9CA3AF]">{tm.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveTempoPoint(tm.id)}
                    className="p-1 text-[#6B7280] hover:text-red-400"
                    aria-label="Eliminar cambio de tempo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddTempoPoint} className="grid grid-cols-4 gap-2 pt-2">
              <input
                type="number"
                min={1}
                max={song.totalBars}
                value={tmBar}
                onChange={(e) => setTmBar(Number(e.target.value))}
                placeholder="Compás"
                className="px-2 py-1.5 text-xs font-mono rounded bg-[#0C0E13] border border-[#2B313E] text-white"
              />
              <input
                type="number"
                min={50}
                max={220}
                value={tmBpm}
                onChange={(e) => setTmBpm(Number(e.target.value))}
                placeholder="BPM"
                className="px-2 py-1.5 text-xs font-mono rounded bg-[#0C0E13] border border-[#2B313E] text-white"
              />
              <input
                type="text"
                value={tmLabel}
                onChange={(e) => setTmLabel(e.target.value)}
                placeholder="Etiqueta"
                className="px-2 py-1.5 text-xs rounded bg-[#0C0E13] border border-[#2B313E] text-white"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold rounded bg-amber-500 text-[#090A0D] hover:bg-amber-400"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar
              </button>
            </form>
          </div>

          {/* Recommended Native Project Folder Structure */}
          <div className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-5 space-y-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.3)]">
            <div className="flex items-center gap-2">
              <FolderTree className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-bold text-white">
                Estructura completa recomendada (Tauri + Rust + React)
              </h2>
            </div>
            <pre className="p-3.5 rounded bg-[#0A0C10] border border-[#222731] font-mono text-[11px] leading-relaxed text-[#D1D5DB] overflow-x-auto">
              {RECOMMENDED_FOLDER_STRUCTURE}
            </pre>
          </div>
        </section>

        {/* Right: Offline Storage, Optional Google Drive Sync, Bridge IPC Log & Checklist */}
        <section className="xl:col-span-5 flex flex-col gap-4">
          <div className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-5 space-y-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.3)]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded bg-[#181B23] border border-[#2B313E] flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  Almacenamiento local offline y Google Drive
                </h2>
                <p className="text-xs text-[#8B93A4]">
                  {totalSongs} canciones guardadas localmente sin servidores de pago
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onExportJson}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded bg-amber-500 text-[#090A0D] hover:bg-amber-400"
              >
                <Download className="w-4 h-4" />
                Exportar JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportJson(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded bg-[#181B23] border border-[#2B313E] text-white hover:bg-[#242A36]"
              >
                <Upload className="w-4 h-4" />
                Importar JSON
              </button>
            </div>

            <button
              type="button"
              onClick={handleDriveTest}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded bg-[#141926] border border-sky-500/40 text-sky-300 hover:bg-sky-500/15"
            >
              <Cloud className="w-4 h-4" />
              Probar puente opcional Google Drive (OAuth usuario)
            </button>
            {driveStatus && (
              <p className="text-[11px] text-[#9CA3AF] bg-[#0C0E13] border border-[#222731] rounded p-2.5">
                {driveStatus}
              </p>
            )}

            <button
              type="button"
              onClick={onResetAll}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#2B313E] text-[#9CA3AF] hover:text-red-300 hover:border-red-500/40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar datos de ejemplo
            </button>
          </div>

          {/* Native IPC Command Bridge Log */}
          <div className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-5 space-y-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.3)]">
            <h2 className="text-sm font-bold text-white">
              Comandos puente nativos enviados (IPC)
            </h2>
            {nativeAudioBridge.logs.length === 0 ? (
              <p className="text-xs text-[#6B7280]">
                Cambia la interfaz, ruteo, BPM o dispara Fade Out para inspeccionar las llamadas al motor nativo.
              </p>
            ) : (
              <ul className="space-y-1.5 font-mono text-[10px] max-h-[150px] overflow-y-auto">
                {nativeAudioBridge.logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="p-2 rounded bg-[#0C0E13] border border-[#1E232D] text-[#D1D5DB] truncate"
                  >
                    <span className="text-[#6B7280]">[{entry.timestamp}]</span>{' '}
                    <span className="text-amber-400 font-semibold">{entry.command}</span>{' '}
                    <span className="text-[#9CA3AF]">{entry.payloadSummary}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Compilation Checklist */}
          <div className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-5 flex-1 space-y-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.3)]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">Checklist nativo</h2>
              </div>
              <span className="text-xs font-mono text-[#8B93A4]">
                {checkedIds.length}/{DESKTOP_CHECKLIST.length}
              </span>
            </div>
            <ul className="space-y-1.5">
              {DESKTOP_CHECKLIST.map((item) => {
                const done = checkedIds.includes(item.id);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => toggleCheck(item.id)}
                      className={`w-full text-left p-2.5 rounded border flex items-start gap-2 transition-colors ${
                        done
                          ? 'bg-emerald-500/10 border-emerald-500/35'
                          : 'bg-[#0C0E13] border-[#222731]'
                      }`}
                    >
                      {done ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-[#6B7280] shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="text-xs font-semibold text-white">{item.title}</div>
                        <div className="text-[11px] text-[#8B93A4]">{item.detail}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
