import React, { useEffect, useState } from 'react';
import { ArrowLeft, Headphones, Volume2 } from 'lucide-react';
import { playbackSync, SyncTransportPayload } from '../engine/playbackSync';
import { Song } from '../types/audio';

interface PersonalMonitorViewProps {
  initialSong?: Song;
  shareCode?: string;
  onExit: () => void;
}

/**
 * Standalone mobile-friendly Personal In-Ear Monitor (P16 / Aviom-style)
 * synced via local BroadcastChannel without affecting main PA output.
 */
export function PersonalMonitorView({
  initialSong,
  shareCode,
  onExit,
}: PersonalMonitorViewProps) {
  const [syncState, setSyncState] = useState<SyncTransportPayload | null>(() =>
    playbackSync.readLastHeartbeat()
  );
  const [localGains, setLocalGains] = useState<Record<string, number>>({});
  const [localMutes, setLocalMutes] = useState<Record<string, boolean>>({});
  const [masterEar, setMasterEar] = useState(0.9);

  useEffect(() => {
    const unsub = playbackSync.subscribe((payload) => {
      if (shareCode && payload.shareCode && payload.shareCode !== shareCode) return;
      setSyncState(payload);
    });
    return unsub;
  }, [shareCode]);

  const stems = syncState?.songSnapshot?.stems ?? initialSong?.stems ?? [];
  const songTitle = syncState?.songTitle ?? initialSong?.title ?? 'Esperando señal...';
  const sectionLabel = syncState?.activeSectionLabel ?? '—';

  return (
    <div className="min-h-screen w-full bg-[#090B10] text-white flex flex-col">
      <header className="px-4 py-3 border-b border-white/[0.08] bg-[#10131B] flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
            <Headphones className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">Monitor Personal In-Ear</div>
            <div className="text-[11px] text-[#8B93A4] truncate">
              {songTitle} · {sectionLabel}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/[0.1] text-xs font-semibold hover:bg-white/[0.12] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Consola
        </button>
      </header>

      <div className="p-4 flex-1 max-w-2xl w-full mx-auto space-y-4">
        {/* Live Transport Indicator */}
        <div className="px-4 py-3 rounded-2xl bg-[#131720] border border-white/[0.06] flex items-center justify-between">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#8B93A4]">
              Compás / Tiempo
            </div>
            <div className="text-2xl font-mono font-bold tabular-nums">
              {syncState?.displayBar ?? 1}.{syncState?.displayBeat ?? 1}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#8B93A4]">
              BPM / Estado
            </div>
            <div className="text-sm font-mono font-bold text-emerald-300">
              {syncState?.bpm ?? initialSong?.bpm ?? 120} BPM ·{' '}
              {syncState?.isPlaying ? 'EN VIVO' : 'EN ESPERA'}
            </div>
          </div>
        </div>

        {/* Local Master In-Ear Volume */}
        <div className="p-3.5 rounded-2xl bg-[#131720] border border-white/[0.06] flex items-center gap-3">
          <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-semibold w-28 shrink-0">Mis Audífonos</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={masterEar}
            onChange={(e) => setMasterEar(parseFloat(e.target.value))}
            className="stage-fader flex-1"
          />
          <span className="text-xs font-mono tabular-nums w-10 text-right">
            {Math.round(masterEar * 100)}%
          </span>
        </div>

        {/* Personal Stem Faders (Isolated from FOH/PA) */}
        <div className="space-y-2">
          {stems.map((st) => {
            const val = localGains[st.id] ?? st.volume;
            const muted = localMutes[st.id] ?? false;
            return (
              <div
                key={st.id}
                className="px-3.5 py-3 rounded-2xl bg-[#11141C] border border-white/[0.06] flex items-center gap-3"
                style={
                  {
                    '--fader-glow': st.color,
                    '--fader-track-tint': `${st.color}44`,
                  } as React.CSSProperties
                }
              >
                <span
                  className="w-2.5 h-8 rounded-full shrink-0"
                  style={{ backgroundColor: st.color }}
                />
                <span className="text-xs font-bold w-24 truncate shrink-0">
                  {st.name}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1.25}
                  step={0.01}
                  value={muted ? 0 : val}
                  onChange={(e) =>
                    setLocalGains((prev) => ({
                      ...prev,
                      [st.id]: parseFloat(e.target.value),
                    }))
                  }
                  className="stage-fader flex-1"
                />
                <span className="text-[11px] font-mono tabular-nums w-9 text-right text-[#9CA3AF]">
                  {muted ? 'OFF' : `${Math.round(val * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLocalMutes((prev) => ({ ...prev, [st.id]: !muted }))
                  }
                  className={`w-8 h-8 rounded-xl text-[11px] font-bold border cursor-pointer shrink-0 ${
                    muted
                      ? 'bg-rose-500 border-rose-400 text-white'
                      : 'bg-white/[0.05] border-white/[0.08] text-[#9CA3AF]'
                  }`}
                >
                  M
                </button>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] text-center text-[#6B7280] pt-2">
          Estos ajustes son locales para tus audífonos y no alteran la mezcla principal de sala (PA).
        </p>
      </div>
    </div>
  );
}
