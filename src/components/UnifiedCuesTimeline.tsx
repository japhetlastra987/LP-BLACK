import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Lightbulb,
  MonitorPlay,
  Play,
  Square,
  Video,
} from 'lucide-react';
import {
  DEFAULT_FREESTYLER_CONFIG,
  sendFreeStylerAction,
} from '../engine/freestylerBridge';
import { obsBridge } from '../engine/obsBridge';
import {
  DEFAULT_PROPRESENTER_CONFIG,
  propresenterBridge,
} from '../engine/propresenterBridge';
import { DEFAULT_QLC_CONFIG, sendQlcSceneCue } from '../engine/qlcBridge';
import {
  AudioEngineConfig,
  SectionDmxAction,
  SlideCueAction,
  Song,
} from '../types/audio';

interface UnifiedCueRow {
  id: string;
  bar: number;
  label: string;
  color: string;
  dmx?: SectionDmxAction;
  slide?: { action: SlideCueAction; slideIndex: number; playlistIndex?: number; label?: string };
  obsScene?: string;
  oscAddress?: string;
  oscValue?: number;
}

interface UnifiedCuesTimelineProps {
  song: Song | null;
  engineConfig: AudioEngineConfig;
  selectedOutputId?: string | null;
  compact?: boolean;
  onLogEvent?: (msg: string) => void;
}

function formatDmxLabel(dmx?: SectionDmxAction): string | null {
  if (!dmx) return null;
  if (dmx.targetType === 'blackout') return 'Blackout';
  if (dmx.targetType === 'release_all') return 'Release All';
  if (dmx.targetType === 'override') return `Override #${dmx.index}`;
  return `Cue #${dmx.index}`;
}

function formatSlideLabel(
  slide?: { action: SlideCueAction; slideIndex: number; label?: string }
): string | null {
  if (!slide) return null;
  if (slide.action === 'clear') return 'Clear';
  if (slide.action === 'next') return 'Next Slide';
  return slide.label || `Slide #${slide.slideIndex}`;
}

export function UnifiedCuesTimeline({
  song,
  engineConfig,
  selectedOutputId = null,
  compact = false,
  onLogEvent,
}: UnifiedCuesTimelineProps) {
  const [dryRunActive, setDryRunActive] = useState(false);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [testedIds, setTestedIds] = useState<Set<string>>(new Set());
  const [lastStatus, setLastStatus] = useState<string | null>(null);
  const dryRunTimerRef = useRef<number | null>(null);
  const dryRunIndexRef = useRef(0);

  const rows = useMemo<UnifiedCueRow[]>(() => {
    if (!song) return [];
    const byBar = new Map<number, UnifiedCueRow>();

    for (const sec of song.sections) {
      const secQlc = sec.qlcSceneAddress?.trim() || sec.oscAddress?.trim() || undefined;
      if (!sec.dmxAction && !sec.slideCue && !sec.obsScene && !secQlc) continue;
      byBar.set(sec.startBar, {
        id: `sec-${sec.id}`,
        bar: sec.startBar,
        label: sec.label,
        color: sec.color,
        dmx: sec.dmxAction,
        slide: sec.slideCue,
        obsScene: sec.obsScene,
        oscAddress: secQlc,
        oscValue: sec.oscValue,
      });
    }

    for (const sc of song.slideCues ?? []) {
      const existing = byBar.get(sc.bar);
      if (existing) {
        if (!existing.slide) {
          existing.slide = {
            action: sc.action,
            slideIndex: sc.slideIndex,
            playlistIndex: sc.playlistIndex,
            label: sc.label,
          };
        }
      } else {
        byBar.set(sc.bar, {
          id: `sc-${sc.id}`,
          bar: sc.bar,
          label: sc.label || `Compás ${sc.bar}`,
          color: '#38BDF8',
          slide: {
            action: sc.action,
            slideIndex: sc.slideIndex,
            playlistIndex: sc.playlistIndex,
            label: sc.label,
          },
        });
      }
    }

    for (const mc of song.masterCues ?? []) {
      const existing = byBar.get(mc.bar);
      const slide = mc.propresenter
        ? {
            action: mc.propresenter.action,
            slideIndex: mc.propresenter.slideIndex,
            playlistIndex: mc.propresenter.playlistIndex,
            label: mc.label,
          }
        : undefined;
      const mcQlc =
        mc.qlcSceneAddress?.trim() || mc.oscAddress?.trim() || mc.qlc?.address?.trim() || undefined;
      if (existing) {
        if (!existing.obsScene && mc.obsScene) existing.obsScene = mc.obsScene;
        if (!existing.slide && slide) existing.slide = slide;
        if (!existing.oscAddress && mcQlc) {
          existing.oscAddress = mcQlc;
          existing.oscValue = mc.oscValue;
        }
      } else {
        byBar.set(mc.bar, {
          id: `mc-${mc.id}`,
          bar: mc.bar,
          label: mc.label || `Cue c.${mc.bar}`,
          color: '#A78BFA',
          slide,
          obsScene: mc.obsScene,
          oscAddress: mcQlc,
          oscValue: mc.oscValue,
        });
      }
    }

    return Array.from(byBar.values()).sort((a, b) => a.bar - b.bar);
  }, [song]);

  const stopDryRun = () => {
    if (dryRunTimerRef.current !== null) {
      window.clearTimeout(dryRunTimerRef.current);
      dryRunTimerRef.current = null;
    }
    setDryRunActive(false);
    setActiveRowId(null);
  };

  useEffect(() => {
    return () => {
      if (dryRunTimerRef.current !== null) {
        window.clearTimeout(dryRunTimerRef.current);
      }
    };
  }, []);

  const fireRow = async (row: UnifiedCueRow) => {
    const fsCfg = engineConfig.freeStyler ?? DEFAULT_FREESTYLER_CONFIG;
    const ppCfg = engineConfig.proPresenter ?? DEFAULT_PROPRESENTER_CONFIG;
    const actions: string[] = [];
    setActiveRowId(row.id);

    if (row.dmx) {
      const res = await sendFreeStylerAction(fsCfg, row.dmx);
      actions.push(`DMX ${formatDmxLabel(row.dmx)}${res.ok ? ' ✓' : ' (sin enlace)'}`);
    }
    if (row.slide) {
      const ok = await propresenterBridge.executeSlideCue(ppCfg, row.slide, selectedOutputId);
      actions.push(`ProP ${formatSlideLabel(row.slide)}${ok ? ' ✓' : ' (simulado)'}`);
    }
    if (row.obsScene) {
      const ok = obsBridge.setProgramScene(row.obsScene);
      actions.push(`OBS ${row.obsScene}${ok ? ' ✓' : ' (sin WS)'}`);
    }
    if (row.oscAddress) {
      const qlcCfg = engineConfig.qlcOsc ?? DEFAULT_QLC_CONFIG;
      const res = await sendQlcSceneCue(qlcCfg, row.oscAddress, true);
      actions.push(`QLC+ ${row.oscAddress}${res.ok ? ' ✓' : ' (sin enlace)'}`);
    }

    setTestedIds((prev) => {
      const next = new Set(prev);
      next.add(row.id);
      return next;
    });
    const msg = `Dry Run c.${row.bar} (${row.label}): ${actions.join(' · ') || 'Sin salidas'}`;
    setLastStatus(msg);
    onLogEvent?.(msg);
  };

  const runDrySequence = () => {
    if (rows.length === 0) {
      setLastStatus('Asigna al menos un cue de DMX, ProPresenter u OBS para probar en seco.');
      return;
    }
    stopDryRun();
    setTestedIds(new Set());
    setDryRunActive(true);
    dryRunIndexRef.current = 0;

    const step = () => {
      const idx = dryRunIndexRef.current;
      if (idx >= rows.length) {
        setDryRunActive(false);
        setActiveRowId(null);
        setLastStatus(`Prueba en seco completada (${rows.length} cues verificados).`);
        return;
      }
      const target = rows[idx];
      void fireRow(target);
      dryRunIndexRef.current += 1;
      dryRunTimerRef.current = window.setTimeout(step, 1600);
    };
    step();
  };

  const totalBars = Math.max(1, song?.totalBars ?? 32);

  return (
    <section className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-400">
            <FlaskConical className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Línea de Tiempo Unificada de Cues (Preview / Dry Run)
            </h3>
            <p className="text-[11px] text-[#8B93A4]">
              Visualiza en qué compás se dispara ProPresenter, OBS y FreeStyler DMX sin reproducir toda la canción.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {dryRunActive ? (
            <button
              type="button"
              onClick={stopDryRun}
              className="h-9 px-3.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Detener Prueba
            </button>
          ) : (
            <button
              type="button"
              onClick={runDrySequence}
              disabled={rows.length === 0}
              className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-[#090A0D] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Test Cues (Prueba en Seco)
            </button>
          )}
        </div>
      </div>

      {/* Horizontal visual bar timeline */}
      {rows.length > 0 && (
        <div className="relative h-12 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] px-3 flex items-center overflow-hidden">
          <div className="absolute left-3 right-3 h-1 rounded-full bg-white/[0.08]" />
          {rows.map((row) => {
            const pct = Math.max(2, Math.min(98, ((row.bar - 1) / totalBars) * 100));
            const isActive = activeRowId === row.id;
            const isTested = testedIds.has(row.id);
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => void fireRow(row)}
                style={{ left: `${pct}%`, backgroundColor: isActive ? '#FBBF24' : row.color }}
                title={`c.${row.bar} · ${row.label} (clic para probar)`}
                className={`absolute -translate-x-1/2 rounded-full border-2 transition-all cursor-pointer ${
                  isActive
                    ? 'w-5 h-5 border-white shadow-[0_0_16px_rgba(251,191,36,0.9)] z-20 scale-110'
                    : isTested
                      ? 'w-4 h-4 border-emerald-300 z-10'
                      : 'w-3.5 h-3.5 border-[#0B0D11] hover:scale-125'
                }`}
              />
            );
          })}
          <span className="absolute left-2 bottom-1 text-[9px] font-mono text-[#8B93A4]">
            c.1
          </span>
          <span className="absolute right-2 bottom-1 text-[9px] font-mono text-[#8B93A4]">
            c.{totalBars}
          </span>
        </div>
      )}

      {/* Chronological unified rows */}
      {rows.length === 0 ? (
        <div className="p-4 rounded-xl bg-[var(--bg-primary)] border border-dashed border-white/[0.12] text-xs text-[#8B93A4] text-center">
          {song
            ? 'Esta canción aún no tiene cues de ProPresenter, OBS o FreeStyler asignados. Asígnalos abajo y usa Test Cues para probarlos en seco.'
            : 'Carga o selecciona una canción para ver su línea de tiempo de cues.'}
        </div>
      ) : (
        <div className={`space-y-1.5 overflow-y-auto pr-1 ${compact ? 'max-h-[190px]' : 'max-h-[260px]'}`}>
          {rows.map((row) => {
            const dmxLbl = formatDmxLabel(row.dmx);
            const slideLbl = formatSlideLabel(row.slide);
            const isActive = activeRowId === row.id;
            const isTested = testedIds.has(row.id);
            return (
              <div
                key={row.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all ${
                  isActive
                    ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.2)]'
                    : 'bg-[var(--bg-primary)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-white/[0.06] font-mono text-[11px] font-bold text-amber-300 shrink-0">
                    c.{row.bar}
                  </span>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {row.label}
                  </span>
                  {isTested && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {slideLbl && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/30 text-[10px] font-semibold text-sky-200">
                      <MonitorPlay className="w-3 h-3" />
                      {slideLbl}
                    </span>
                  )}
                  {row.obsScene && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-400/30 text-[10px] font-semibold text-indigo-200">
                      <Video className="w-3 h-3" />
                      {row.obsScene}
                    </span>
                  )}
                  {dmxLbl && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[10px] font-semibold text-amber-200">
                      <Lightbulb className="w-3 h-3" />
                      {dmxLbl}
                    </span>
                  )}
                  {row.oscAddress && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-fuchsia-500/15 border border-fuchsia-400/30 text-[10px] font-mono font-semibold text-fuchsia-200">
                      <Lightbulb className="w-3 h-3" />
                      {row.oscAddress}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void fireRow(row)}
                    className="h-6 px-2 rounded-md bg-white/[0.08] hover:bg-amber-400 hover:text-[#090A0D] text-[10px] font-bold text-white transition-colors cursor-pointer"
                  >
                    Probar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lastStatus && (
        <div className="text-[11px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-3 py-1.5">
          {lastStatus}
        </div>
      )}
    </section>
  );
}
