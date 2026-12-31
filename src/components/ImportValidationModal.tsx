import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileAudio, X } from 'lucide-react';

export interface PendingMultitrackImport {
  folderName: string;
  files: File[];
  detectedClickFileName: string | null;
  detectedGuideFileName: string | null;
}

interface ImportValidationModalProps {
  pending: PendingMultitrackImport;
  onConfirm: (clickFileName: string | null, guideFileName: string | null) => void;
  onReject: () => void;
}

export function ImportValidationModal({
  pending,
  onConfirm,
  onReject,
}: ImportValidationModalProps) {
  const [clickName, setClickName] = useState<string>(pending.detectedClickFileName ?? '');
  const [guideName, setGuideName] = useState<string>(pending.detectedGuideFileName ?? '');

  const missingClick = !pending.detectedClickFileName;
  const missingGuide = !pending.detectedGuideFileName;
  const canConfirm = Boolean(clickName) && Boolean(guideName);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Validación de Click y Guía"
    >
      <div className="w-full max-w-[540px] bg-[var(--bg-panel)] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between bg-amber-500/10">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-white">Subida pausada: faltan pistas clave</h2>
              <p className="text-[11px] text-amber-200/90">
                Carpeta "{pending.folderName}" ({pending.files.length} archivos compatibles)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReject}
            className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white cursor-pointer"
            aria-label="Rechazar subida"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-[#D1D5DB] leading-relaxed">
            Para importar con sincronía exacta, se rechazó la carga automática porque no se detectó{' '}
            <strong>
              {missingClick && missingGuide
                ? 'ni el Click/Tempo ni la Guía/Cues'
                : missingClick
                  ? 'la pista de Click/Tempo'
                  : 'la pista de Guía/Cues'}
            </strong>
            . Especifica manualmente qué archivo corresponde a cada una o rechaza la subida. Los
            marcadores reales de la pista (INTRO, VERSO, CORO, PUENTE, etc.) se conservan
            automáticamente.
          </p>

          <label className="block space-y-1.5">
            <span className="text-xs font-bold flex items-center gap-1.5">
              {clickName ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              )}
              Pista de Tempo / Click (obligatoria)
            </span>
            <select
              value={clickName}
              onChange={(e) => setClickName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white"
            >
              <option value="" className="bg-[#13161F]">
                — Selecciona el archivo de Click / Tempo —
              </option>
              {pending.files.map((f) => (
                <option key={`clk-${f.name}`} value={f.name} className="bg-[#13161F]">
                  {f.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-bold flex items-center gap-1.5">
              {guideName ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              )}
              Pista de Guía / Cues (obligatoria)
            </span>
            <select
              value={guideName}
              onChange={(e) => setGuideName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white"
            >
              <option value="" className="bg-[#13161F]">
                — Selecciona el archivo de Guía / Cues —
              </option>
              {pending.files.map((f) => (
                <option key={`gui-${f.name}`} value={f.name} className="bg-[#13161F]">
                  {f.name}
                </option>
              ))}
            </select>
          </label>

          <div className="p-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] max-h-28 overflow-y-auto">
            <div className="text-[10px] font-bold text-[#8B93A4] mb-1">
              Archivos detectados (ALAC, FLAC, AIFF, WAV, MP3, AAC, OGG, WMA):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pending.files.map((f) => (
                <span
                  key={f.name}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] text-[10px] text-[#D1D5DB]"
                >
                  <FileAudio className="w-3 h-3 text-amber-400" />
                  {f.name}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onReject}
              className="h-10 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
            >
              Rechazar Subida
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => onConfirm(clickName || null, guideName || null)}
              className="h-10 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#05110B] text-xs font-bold cursor-pointer"
            >
              Confirmar e Importar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
