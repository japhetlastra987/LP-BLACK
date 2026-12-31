import React, { useMemo, useState } from 'react';
import {
  Drum,
  Guitar,
  Mic,
  Pause,
  Piano,
  Play,
  Radio,
  Repeat,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { transposeKeyLabel } from '../data/defaultSetlist';
import { playbackSync } from '../engine/playbackSync';
import { Song, TeleprompterRole } from '../types/audio';

interface LyricsTeleprompterViewProps {
  song: Song;
  currentBar: number;
  displayBeat: number;
  isPlaying: boolean;
  vampMode?: boolean;
  shareCode?: string;
  onSeekBar: (bar: number) => void;
  onPlayPause?: () => void;
  onToggleVamp?: () => void;
  onJumpSection?: (sectionId: string) => void;
  onOpenSync?: () => void;
}

const ROLE_OPTIONS: {
  id: TeleprompterRole;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'cantante', label: 'Cantante', icon: Mic },
  { id: 'guitarrista', label: 'Guitarrista', icon: Guitar },
  { id: 'tecladista', label: 'Tecladista', icon: Piano },
  { id: 'baterista', label: 'Baterista', icon: Drum },
];

const CHORD_ROOT_RE = /\b([A-G][#b]?)/g;

function transposeChordLine(chords: string, semitones: number): string {
  if (!semitones) return chords;
  return chords.replace(CHORD_ROOT_RE, (match) => transposeKeyLabel(match, semitones));
}

export function LyricsTeleprompterView({
  song,
  currentBar,
  displayBeat,
  isPlaying,
  vampMode = false,
  shareCode,
  onSeekBar,
  onPlayPause,
  onToggleVamp,
  onJumpSection,
  onOpenSync,
}: LyricsTeleprompterViewProps) {
  const [role, setRole] = useState<TeleprompterRole>('cantante');
  const [lastCmd, setLastCmd] = useState<string | null>(null);
  const lines = useMemo(() => song.lyrics ?? [], [song.lyrics]);

  const activeLineIdx = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].bar <= currentBar) idx = i;
    }
    return idx;
  }, [lines, currentBar]);

  const currentLine = lines[activeLineIdx] ?? null;
  const nextLine = lines[activeLineIdx + 1] ?? null;
  const currentKey = transposeKeyLabel(song.originalKey, song.transposeSemitones);

  const chorusSection = useMemo(
    () => song.sections.find((s) => /coro|chorus|^c\d*$/i.test(s.label || s.shortLabel)),
    [song.sections]
  );
  const bridgeSection = useMemo(
    () => song.sections.find((s) => /puente|bridge|^b\d*$/i.test(s.label || s.shortLabel)),
    [song.sections]
  );

  const flashCmd = (text: string) => {
    setLastCmd(text);
    window.setTimeout(() => setLastCmd((prev) => (prev === text ? null : prev)), 2200);
  };

  const handleRepeatChorus = () => {
    if (chorusSection) {
      onJumpSection?.(chorusSection.id);
      playbackSync.broadcastMdCommand('repeat_chorus', {
        sectionId: chorusSection.id,
        bar: chorusSection.startBar,
        shareCode,
      });
      flashCmd(`Enviado: Repetir ${chorusSection.label} (c.${chorusSection.startBar})`);
    } else {
      playbackSync.broadcastMdCommand('repeat_chorus', { shareCode });
      flashCmd('Enviado: Repetir Coro');
    }
  };

  const handleJumpBridge = () => {
    if (bridgeSection) {
      onJumpSection?.(bridgeSection.id);
      playbackSync.broadcastMdCommand('jump_bridge', {
        sectionId: bridgeSection.id,
        bar: bridgeSection.startBar,
        shareCode,
      });
      flashCmd(`Enviado: Ir a ${bridgeSection.label} (c.${bridgeSection.startBar})`);
    } else {
      playbackSync.broadcastMdCommand('jump_bridge', { shareCode });
      flashCmd('Enviado: Ir al Puente');
    }
  };

  const handleToggleVamp = () => {
    onToggleVamp?.();
    playbackSync.broadcastMdCommand('toggle_vamp', { shareCode });
    flashCmd(vampMode ? 'Enviado: Salir de Espontáneo' : 'Enviado: Activar Espontáneo');
  };

  const handlePlayPause = () => {
    onPlayPause?.();
    playbackSync.broadcastMdCommand('play_pause', { shareCode });
    flashCmd(isPlaying ? 'Enviado: Pausa al Master' : 'Enviado: Play al Master');
  };

  return (
    <div className="h-full flex flex-col bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
      {/* Compact Teleprompter Header */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-raised)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-bold text-white">Vista Director Musical / Teleprompter</span>
          <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/30 font-mono text-[11px] font-bold text-amber-300">
            Tono {currentKey}
          </span>
          <span className="px-2 py-0.5 rounded-lg bg-white/[0.07] border border-white/[0.1] font-mono text-[11px] font-bold text-cyan-300">
            BAR {currentBar}
          </span>
          <div className="flex items-center gap-1 ml-1">
            {Array.from({ length: Math.min(8, song.timeSignatureNumerator || 4) }).map((_, i) => {
              const b = i + 1;
              return (
                <span
                  key={b}
                  className={`w-2.5 h-2.5 rounded-full transition-all ${
                    isPlaying && displayBeat === b
                      ? b === 1
                        ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.9)] scale-110'
                        : 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]'
                      : 'bg-white/[0.14]'
                  }`}
                />
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center p-0.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)]">
            {ROLE_OPTIONS.map((r) => {
              const Icon = r.icon;
              const active = role === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRole(r.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    active ? 'bg-white/[0.12] text-white' : 'text-[#8B93A4] hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {r.label}
                </button>
              );
            })}
          </div>

          {onOpenSync && (
            <button
              type="button"
              onClick={onOpenSync}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
            >
              <Radio className="w-3 h-3" />
              Sync
            </button>
          )}
        </div>
      </div>

      {/* Prominent Current + Next Line Hero Card (Tablet-friendly MD reading) */}
      {currentLine && (
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)]/80 grid grid-cols-1 md:grid-cols-3 gap-3 shrink-0">
          <div className="md:col-span-2 space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-bold uppercase text-amber-400">
                ACTUAL · c.{currentLine.bar}
              </span>
              <span className="text-xs font-mono font-bold text-amber-300">
                {transposeChordLine(currentLine.chords, song.transposeSemitones)}
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-white leading-tight truncate">
              {currentLine.text}
            </div>
          </div>
          <div className="border-t md:border-t-0 md:border-l border-white/[0.08] pt-2 md:pt-0 md:pl-3 flex flex-col justify-center">
            <span className="text-[10px] font-mono font-bold uppercase text-[#8B93A4]">
              SIGUIENTE {nextLine ? `· c.${nextLine.bar}` : ''}
            </span>
            <div className="text-sm font-semibold text-[#CBD5E1] truncate mt-0.5">
              {nextLine ? nextLine.text : 'Final de la canción'}
            </div>
            {nextLine?.chords && (
              <div className="text-[11px] font-mono text-sky-300 truncate">
                {transposeChordLine(nextLine.chords, song.transposeSemitones)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Large Touch-Friendly MD Remote Controls Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-raised)] grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
        <button
          type="button"
          onClick={handleRepeatChorus}
          className="h-11 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-amber-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
        >
          <Repeat className="w-4 h-4" />
          Repetir Coro
        </button>

        <button
          type="button"
          onClick={handleJumpBridge}
          className="h-11 px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
        >
          <SkipForward className="w-4 h-4" />
          Ir al Puente
        </button>

        <button
          type="button"
          onClick={handleToggleVamp}
          className={`h-11 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all ${
            vampMode
              ? 'bg-emerald-500 border-emerald-300 text-[#05110B] shadow-[0_0_16px_rgba(16,185,129,0.45)]'
              : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/40 text-emerald-200'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          {vampMode ? 'Salir Espontáneo' : 'Espontáneo'}
        </button>

        <button
          type="button"
          onClick={handlePlayPause}
          className={`h-11 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all ${
            isPlaying
              ? 'bg-rose-500/25 border-rose-400 text-rose-100 hover:bg-rose-500/35'
              : 'bg-white text-[#090A0D] border-white hover:bg-neutral-100'
          }`}
        >
          {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          {isPlaying ? 'Pausa' : 'Play'}
        </button>
      </div>

      {lastCmd && (
        <div className="px-4 py-1.5 bg-cyan-500/15 border-b border-cyan-400/30 text-[11px] font-mono text-cyan-200 shrink-0">
          {lastCmd}
        </div>
      )}

      {/* Synced Lines */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {lines.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-[#6B7280]">
            Esta canción aún no tiene letras o acordes cargados.
          </div>
        ) : (
          lines.map((line, i) => {
            const isActive = i === activeLineIdx;
            const sec = song.sections.find((s) => s.id === line.sectionId);
            const secColor = sec?.color ?? '#38BDF8';
            const roleNote =
              role === 'cantante'
                ? line.noteSinger
                : role === 'guitarrista'
                  ? line.noteGuitar
                  : role === 'tecladista'
                    ? line.noteKeys
                    : line.noteDrums;

            return (
              <button
                key={line.id}
                type="button"
                onClick={() => {
                  onSeekBar(line.bar);
                  playbackSync.broadcastMdCommand('seek_bar', { bar: line.bar, shareCode });
                }}
                className={`w-full text-left p-3.5 rounded-2xl border transition-all duration-200 cursor-pointer flex items-start gap-3.5 ${
                  isActive
                    ? 'bg-white/[0.08] border-[var(--accent-color)]/60 shadow-[0_8px_28px_rgba(0,0,0,0.35)]'
                    : 'bg-[var(--bg-primary)]/55 border-white/[0.05] opacity-70 hover:opacity-100'
                }`}
              >
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center font-mono text-xs font-bold shrink-0 text-[#090A0D]"
                  style={{ backgroundColor: secColor }}
                >
                  {line.sectionTag}
                </div>

                <div className="flex-1 min-w-0">
                  {(role === 'guitarrista' || role === 'tecladista' || role === 'cantante') && (
                    <div
                      className={`font-mono font-bold tracking-wide text-amber-300 ${
                        role === 'guitarrista' || role === 'tecladista' ? 'text-sm' : 'text-[11px] opacity-80'
                      }`}
                    >
                      {transposeChordLine(line.chords, song.transposeSemitones)}
                    </div>
                  )}

                  {role !== 'baterista' && (
                    <div
                      className={`font-semibold text-white mt-0.5 leading-snug ${
                        role === 'cantante' ? 'text-lg sm:text-xl' : 'text-sm'
                      }`}
                    >
                      {line.text}
                    </div>
                  )}

                  {role === 'baterista' && (
                    <div className="text-base font-bold text-white flex items-center gap-2">
                      <span>{sec?.label ?? `Sección ${line.sectionTag}`}</span>
                      <span className="font-mono text-xs text-sky-300">
                        Compás {line.bar} · {sec?.lengthBars ?? 8}c
                      </span>
                    </div>
                  )}

                  {roleNote && (
                    <div className="mt-1 inline-flex items-center px-2 py-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px] text-[#93C5FD]">
                      {roleNote}
                    </div>
                  )}
                </div>

                <div className="text-[10px] font-mono text-[#6B7280] shrink-0">
                  c.{line.bar}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
