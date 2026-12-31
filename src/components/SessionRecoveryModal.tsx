import React from 'react';
import { AlertTriangle, Clock, Disc3, Music2, RotateCcw, Trash2 } from 'lucide-react';
import { SessionRecoveryState } from '../types/audio';

interface SessionRecoveryModalProps {
  recovery: SessionRecoveryState;
  onRestore: () => void;
  onDiscard: () => void;
}

export function SessionRecoveryModal({
  recovery,
  onRestore,
  onDiscard,
}: SessionRecoveryModalProps) {
  const savedTime = (() => {
    try {
      const dt = new Date(recovery.savedAt);
      if (Number.isNaN(dt.getTime())) return recovery.savedAt;
      return dt.toLocaleString('es-ES', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return recovery.savedAt;
    }
  })();

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#10131A] border border-amber-400/45 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
        <div className="flex items-start gap-3.5 px-6 pt-6 pb-4 bg-amber-500/10 border-b border-amber-400/20">
          <div className="w-11 h-11 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6 text-amber-300" />
          </div>
          <div>
            <h2
              id="recovery-modal-title"
              className="text-lg font-extrabold text-white tracking-tight"
            >
              Recuperar Sesión en Vivo
            </h2>
            <p className="text-xs text-amber-200/90 mt-1 leading-relaxed">
              Pulso detectó un cierre inesperado o corte de energía anterior. Puedes restaurar el
              servicio exactamente donde estaba con un solo clic.
            </p>
          </div>
        </div>

        <div className="px-6 py-5 space-y-3">
          <div className="rounded-xl bg-[#090B10] border border-white/[0.08] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8B93A4]">
                Setlist activo
              </span>
              <span className="text-xs font-bold text-white truncate max-w-[260px]">
                {recovery.setlistName || 'Setlist principal'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8B93A4]">
                <Music2 className="w-3.5 h-3.5 text-amber-400" />
                Canción
              </span>
              <span className="text-xs font-extrabold text-amber-300 truncate max-w-[260px]">
                #{recovery.activeSongIndex + 1} · {recovery.activeSongTitle || 'Sin título'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8B93A4]">
                Tonalidad
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/[0.08] border border-white/[0.12] text-xs font-mono font-bold text-white">
                {recovery.key || 'C'}
                {recovery.transposeSemitones !== 0
                  ? ` (${recovery.transposeSemitones > 0 ? '+' : ''}${recovery.transposeSemitones} st)`
                  : ''}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8B93A4]">
                <Disc3 className="w-3.5 h-3.5 text-cyan-400" />
                Ambient Pad
              </span>
              <span
                className={`text-xs font-bold ${
                  recovery.padState.enabled ? 'text-emerald-300' : 'text-[#8B93A4]'
                }`}
              >
                {recovery.padState.enabled
                  ? `ON · ${recovery.padState.key} (${Math.round(recovery.padState.volume * 100)}%)`
                  : 'Apagado'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8B93A4]">
                <Clock className="w-3.5 h-3.5" />
                Último guardado automático
              </span>
              <span className="text-[11px] font-mono text-[#CBD5E1]">{savedTime}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onDiscard}
              className="inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-[#D1D5DB] cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Descartar e iniciar limpio
            </button>
            <button
              type="button"
              onClick={onRestore}
              className="flex-1 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#090A0D] text-xs font-extrabold tracking-wide shadow-[0_0_24px_rgba(251,191,36,0.3)] cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Recuperar Sesión en Vivo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
