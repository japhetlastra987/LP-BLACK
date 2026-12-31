import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { KEY_NOTES, transposeKeyLabel } from '../data/defaultSetlist';
import { MedleyBlock, Song } from '../types/audio';

interface MedleyBuilderViewProps {
  songs: Song[];
  onCommitMedley: (
    title: string,
    targetBpm: number,
    targetKey: string,
    blocks: MedleyBlock[],
    autoAdjustBpm: boolean,
    crossfadeSec?: number,
    autoMatchKey?: boolean
  ) => void;
}

function buildStemMapForSong(song: Song): Record<string, string> {
  const map: Record<string, string> = {};
  song.stems.forEach((st) => {
    if (!map[st.role]) map[st.role] = st.id;
  });
  return map;
}

function getSectionOffsetSec(song: Song, secId: string): number {
  const sec = song.sections.find((s) => s.id === secId);
  if (!sec) return 0;
  if (typeof sec.startTimeSec === 'number' && sec.startTimeSec >= 0) return sec.startTimeSec;
  const beatsPerBar =
    song.timeSignatureDenominator === 8 && song.timeSignatureNumerator === 6
      ? 2
      : Math.max(2, song.timeSignatureNumerator || 4);
  return Math.max(0, (sec.startBar - 1) * (60 / Math.max(40, song.originalBpm)) * beatsPerBar);
}

export function MedleyBuilderView({
  songs,
  onCommitMedley,
}: MedleyBuilderViewProps) {
  const [medleyTitle, setMedleyTitle] = useState('Medley Principal en Vivo');
  const [targetBpm, setTargetBpm] = useState<number>(songs[0]?.bpm ?? 120);
  const [targetKey, setTargetKey] = useState<string>(songs[0]?.originalKey ?? 'C');
  const [autoAdjustBpm, setAutoAdjustBpm] = useState(true);
  const [autoMatchKey, setAutoMatchKey] = useState(true);
  const [crossfadeSec, setCrossfadeSec] = useState(1.2);
  const [bpmMode, setBpmMode] = useState<'uniform' | 'ramp' | 'per-song'>('ramp');
  const [padSwellTransition, setPadSwellTransition] = useState(true);
  const [selectedSongIds, setSelectedSongIds] = useState<string[]>(() =>
    songs.slice(0, 2).map((s) => s.id)
  );
  const [blocks, setBlocks] = useState<MedleyBlock[]>(() => {
    const initial: MedleyBlock[] = [];
    const s0 = songs[0];
    const s1 = songs[1];
    if (s0 && s0.sections[3]) {
      initial.push({
        uid: `mb-init-1`,
        sourceSongId: s0.id,
        sourceSongTitle: s0.title,
        sectionId: s0.sections[3].id,
        sectionLabel: s0.sections[3].label,
        shortLabel: s0.sections[3].shortLabel,
        lengthBars: s0.sections[3].lengthBars,
        color: s0.sections[3].color,
        originalBpm: s0.originalBpm,
        originalKey: s0.originalKey,
        timeSignatureNumerator: s0.timeSignatureNumerator,
        timeSignatureDenominator: s0.timeSignatureDenominator,
        chordProgression: s0.chordProgression,
        transitionBars: 0,
      });
    }
    if (s1 && s1.sections[2]) {
      initial.push({
        uid: `mb-init-2`,
        sourceSongId: s1.id,
        sourceSongTitle: s1.title,
        sectionId: s1.sections[2].id,
        sectionLabel: s1.sections[2].label,
        shortLabel: s1.sections[2].shortLabel,
        lengthBars: s1.sections[2].lengthBars,
        color: s1.sections[2].color,
        originalBpm: s1.originalBpm,
        originalKey: s1.originalKey,
        timeSignatureNumerator: s1.timeSignatureNumerator,
        timeSignatureDenominator: s1.timeSignatureDenominator,
        chordProgression: s1.chordProgression,
        transitionBars: 1,
      });
    }
    return initial;
  });

  const [dragOverTimeline, setDragOverTimeline] = useState(false);

  const toggleSongSelection = (songId: string) => {
    setSelectedSongIds((prev) =>
      prev.includes(songId)
        ? prev.filter((id) => id !== songId)
        : [...prev, songId]
    );
  };

  const addBlockFromSection = (song: Song, sectionId: string) => {
    const sec = song.sections.find((s) => s.id === sectionId);
    if (!sec) return;
    const block: MedleyBlock = {
      uid: `mb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceSongId: song.id,
      sourceSongTitle: song.title,
      sectionId: sec.id,
      sectionLabel: sec.label,
      shortLabel: sec.shortLabel,
      lengthBars: sec.lengthBars,
      color: sec.color,
      originalBpm: song.originalBpm,
      originalKey: song.originalKey,
      timeSignatureNumerator: song.timeSignatureNumerator,
      timeSignatureDenominator: song.timeSignatureDenominator,
      chordProgression: song.chordProgression,
      transitionBars: 0,
      sourceStartOffsetSec: getSectionOffsetSec(song, sec.id),
      sourceStemMap: buildStemMapForSong(song),
    };
    setBlocks((prev) => [...prev, block]);
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    setBlocks((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleDragStartLibrary = (
    e: React.DragEvent,
    songId: string,
    sectionId: string
  ) => {
    e.dataTransfer.setData(
      'application/json',
      JSON.stringify({ kind: 'library-section', songId, sectionId })
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDragStartBlock = (e: React.DragEvent, fromIndex: number) => {
    e.dataTransfer.setData(
      'application/json',
      JSON.stringify({ kind: 'reorder-block', fromIndex })
    );
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnTimeline = (e: React.DragEvent, insertIndex?: number) => {
    e.preventDefault();
    setDragOverTimeline(false);
    try {
      const payload = JSON.parse(e.dataTransfer.getData('application/json')) as {
        kind: 'library-section' | 'reorder-block';
        songId?: string;
        sectionId?: string;
        fromIndex?: number;
      };

      if (payload.kind === 'library-section' && payload.songId && payload.sectionId) {
        const song = songs.find((s) => s.id === payload.songId);
        const sec = song?.sections.find((s) => s.id === payload.sectionId);
        if (!song || !sec) return;
        const nextBlock: MedleyBlock = {
          uid: `mb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourceSongId: song.id,
          sourceSongTitle: song.title,
          sectionId: sec.id,
          sectionLabel: sec.label,
          shortLabel: sec.shortLabel,
          lengthBars: sec.lengthBars,
          color: sec.color,
          originalBpm: song.originalBpm,
          originalKey: song.originalKey,
          timeSignatureNumerator: song.timeSignatureNumerator,
          timeSignatureDenominator: song.timeSignatureDenominator,
          chordProgression: song.chordProgression,
          transitionBars: 0,
          sourceStartOffsetSec: getSectionOffsetSec(song, sec.id),
          sourceStemMap: buildStemMapForSong(song),
        };
        setBlocks((prev) => {
          if (insertIndex === undefined) return [...prev, nextBlock];
          const copy = [...prev];
          copy.splice(insertIndex, 0, nextBlock);
          return copy;
        });
      } else if (
        payload.kind === 'reorder-block' &&
        typeof payload.fromIndex === 'number' &&
        insertIndex !== undefined
      ) {
        setBlocks((prev) => {
          const copy = [...prev];
          const [moved] = copy.splice(payload.fromIndex!, 1);
          if (!moved) return prev;
          copy.splice(insertIndex > payload.fromIndex! ? insertIndex - 1 : insertIndex, 0, moved);
          return copy;
        });
      }
    } catch {
      // ignore invalid drag payload
    }
  };

  const totalBars = blocks.reduce((acc, b) => acc + b.lengthBars + b.transitionBars, 0);
  const estSeconds = Math.round((totalBars * 4 * 60) / Math.max(50, targetBpm));
  const mins = Math.floor(estSeconds / 60);
  const secs = estSeconds % 60;

  const visibleSongs = songs.filter((s) => selectedSongIds.includes(s.id));

  return (
    <div className="flex flex-col gap-4 h-full overflow-y-auto pr-0.5">
      {/* Header Controls */}
      <section className="bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-4 flex flex-wrap items-end justify-between gap-4 shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h1 className="text-base font-bold text-white">
              Creador de Medleys y Popurrís en Vivo
            </h1>
            <p className="text-xs text-[#8B93A4]">
              Arrastra secciones de 2 o más canciones hacia la línea de tiempo unificada para crear una sola pista continua
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[11px] text-[#9CA3AF]">
            Nombre del Medley
            <input
              type="text"
              value={medleyTitle}
              onChange={(e) => setMedleyTitle(e.target.value)}
              className="mt-1 block w-[200px] px-3 py-1.5 text-xs rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
            />
          </label>
          <label className="text-[11px] text-[#9CA3AF]">
            BPM unificado
            <input
              type="number"
              min={50}
              max={220}
              value={targetBpm}
              onChange={(e) => setTargetBpm(Number(e.target.value))}
              className="mt-1 block w-[78px] px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
            />
          </label>
          <label className="text-[11px] text-[#9CA3AF]">
            Tono
            <select
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              className="mt-1 block w-[72px] px-2.5 py-1.5 text-xs font-mono rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
            >
              {KEY_NOTES.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] text-[#9CA3AF]">
            Crossfade (s)
            <input
              type="number"
              min={0}
              max={6}
              step={0.2}
              value={crossfadeSec}
              onChange={(e) => setCrossfadeSec(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
              className="mt-1 block w-[70px] px-2 py-1.5 text-xs font-mono tabular-nums rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] text-white"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] h-9 px-2 cursor-pointer">
            <input
              type="checkbox"
              checked={autoMatchKey}
              onChange={(e) => setAutoMatchKey(e.target.checked)}
              className="accent-amber-400"
            />
            Igualar Tono
          </label>
          <button
            type="button"
            disabled={blocks.length === 0 || !medleyTitle.trim()}
            onClick={() =>
              onCommitMedley(
                medleyTitle.trim(),
                targetBpm,
                targetKey,
                blocks,
                autoAdjustBpm,
                crossfadeSec,
                autoMatchKey
              )
            }
            className="h-9 px-4 rounded-xl text-xs font-bold bg-amber-500 text-[#090A0D] hover:bg-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.22)] transition-all duration-200 disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            Guardar en Repertorio y Abrir
          </button>
        </div>
      </section>

      {/* Main Split: Library Song Selector & Blocks | Unified Drag & Drop Timeline */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 flex-1 min-h-0">
        {/* Source Library */}
        <section className="xl:col-span-5 bg-[#13161F]/90 backdrop-blur-md border border-white/[0.06] rounded-2xl p-4 flex flex-col gap-3 overflow-y-auto shadow-[0_12px_36px_rgba(0,0,0,0.3)]">
          <div>
            <h2 className="text-sm font-semibold text-white">1. Canciones desde Mi Librería ({songs.length})</h2>
            {songs.length === 0 ? (
              <p className="mt-2 text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-xl p-3">
                Tu librería está vacía. Sube 2 o más multitracks en <strong>Mi Librería</strong> para encadenar sus audios reales en un Medley.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {songs.map((song) => {
                  const active = selectedSongIds.includes(song.id);
                  return (
                    <button
                      key={song.id}
                      type="button"
                      onClick={() => toggleSongSelection(song.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-xl border transition-all duration-200 cursor-pointer ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-[#0C0E13] border-[#252A34] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {song.title} ({song.bpm} · {transposeKeyLabel(song.originalKey, song.transposeSemitones)})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t border-[#222731]">
            <h2 className="text-sm font-semibold text-white">
              2. Arrastra bloques de sección (o pulsa +)
            </h2>
            {visibleSongs.length === 0 ? (
              <p className="text-xs text-[#6B7280]">
                Selecciona al menos una canción arriba para ver sus secciones.
              </p>
            ) : (
              visibleSongs.map((song) => (
                <div
                  key={song.id}
                  className="p-3 rounded bg-[#0C0E13] border border-[#222731] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{song.title}</span>
                    <span className="text-[11px] font-mono text-[#8B93A4]">
                      {song.bpm} BPM · {song.originalKey}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {song.sections.map((sec) => (
                      <div
                        key={sec.id}
                        draggable
                        onDragStart={(e) => handleDragStartLibrary(e, song.id, sec.id)}
                        className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded border border-[#2D3444] bg-[#151821] hover:border-white/40 cursor-grab active:cursor-grabbing select-none"
                        style={{ borderTopWidth: '3px', borderTopColor: sec.color }}
                      >
                        <GripVertical className="w-3 h-3 text-[#6B7280]" />
                        <span className="text-xs font-semibold text-white">{sec.label}</span>
                        <span className="text-[10px] font-mono text-[#8B93A4]">
                          {sec.lengthBars}c
                        </span>
                        <button
                          type="button"
                          onClick={() => addBlockFromSection(song, sec.id)}
                          className="ml-0.5 p-0.5 rounded bg-[#222735] text-[#D1D5DB] hover:bg-amber-500 hover:text-[#090A0D]"
                          title={`Agregar ${sec.label} de ${song.title}`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Unified Drop Timeline */}
        <section
          className={`xl:col-span-7 bg-[#13161F]/90 backdrop-blur-md border rounded-2xl p-4 flex flex-col gap-3 transition-all duration-200 shadow-[0_12px_36px_rgba(0,0,0,0.3)] ${
            dragOverTimeline ? 'border-amber-400 bg-amber-500/5' : 'border-white/[0.06]'
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOverTimeline(true);
          }}
          onDragLeave={() => setDragOverTimeline(false)}
          onDrop={(e) => handleDropOnTimeline(e)}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Línea de tiempo unificada del Medley
              </h2>
              <p className="text-xs text-[#8B93A4] font-mono tabular-nums">
                {blocks.length} bloques · {totalBars} compases · ~{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bpmMode}
                onChange={(e) => {
                  const next = e.target.value as 'uniform' | 'ramp' | 'per-song';
                  setBpmMode(next);
                  setAutoAdjustBpm(next === 'uniform');
                }}
                className="h-8 px-2.5 rounded-lg bg-[#0B0D11] border border-white/[0.1] text-[11px] text-white"
                title="Estrategia de transición de Tempo entre secciones"
              >
                <option value="ramp">Rampa progresiva de BPM</option>
                <option value="uniform">Igualar BPM ({targetBpm})</option>
                <option value="per-song">BPM original por canción</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={padSwellTransition}
                  onChange={(e) => setPadSwellTransition(e.target.checked)}
                  className="accent-amber-500"
                />
                Swell / Ambient Pad
              </label>
            </div>
          </div>

          {blocks.length === 0 ? (
            <div className="flex-1 min-h-[220px] border border-dashed border-white/[0.15] rounded-2xl flex items-center justify-center p-6 text-center text-xs text-[#8B93A4]">
              Arrastra bloques de sección desde el panel izquierdo aquí para construir tu medley continuo.
            </div>
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto pr-1">
              {/* Visual Mini-Timeline Preview */}
              <div className="flex w-full h-14 rounded-xl overflow-hidden border border-white/[0.08] bg-[#0B0D11]">
                {blocks.map((b, i) => {
                  const pct = ((b.lengthBars + b.transitionBars) / Math.max(1, totalBars)) * 100;
                  return (
                    <div
                      key={b.uid}
                      style={{ width: `${pct}%`, backgroundColor: b.color }}
                      className="h-full border-r border-[#0B0D11]/80 last:border-r-0 p-1.5 flex flex-col justify-between overflow-hidden opacity-90"
                    >
                      <span className="text-[10px] font-bold text-[#090A0D] truncate">
                        {i + 1}. {b.shortLabel}
                      </span>
                      <span className="text-[9px] font-mono font-semibold text-[#090A0D]/80 truncate">
                        {b.lengthBars}c
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Editable Ordered Block List */}
              <div className="space-y-2">
                {blocks.map((b, idx) => (
                  <div
                    key={b.uid}
                    draggable
                    onDragStart={(e) => handleDragStartBlock(e, idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.stopPropagation();
                      handleDropOnTimeline(e, idx);
                    }}
                    className="p-3 rounded-xl bg-[#0B0D11]/80 border border-white/[0.06] flex flex-wrap items-center justify-between gap-3 cursor-grab active:cursor-grabbing hover:border-white/[0.15] transition-all duration-200"
                    style={{ borderLeftWidth: '4px', borderLeftColor: b.color }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GripVertical className="w-4 h-4 text-[#6B7280] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {idx + 1}. {b.sectionLabel} ·{' '}
                          <span className="text-[#9CA3AF] font-medium">{b.sourceSongTitle}</span>
                        </div>
                        <div className="text-[11px] font-mono text-[#8B93A4]">
                          {b.lengthBars} compases · Origen {b.originalBpm} BPM ({b.originalKey})
                          {bpmMode === 'ramp' &&
                            blocks[idx + 1] &&
                            blocks[idx + 1].originalBpm !== b.originalBpm && (
                              <span className="text-emerald-300">
                                {' '}
                                → Rampa {b.originalBpm}→{blocks[idx + 1].originalBpm} BPM
                                {padSwellTransition ? ' · Swell Pad' : ''}
                              </span>
                            )}
                          {bpmMode === 'per-song' && b.originalBpm !== targetBpm && (
                            <span className="text-amber-400"> → Tempo Map {b.originalBpm} BPM</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="text-[10px] text-[#8B93A4] flex items-center gap-1">
                        Transición
                        <select
                          value={b.transitionBars}
                          onChange={(e) =>
                            setBlocks((prev) =>
                              prev.map((item) =>
                                item.uid === b.uid
                                  ? { ...item, transitionBars: Number(e.target.value) as 0 | 1 | 2 }
                                  : item
                              )
                            )
                          }
                          className="px-1.5 py-1 text-[10px] font-mono rounded bg-[#151821] border border-[#2B313E] text-white"
                        >
                          <option value={0}>Directo</option>
                          <option value={1}>+1 compás</option>
                          <option value={2}>+2 compases</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => moveBlock(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded bg-[#171A21] border border-[#2B313E] text-[#9CA3AF] hover:text-white disabled:opacity-25"
                        aria-label="Mover antes"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(idx, 1)}
                        disabled={idx === blocks.length - 1}
                        className="p-1.5 rounded bg-[#171A21] border border-[#2B313E] text-[#9CA3AF] hover:text-white disabled:opacity-25"
                        aria-label="Mover después"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setBlocks((prev) => prev.filter((item) => item.uid !== b.uid))
                        }
                        className="p-1.5 rounded text-[#6B7280] hover:text-red-400 hover:bg-red-500/10"
                        aria-label="Quitar bloque"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
