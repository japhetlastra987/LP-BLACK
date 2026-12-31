import React, { useRef, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Upload, Users, X } from 'lucide-react';
import { encodeRehearsalShareUrl } from '../engine/storage';
import { SetlistBundle } from '../types/audio';

interface ShareRehearsalModalProps {
  bundle: SetlistBundle;
  onRegenerateCode: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onClose: () => void;
}

export function ShareRehearsalModal({
  bundle,
  onRegenerateCode,
  onExportJson,
  onImportJson,
  onClose,
}: ShareRehearsalModalProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinMsg, setJoinMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const shareCode = bundle.shareCode ?? 'PULSO-LIVE-01';
  const shareUrl = encodeRehearsalShareUrl(bundle);

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // clipboard fallback ignored in restricted frames
    }
    if (which === 'code') {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } else {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    if (cleaned === shareCode) {
      setJoinMsg('Ya estás en esta sesión de ensayo local.');
    } else {
      setJoinMsg(
        `Código "${cleaned}" listo. Para sincronizar pistas completas sin nube de pago, importa el archivo JSON compartido por tu director.`
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-label="Compartir Ensayo"
    >
      <div className="w-full max-w-[460px] bg-[#13161F]/95 border border-white/[0.1] rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
              <Users className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Compartir Ensayo</h2>
              <p className="text-[11px] text-[#8B93A4]">
                Comparte el repertorio para que cada músico mute su instrumento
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

        <div className="p-5 space-y-4">
          {/* Unique Session Code */}
          <div className="p-4 rounded-xl bg-[#0B0D12] border border-white/[0.06] flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-medium text-[#8B93A4] mb-1">
                Código de sesión de ensayo
              </div>
              <div className="font-mono text-2xl font-bold tracking-wider text-amber-400 tabular-nums">
                {shareCode}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onRegenerateCode}
                title="Generar nuevo código"
                className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void copyText(shareCode, 'code')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 text-[#090A0D] text-xs font-bold hover:bg-amber-400 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          </div>

          {/* Share Link & JSON Export */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void copyText(shareUrl, 'link')}
              className="py-2.5 px-3 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs font-semibold text-white hover:bg-white/[0.1] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Enlace copiado' : 'Copiar enlace'}
            </button>

            <button
              type="button"
              onClick={onExportJson}
              className="py-2.5 px-3 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs font-semibold text-white hover:bg-white/[0.1] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar JSON
            </button>
          </div>

          {/* Join / Import */}
          <form onSubmit={handleJoinSubmit} className="pt-3 border-t border-white/[0.06] space-y-2.5">
            <div className="text-xs font-semibold text-white">Abrir ensayo compartido</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Ej. PULSO-7K4M-92"
                className="flex-1 px-3 py-2 text-xs font-mono uppercase rounded-xl bg-[#0B0D12] border border-white/[0.08] text-white placeholder:text-[#6B7280] focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white cursor-pointer"
              >
                Abrir
              </button>
            </div>
            {joinMsg && <p className="text-[11px] text-[#9CA3AF]">{joinMsg}</p>}

            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onImportJson(file);
                  onClose();
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full py-2 px-3 rounded-xl border border-dashed border-white/[0.14] text-xs text-[#9CA3AF] hover:text-white hover:border-amber-400/50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar paquete de ensayo (.json)
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
