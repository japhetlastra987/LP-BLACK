import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  MonitorSmartphone,
  Power,
  Radio,
  Wifi,
  X,
} from 'lucide-react';
import { StageServerStatus, StageViewSnapshot } from '../types/audio';

interface StageViewLanModalProps {
  status: StageServerStatus;
  snapshot: StageViewSnapshot;
  configuredPort: number;
  isNative: boolean;
  onStartServer: (port: number) => void;
  onStopServer: () => void;
  onChangePort: (port: number) => void;
  onClose: () => void;
}

export function StageViewLanModal({
  status,
  snapshot,
  configuredPort,
  isNative,
  onStartServer,
  onStopServer,
  onChangePort,
  onClose,
}: StageViewLanModalProps) {
  const [portInput, setPortInput] = useState(String(configuredPort || 8080));
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const activeUrl =
    status.url ||
    (typeof window !== 'undefined' ? window.location.origin : `http://127.0.0.1:${configuredPort}`);

  useEffect(() => {
    setPortInput(String(configuredPort || status.port || 8080));
  }, [configuredPort, status.port]);

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(activeUrl, {
      width: 220,
      margin: 1,
      color: {
        dark: '#090A0D',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeUrl]);

  const handleCopy = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(activeUrl).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      });
    }
  };

  const handleToggleServer = () => {
    if (status.running) {
      onStopServer();
      return;
    }
    const parsed = Math.max(1024, Math.min(65535, Number(portInput) || 8080));
    setPortInput(String(parsed));
    onChangePort(parsed);
    onStartServer(parsed);
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stage-lan-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#10131A] border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-white/[0.08] bg-[#0B0E14]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
              <MonitorSmartphone className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h2 id="stage-lan-title" className="text-base font-extrabold text-white">
                Stage View (Red Local)
              </h2>
              <p className="text-[11px] text-[#8B93A4]">
                Pantalla de confianza en tiempo real para celulares y tablets por WiFi local (HTTP + SSE).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[#9CA3AF] hover:text-white cursor-pointer"
            aria-label="Cerrar Stage View Red Local"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6 items-start">
          {/* QR Column */}
          <div className="flex flex-col items-center gap-3">
            <div className="w-[212px] h-[212px] rounded-2xl bg-white p-2.5 shadow-xl flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`Código QR para abrir Stage View en ${activeUrl}`}
                  className="w-full h-full object-contain rounded-lg"
                />
              ) : (
                <span className="text-xs text-[#374151] font-semibold">Generando QR…</span>
              )}
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#9CA3AF] text-center">
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              Escanea desde la misma red WiFi
            </span>
          </div>

          {/* Controls + Preview Column */}
          <div className="space-y-4 min-w-0">
            {/* Status & Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#090B10] border border-white/[0.08] p-3.5">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    status.running ? 'bg-emerald-400 shadow-[0_0_10px_#34D399]' : 'bg-[#6B7280]'
                  }`}
                />
                <div>
                  <div className="text-xs font-extrabold text-white">
                    {status.running ? 'Servidor activo' : 'Servidor detenido'}
                  </div>
                  <div className="text-[11px] text-[#8B93A4]">
                    {status.running
                      ? 'Transmitiendo en vivo sin bloquear el audio.'
                      : 'Actívalo para compartir la pantalla de escenario.'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleServer}
                className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                  status.running
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200'
                    : 'bg-emerald-400 hover:bg-emerald-300 text-[#04130D]'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {status.running ? 'Detener' : 'Iniciar servidor'}
              </button>
            </div>

            {/* URL & Port */}
            <div className="grid grid-cols-[1fr_92px] gap-2.5">
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-[#8B93A4] mb-1 block">
                  Dirección LAN para músicos
                </label>
                <div className="flex items-center gap-1.5 h-10 px-3 rounded-xl bg-[#090B10] border border-white/[0.12]">
                  <input
                    type="text"
                    readOnly
                    value={activeUrl}
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono font-bold text-amber-300 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.15] text-[10px] font-bold text-white cursor-pointer shrink-0"
                    title="Copiar URL"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-300" />
                        OK
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copiar
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-[#8B93A4] mb-1 block">
                  Puerto
                </label>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={portInput}
                  onChange={(e) => setPortInput(e.target.value)}
                  onBlur={() => {
                    const parsed = Math.max(1024, Math.min(65535, Number(portInput) || 8080));
                    setPortInput(String(parsed));
                    onChangePort(parsed);
                  }}
                  disabled={status.running}
                  className="w-full h-10 px-3 rounded-xl bg-[#090B10] border border-white/[0.12] text-xs font-mono font-bold text-white focus:outline-none focus:border-emerald-400 disabled:opacity-60"
                />
              </div>
            </div>

            {status.lastError && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-200">
                {status.lastError}
              </div>
            )}

            {!isNative && (
              <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 px-3 py-2 text-[11px] text-sky-200">
                Vista previa web: al ejecutar Pulso en escritorio (Tauri), el servidor HTTP/SSE
                nativo en Rust publica esta pantalla en tu red local ({activeUrl}).
              </div>
            )}

            {/* Live Compact Stage Preview */}
            <div className="rounded-xl bg-[#050608] border border-white/[0.1] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                <span className="inline-flex items-center gap-1">
                  <Radio className="w-3 h-3 text-emerald-400" />
                  Vista previa en vivo
                </span>
                <span>
                  {Math.round(snapshot.bpm)} BPM · {snapshot.meter}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">
                    {snapshot.songTitle}
                  </div>
                  <div className="text-xl font-black uppercase tracking-wide text-amber-300 leading-tight mt-0.5">
                    {snapshot.activeSection}
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">
                    {snapshot.barsUntilNext > 0
                      ? `${snapshot.barsUntilNext} comp. → ${snapshot.nextSection}`
                      : snapshot.nextSection || 'Fin de canción'}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-amber-400 text-[#090A0D] text-center shrink-0">
                  <div className="text-[9px] font-extrabold uppercase tracking-wider opacity-75">
                    Tono
                  </div>
                  <div className="text-lg font-black leading-none">{snapshot.songKey}</div>
                </div>
              </div>
              <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-[11px]">
                <span className="text-[#64748B] font-semibold">SIGUIENTE:</span>
                <span className="text-[#E2E8F0] font-bold truncate max-w-[260px]">
                  {snapshot.nextSongTitle}
                  {snapshot.nextSongKey ? ` (${snapshot.nextSongKey})` : ''}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
