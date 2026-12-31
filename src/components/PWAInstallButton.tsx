import React, { useState } from 'react';
import { Download, MonitorDown, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide automatically when already installed as standalone app or running inside Tauri desktop
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/45 text-emerald-200 transition-all whitespace-nowrap shrink-0 cursor-pointer"
        title="Instalar Pulso como aplicación independiente en tu PC (sin internet)"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Instalar App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Cómo instalar Pulso en tu dispositivo"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0F131B] border border-white/[0.12] p-6 text-white shadow-[0_28px_80px_rgba(0,0,0,0.8)] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                  <MonitorDown className="w-5 h-5 text-emerald-300" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold tracking-tight">
                    {isIOS ? 'Instalar en iPhone / iPad' : 'Instalar Pulso como App'}
                  </h3>
                  <p className="text-xs text-[#9AA4B6]">
                    Se abre en ventana propia, con ícono y funciona sin internet.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5 text-xs text-[#CBD5E1] bg-[#090C12] border border-white/[0.08] rounded-xl p-4">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-400 text-[#090A0D] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p>
                    Toca el botón <strong className="inline-flex items-center gap-1 text-white"><Share className="w-3 h-3" /> Compartir</strong> en la barra de Safari.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-400 text-[#090A0D] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p>
                    Desliza hacia abajo y toca <strong className="text-white">Añadir a pantalla de inicio</strong>.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-[#CBD5E1] bg-[#090C12] border border-white/[0.08] rounded-xl p-4">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-400 text-[#090A0D] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p>
                    Abre Pulso en <strong className="text-white">Google Chrome</strong> o <strong className="text-white">Microsoft Edge</strong> (si estás en vista previa, ábrelo en una pestaña nueva).
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-400 text-[#090A0D] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p>
                    Haz clic en el ícono de <strong className="text-white">Instalar Pulso</strong> (la pantalla con flecha hacia abajo al final de la barra de dirección) o en <strong className="text-white">Menú (⋮) → Instalar Pulso</strong>.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-400 text-[#090A0D] font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <p>
                    ¡Listo! Aparecerá el ícono de <strong className="text-white">Pulso</strong> en tu Escritorio para abrirlo con doble clic como cualquier programa.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-bold text-white cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
