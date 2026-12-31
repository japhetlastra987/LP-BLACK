import React, { useRef } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderSearch,
  Globe,
  HardDrive,
  Layers,
  MemoryStick,
  Plus,
  RotateCcw,
  Sliders,
  Split,
  Wand2,
  X,
} from 'lucide-react';
import {
  BUS_GROUP_META,
  buildOutputBuses,
  resolveOutputBus,
} from '../data/defaultSetlist';
import { EngineTickSnapshot } from '../engine/audioEngine';
import { faderPosToGain, gainToDbString, gainToFaderPos } from '../engine/storage';
import {
  AudioEngineConfig,
  BusGroupId,
  GuideLanguage,
  MixerBusState,
  OutputBusId,
  Song,
  StemTrack,
} from '../types/audio';
import { VuMeter } from './VuMeter';

interface MixerViewProps {
  song: Song;
  buses: MixerBusState[];
  snapshot: EngineTickSnapshot;
  engineConfig: AudioEngineConfig;
  loadingStemId: string | null;
  uploadError: string | null;
  onUpdateBus: (busId: BusGroupId, patch: Partial<MixerBusState>) => void;
  onUpdateStem: (stemId: string, patch: Partial<StemTrack>) => void;
  onUpdateConfig: (patch: Partial<AudioEngineConfig>) => void;
  onSmartRouting: () => void;
  onToggleAutoPan: () => void;
  onLoadStemFile: (stemId: string, file: File) => void;
  missingStemIds?: Record<string, string>;
  onRelocateStem?: (stemId: string) => void;
  onAddStemChannel?: (file: File) => void;
  onRemoveStemChannel?: (stemId: string) => void;
  onResetClips: () => void;
  onClearAllSoloMute: () => void;
  onOpenBusGroups?: () => void;
  onOpenEq?: (targetId: 'master' | string) => void;
}

export function MixerView({
  song,
  buses,
  snapshot,
  engineConfig,
  loadingStemId,
  uploadError,
  onUpdateBus,
  onUpdateStem,
  onUpdateConfig,
  onSmartRouting,
  onToggleAutoPan,
  onLoadStemFile,
  missingStemIds,
  onRelocateStem,
  onAddStemChannel,
  onRemoveStemChannel,
  onResetClips,
  onClearAllSoloMute,
  onOpenBusGroups,
  onOpenEq,
}: MixerViewProps) {
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const addChannelInputRef = useRef<HTMLInputElement | null>(null);
  const outputBuses = buildOutputBuses(engineConfig.outputChannelCount);
  const anyStemSolo = song.stems.some((s) => s.solo);
  const anyBusSolo = buses.some((b) => b.solo);
  const anyMutedOrSolo =
    anyStemSolo || anyBusSolo || song.stems.some((s) => s.muted) || buses.some((b) => b.muted);

  const handleFileChange = (stemId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onLoadStemFile(stemId, file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-4 h-full overflow-y-auto pr-0.5">
      {/* Studio Mixer Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-panel)] backdrop-blur-md border border-[var(--border-subtle)] rounded-2xl px-5 py-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.35)] transition-colors duration-200">
        <div>
          <h1 className="text-base font-bold text-white">
            Mezclador de Buses · {song.title}
          </h1>
          <p className="text-xs text-[#8B93A4]">
            Agrupa, expande y rutea stems en{' '}
            <span className="font-mono text-[#E5E7EB]">
              {engineConfig.outputChannelCount} salidas
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Guide Language Switcher */}
          <div className="flex items-center p-0.5 rounded-full bg-white/[0.04] border border-white/[0.08]">
            {(['es', 'en'] as GuideLanguage[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => onUpdateConfig({ guideLanguage: lang })}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-full uppercase transition-all cursor-pointer ${
                  engineConfig.guideLanguage === lang
                    ? 'bg-rose-500 text-white shadow'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Guía {lang}
              </button>
            ))}
          </div>

          {/* Global Routing Lock */}
          <button
            type="button"
            onClick={() =>
              onUpdateConfig({ globalRoutingEnabled: !engineConfig.globalRoutingEnabled })
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition-all cursor-pointer ${
              engineConfig.globalRoutingEnabled
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            Ruteo Global
          </button>

          {/* SmartRouting™ */}
          <button
            type="button"
            onClick={onSmartRouting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 transition-all cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            SmartRouting
          </button>

          {/* Auto Pan (2 Output Mode) */}
          <button
            type="button"
            onClick={onToggleAutoPan}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border transition-all cursor-pointer ${
              engineConfig.autoPanEnabled
                ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                : 'bg-white/[0.04] border-white/[0.08] text-[#D1D5DB] hover:bg-white/[0.08]'
            }`}
          >
            <Split className="w-3.5 h-3.5" />
            Auto Pan L/R
          </button>

          {onOpenBusGroups && (
            <button
              type="button"
              onClick={onOpenBusGroups}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-white/[0.06] border border-white/[0.1] text-white hover:bg-white/[0.12] transition-all cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              Agrupaciones
            </button>
          )}

          {onOpenEq && (
            <button
              type="button"
              onClick={() => onOpenEq('master')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-200 hover:bg-sky-500/30 transition-all cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              EQ 6 Bandas
            </button>
          )}

          {anyMutedOrSolo && (
            <button
              type="button"
              onClick={onClearAllSoloMute}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-full bg-white/[0.04] border border-white/[0.08] text-[#E5E7EB] hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpiar M/S
            </button>
          )}
        </div>
      </div>

      {uploadError && (
        <div className="px-4 py-2.5 text-xs rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200">
          {uploadError}
        </div>
      )}

      {/* Expandable Buses Console */}
      <section className="bg-[var(--bg-panel)] backdrop-blur-md border border-[var(--border-subtle)] rounded-none p-3 overflow-x-auto shadow-[0_16px_48px_rgba(0,0,0,0.45)] transition-colors duration-200">
        <div className="flex gap-2.5 min-w-max items-stretch">
          {/* Dashed + Agregar canal Dropzone */}
          {onAddStemChannel && (
            <>
              <input
                ref={addChannelInputRef}
                type="file"
                accept=".alac,.flac,.aiff,.aif,.wav,.mp3,.aac,.m4a,.ogg,.oga,.wma,audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onAddStemChannel(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => addChannelInputRef.current?.click()}
                className="w-[116px] shrink-0 flex flex-col items-center justify-center gap-2 border border-dashed border-white/[0.18] hover:border-cyan-400/60 bg-white/[0.015] hover:bg-cyan-500/[0.04] rounded-none p-3 text-center transition-colors cursor-pointer group"
                title="Agregar un nuevo canal de audio individual al multitrack"
              >
                <span className="w-9 h-9 rounded-full bg-white/[0.06] border border-white/[0.12] group-hover:border-cyan-400/50 flex items-center justify-center text-[#9CA3AF] group-hover:text-cyan-300 transition-colors">
                  <Plus className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-[#D1D5DB] group-hover:text-white leading-tight">
                  Agregar canal
                </span>
                <span className="text-[8.5px] font-mono tracking-wider text-[#6B7280] leading-relaxed">
                  MP3 · WAV
                  <br />
                  AIFF · M4A
                </span>
              </button>
            </>
          )}

          {buses.map((bus) => {
            const meta = BUS_GROUP_META[bus.id];
            const busStems = song.stems.filter((s) => s.busGroupId === bus.id);
            if (busStems.length === 0) return null;
            const busAudible = anyBusSolo ? bus.solo : !bus.muted;

            return (
              <div
                key={bus.id}
                className="flex gap-2 p-2 rounded-none bg-[var(--bg-primary)] border border-[var(--border-subtle)] transition-all duration-200 ease-out"
              >
                {/* Bus Master Strip */}
                <div
                  style={
                    {
                      '--fader-glow': `${bus.color}66`,
                      '--fader-track-tint': `${bus.color}55`,
                    } as React.CSSProperties
                  }
                  className="w-[144px] shrink-0 flex flex-col bg-[var(--bg-raised)] border border-[var(--border-subtle)] rounded-none overflow-hidden transition-colors duration-200"
                >
                  <div
                    className="h-1.5 w-full"
                    style={{ backgroundColor: busAudible ? bus.color : '#374151' }}
                  />
                  <div className="p-2.5 border-b border-white/[0.06]">
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="text-[11px] font-bold text-white leading-tight break-words">
                        {meta.label}
                      </span>
                      <span className="text-[10px] font-mono text-[#8B93A4] shrink-0">
                        {busStems.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateBus(bus.id, { expanded: !bus.expanded })}
                      className="mt-1.5 w-full py-1 px-2 rounded-[2px] bg-white/[0.04] hover:bg-white/[0.09] text-[10px] font-medium text-[#D1D5DB] flex items-center justify-center gap-1 transition-all cursor-pointer"
                    >
                      {bus.expanded ? (
                        <>
                          <ChevronDown className="w-3 h-3" />
                          Colapsar
                        </>
                      ) : (
                        <>
                          <ChevronRight className="w-3 h-3" />
                          Expandir
                        </>
                      )}
                    </button>
                  </div>

                  {/* Group Mute / Solo */}
                  <div className="grid grid-cols-2 gap-1.5 p-2 border-b border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => onUpdateBus(bus.id, { muted: !bus.muted })}
                      className={`h-7 text-xs font-bold rounded-[2px] border transition-all cursor-pointer ${
                        bus.muted
                          ? 'bg-rose-400 border-rose-300 text-[#090A0D] shadow-[0_0_12px_rgba(251,113,133,0.4)]'
                          : 'bg-white/[0.04] border-white/[0.07] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateBus(bus.id, { solo: !bus.solo })}
                      className={`h-7 text-xs font-bold rounded-[2px] border transition-all cursor-pointer ${
                        bus.solo
                          ? 'bg-amber-400 border-amber-300 text-[#090A0D] shadow-[0_0_12px_rgba(251,191,36,0.4)]'
                          : 'bg-white/[0.04] border-white/[0.07] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      S
                    </button>
                  </div>

                  <div className="flex items-stretch justify-center gap-2 px-2 py-3 flex-1 min-h-[192px]">
                    <div className="flex items-center justify-center relative">
                      <input
                        type="range"
                        min={0}
                        max={1000}
                        step={1}
                        value={gainToFaderPos(bus.volume)}
                        onChange={(e) =>
                          onUpdateBus(bus.id, { volume: faderPosToGain(parseFloat(e.target.value)) })
                        }
                        title={`Ganancia bus: ${gainToDbString(bus.volume)} (0.0 dB = unidad)`}
                        aria-label={`Volumen bus ${meta.label}`}
                        className="stage-fader-vertical"
                      />
                    </div>
                    <VuMeter
                      orientation="vertical"
                      styleMode={engineConfig.meterStyle ?? 'led-segmented'}
                      reading={snapshot.busMeters[bus.id]}
                      dualChannel
                      showScale
                      showClipLabel
                      onResetClip={onResetClips}
                      className="w-11"
                    />
                  </div>

                  <div className="py-1.5 text-center border-t border-white/[0.06] font-mono text-[11px] font-semibold tabular-nums text-white bg-black/20">
                    {gainToDbString(bus.volume)}
                  </div>
                </div>

                {/* Expanded Individual Stem Channels */}
                {bus.expanded &&
                  busStems.map((stem) => {
                    const resolvedBus = resolveOutputBus(
                      stem.outputBusId,
                      engineConfig.outputChannelCount
                    );
                    const meter = snapshot.meters[stem.id];
                    const langMuted =
                      stem.role === 'guide' &&
                      stem.language &&
                      stem.language !== 'all' &&
                      stem.language !== engineConfig.guideLanguage;
                    const isAudible =
                      busAudible && !langMuted && (anyStemSolo ? stem.solo : !stem.muted);
                    const panLabel =
                      Math.abs(stem.pan) < 0.04
                        ? 'C'
                        : stem.pan < 0
                          ? `${Math.round(Math.abs(stem.pan) * 100)}L`
                          : `${Math.round(stem.pan * 100)}R`;

                    const stemColor = stem.customColor ?? stem.color;
                    const missingPath = missingStemIds?.[stem.id];
                    return (
                      <div
                        key={stem.id}
                        style={
                          {
                            '--fader-glow': `${stemColor}55`,
                            '--fader-track-tint': `${stemColor}44`,
                          } as React.CSSProperties
                        }
                        className={`w-[148px] shrink-0 flex flex-col bg-[#11151E] border ${
                          missingPath
                            ? 'border-amber-400/80 shadow-[0_0_14px_rgba(245,158,11,0.28)]'
                            : stem.muted
                              ? 'border-rose-400/40'
                              : 'border-white/[0.06]'
                        } rounded-none overflow-hidden transition-all duration-200 ${
                          langMuted ? 'opacity-45' : ''
                        }`}
                      >
                        <div
                          className="h-1 w-full"
                          style={{ backgroundColor: missingPath ? '#F59E0B' : isAudible ? stemColor : '#374151' }}
                        />
                        {missingPath && (
                          <div className="px-2 py-1.5 bg-amber-500/15 border-b border-amber-400/45 space-y-1">
                            <div
                              className="flex items-center gap-1 text-[9px] font-bold text-amber-200"
                              title={`Archivo no encontrado: ${missingPath}`}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400" />
                              <span>Archivo movido</span>
                            </div>
                            {onRelocateStem && (
                              <button
                                type="button"
                                onClick={() => onRelocateStem(stem.id)}
                                className="w-full py-1 px-1.5 rounded-[2px] bg-amber-400 hover:bg-amber-300 text-[#090A0D] text-[9px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                              >
                                <FolderSearch className="w-3 h-3" />
                                Relocalizar archivo
                              </button>
                            )}
                          </div>
                        )}
                        <div className="p-2 border-b border-white/[0.05]">
                          <div className="flex items-start justify-between gap-1.5 min-h-[28px]">
                            <div
                              className="text-[11px] font-semibold text-white leading-tight break-words"
                              title={stem.name}
                            >
                              {stem.name}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <input
                                type="color"
                                value={stemColor}
                                onChange={(e) =>
                                  onUpdateStem(stem.id, { customColor: e.target.value })
                                }
                                className="w-3 h-3 rounded-none bg-transparent border-0 p-0 cursor-pointer shrink-0"
                                title="Color personalizado del canal"
                              />
                              {onRemoveStemChannel && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveStemChannel(stem.id)}
                                  className="text-[#6B7280] hover:text-rose-400 transition-colors cursor-pointer"
                                  title="Eliminar canal"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          {stem.role === 'click' && (
                            <div
                              className="mt-1 px-1 py-0.5 rounded-[2px] bg-white/[0.04] border border-white/[0.08] text-[9px] font-mono text-center text-[#9CA3AF] select-none cursor-default"
                              title="Tempo y compás (solo lectura · se editan desde la barra superior)"
                            >
                              {song.bpm} BPM · {song.timeSignatureNumerator}/{song.timeSignatureDenominator}
                            </div>
                          )}
                          <select
                            value={resolvedBus.id}
                            onChange={(e) =>
                              onUpdateStem(stem.id, {
                                outputBusId: e.target.value as OutputBusId,
                              })
                            }
                            className={`mt-1.5 w-full px-1 py-0.5 text-[10px] font-mono font-semibold text-center rounded-[2px] border cursor-pointer ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
                          >
                            {outputBuses.map((ob) => (
                              <option
                                key={ob.id}
                                value={ob.id}
                                className="bg-[#13161F] text-white"
                              >
                                {ob.shortLabel}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="px-2 py-1.5 border-b border-white/[0.05]">
                          <div className="flex justify-between text-[9px] font-mono text-[#8B93A4] mb-1">
                            <span>Pan</span>
                            <span className="text-[#E5E7EB] tabular-nums">{panLabel}</span>
                          </div>
                          <input
                            type="range"
                            min={-1}
                            max={1}
                            step={0.05}
                            value={stem.pan}
                            onChange={(e) =>
                              onUpdateStem(stem.id, { pan: parseFloat(e.target.value) })
                            }
                            className="stage-fader w-full"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-1 p-1.5 border-b border-white/[0.05]">
                          <button
                            type="button"
                            onClick={() => onUpdateStem(stem.id, { muted: !stem.muted })}
                            className={`h-6 text-[10px] font-bold rounded-[2px] border transition-all cursor-pointer ${
                              stem.muted
                                ? 'bg-rose-400 border-rose-300 text-[#090A0D]'
                                : 'bg-white/[0.04] border-white/[0.06] text-[#9CA3AF] hover:text-white'
                            }`}
                          >
                            M
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateStem(stem.id, { solo: !stem.solo })}
                            className={`h-6 text-[10px] font-bold rounded-[2px] border transition-all cursor-pointer ${
                              stem.solo
                                ? 'bg-amber-400 border-amber-300 text-[#090A0D]'
                                : 'bg-white/[0.04] border-white/[0.06] text-[#9CA3AF] hover:text-white'
                            }`}
                          >
                            S
                          </button>
                        </div>

                        <div className="flex items-stretch justify-center gap-2 px-1.5 py-2.5 flex-1 min-h-[168px]">
                          <input
                            type="range"
                            min={0}
                            max={1000}
                            step={1}
                            value={gainToFaderPos(stem.volume)}
                            onChange={(e) =>
                              onUpdateStem(stem.id, { volume: faderPosToGain(parseFloat(e.target.value)) })
                            }
                            title={`Ganancia: ${gainToDbString(stem.volume)} (0.0 dB = unidad)`}
                            className="stage-fader-vertical !h-[156px]"
                          />
                          <VuMeter
                            orientation="vertical"
                            styleMode={engineConfig.meterStyle ?? 'led-segmented'}
                            reading={meter}
                            dualChannel
                            showScale
                            showClipLabel
                            onResetClip={onResetClips}
                            className="w-11"
                          />
                        </div>

                        <div className="px-1.5 py-1.5 border-t border-white/[0.05] space-y-1">
                          <div className="text-center font-mono text-[10px] tabular-nums text-[#D1D5DB]">
                            {gainToDbString(stem.volume)}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStem(stem.id, {
                                  memoryMode: stem.memoryMode === 'ram' ? 'streaming' : 'ram',
                                })
                              }
                              className="px-1.5 py-1 rounded-[2px] bg-white/[0.04] text-[9px] font-mono text-[#9CA3AF] hover:text-white flex items-center gap-0.5 cursor-pointer"
                              title="Cambiar modo RAM / Streaming SSD"
                            >
                              {stem.memoryMode === 'ram' ? (
                                <MemoryStick className="w-2.5 h-2.5 text-emerald-400" />
                              ) : (
                                <HardDrive className="w-2.5 h-2.5 text-sky-400" />
                              )}
                              {stem.memoryMode === 'ram' ? 'RAM' : 'SSD'}
                            </button>

                            <input
                              ref={(el) => {
                                fileInputsRef.current[stem.id] = el;
                              }}
                              type="file"
                              accept=".wav,.aiff,.aif,.mp3,.flac,.m4a,audio/*"
                              onChange={(e) => handleFileChange(stem.id, e)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => fileInputsRef.current[stem.id]?.click()}
                              disabled={loadingStemId === stem.id}
                              className="flex-1 py-1 px-1 text-[9px] font-medium rounded-[2px] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] inline-flex items-center justify-center gap-0.5 cursor-pointer"
                            >
                              <FolderOpen className="w-2.5 h-2.5" />
                              {loadingStemId === stem.id ? '...' : 'Audio'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
