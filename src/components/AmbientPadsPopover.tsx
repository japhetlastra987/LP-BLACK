import { Lock, Power, Sliders, Unlock, X } from 'lucide-react';
import { KEY_NOTES } from '../data/defaultSetlist';
import { ambientPadsEngine } from '../engine/ambientPadsEngine';
import { AmbientPadState, PadStyle } from '../types/audio';

interface AmbientPadsPopoverProps {
  state: AmbientPadState;
  songKey: string;
  onChange: (patch: Partial<AmbientPadState>) => void;
  onOpenPadEq?: () => void;
  onClose: () => void;
}

const PAD_STYLES: { id: PadStyle; label: string }[] = [
  { id: 'warm', label: 'Cálido' },
  { id: 'shimmer', label: 'Shimmer' },
  { id: 'organic', label: 'Orgánico' },
];

export function AmbientPadsPopover({
  state,
  songKey,
  onChange,
  onOpenPadEq,
  onClose,
}: AmbientPadsPopoverProps) {
  const cleanSongRoot = songKey.endsWith('m') ? songKey.slice(0, -1) : songKey;
  const shimmer = state.shimmer ?? 0.35;
  const warmth = state.warmth ?? 0.55;
  const detune = state.detune ?? 7;
  const pan = state.pan ?? 0;
  const stereoWidth = state.stereoWidth ?? 0.72;
  const reverbMix = state.reverbMix ?? 0.52;
  const resonance = state.resonance ?? 1.2;
  const lfoRate = state.lfoRate ?? 0.08;

  return (
    <div
      className="fixed right-4 top-16 z-40 w-[370px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-5rem)] flex flex-col bg-[#13161F]/95 backdrop-blur-xl border border-white/[0.1] rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.65)] overflow-hidden"
      role="dialog"
      aria-label="Módulo de Pads Ambientales"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] bg-white/[0.02] shrink-0">
        <div>
          <h2 className="text-sm font-bold text-white">Pads Ambientales · Escultor Armónico</h2>
          <p className="text-[11px] text-[#8B93A4]">
            Brightness, Shimmer, Warmth, Reverb Hall y Pan estéreo
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenPadEq && (
            <button
              type="button"
              onClick={onOpenPadEq}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[10.5px] font-bold cursor-pointer"
              title="Abrir Ecualizador Paramétrico 6 Bandas para el Pad"
            >
              <Sliders className="w-3 h-3" />
              EQ 6B
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white hover:bg-white/[0.08] transition-all duration-200 cursor-pointer"
            aria-label="Cerrar panel de pads"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto">
        {/* Main Power & Sync Key & Preset Lock */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void ambientPadsEngine.resumeAudio();
              onChange({ enabled: !state.enabled });
            }}
            className={`flex-1 inline-flex items-center justify-center gap-2 h-10 rounded-xl text-xs font-bold border transition-all duration-200 cursor-pointer ${
              state.enabled
                ? 'bg-emerald-500 border-emerald-400 text-[#05110B] shadow-[0_0_20px_rgba(16,185,129,0.3)]'
                : 'bg-white/[0.04] border-white/[0.08] text-[#E5E7EB] hover:bg-white/[0.08]'
            }`}
          >
            <Power className="w-4 h-4" />
            {state.enabled ? `Activo · ${state.key}` : 'Activar Pad'}
          </button>

          <button
            type="button"
            onClick={() => {
              void ambientPadsEngine.resumeAudio();
              onChange({ key: cleanSongRoot });
            }}
            className="h-10 px-3 rounded-xl text-[11px] font-medium bg-white/[0.04] border border-white/[0.08] text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] transition-all whitespace-nowrap cursor-pointer"
            title="Igualar tonalidad a la canción activa"
          >
            Tono ({cleanSongRoot})
          </button>

          <button
            type="button"
            onClick={() => onChange({ presetLocked: !state.presetLocked })}
            className={`h-10 px-2.5 rounded-xl border transition-all cursor-pointer ${
              state.presetLocked
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-white/[0.04] border-white/[0.08] text-[#8B93A4] hover:text-white'
            }`}
            title="Preset Lock: evita que el cambio de canción altere tus frecuencias"
          >
            {state.presetLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>
        </div>

        {/* 12-Key Selector */}
        <div>
          <div className="text-[11px] font-medium text-[#8B93A4] mb-1.5">
            Tonalidad (crossfade suave)
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {KEY_NOTES.map((note) => {
              const selected = state.key === note;
              return (
                <button
                  key={note}
                  type="button"
                  onClick={() => {
                    void ambientPadsEngine.resumeAudio();
                    onChange({ key: note, enabled: true });
                  }}
                  className={`h-8 rounded-xl text-xs font-mono font-bold border transition-all duration-200 cursor-pointer ${
                    selected
                      ? 'bg-amber-500 border-amber-400 text-[#090A0D] shadow-[0_0_16px_rgba(245,158,11,0.3)]'
                      : 'bg-[#0B0D11]/80 border-white/[0.06] text-[#D1D5DB] hover:border-white/[0.2] hover:text-white'
                  }`}
                >
                  {note}
                </button>
              );
            })}
          </div>
        </div>

        {/* Style Selector */}
        <div>
          <div className="text-[11px] font-medium text-[#8B93A4] mb-1.5">Textura Base</div>
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0D11]/80 border border-white/[0.06] rounded-xl">
            {PAD_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onChange({ style: st.id })}
                className={`py-1.5 text-xs font-medium rounded-lg transition-all duration-200 cursor-pointer ${
                  state.style === st.id
                    ? 'bg-white/[0.12] text-white'
                    : 'text-[#8B93A4] hover:text-[#D1D5DB]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Full Harmonic Sculpting Sliders */}
        <div
          className="space-y-3 pt-1"
          style={
            {
              '--fader-glow': '#10B981',
              '--fader-track-tint': 'rgba(16, 185, 129, 0.25)',
            } as React.CSSProperties
          }
        >
          <label className="block">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-[#8B93A4]">Volumen Master Pad</span>
              <span className="font-mono tabular-nums text-[#E5E7EB]">
                {Math.round(state.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={state.volume}
              onChange={(e) => onChange({ volume: parseFloat(e.target.value) })}
              className="stage-fader w-full"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-[#8B93A4]">Brightness (Corte Lowpass)</span>
              <span className="font-mono tabular-nums text-emerald-300">
                {Math.round(Math.max(350, Math.min(2400, 350 + Math.pow(state.brightness, 1.35) * 2050)))} Hz
              </span>
            </div>
            <input
              type="range"
              min={0.02}
              max={1}
              step={0.01}
              value={state.brightness}
              onChange={(e) => onChange({ brightness: parseFloat(e.target.value) })}
              className="stage-fader w-full"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-[#8B93A4]">Shimmer (Octavas Brillantes)</span>
              <span className="font-mono tabular-nums text-sky-300">
                {Math.round(shimmer * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={shimmer}
              onChange={(e) => onChange({ shimmer: parseFloat(e.target.value) })}
              className="stage-fader w-full"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-[#8B93A4]">Warmth (Cuerpo Sub / Graves)</span>
              <span className="font-mono tabular-nums text-amber-300">
                {Math.round(warmth * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={warmth}
              onChange={(e) => onChange({ warmth: parseFloat(e.target.value) })}
              className="stage-fader w-full"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-[#8B93A4]">Reverb Hall (Espacio / Cola)</span>
              <span className="font-mono tabular-nums text-purple-300">
                {Math.round(reverbMix * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={reverbMix}
              onChange={(e) => onChange({ reverbMix: parseFloat(e.target.value) })}
              className="stage-fader w-full"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#8B93A4]">Detune (Chorus)</span>
                <span className="font-mono tabular-nums text-[#E5E7EB]">
                  {detune.toFixed(0)} ct
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                step={0.5}
                value={detune}
                onChange={(e) => onChange({ detune: parseFloat(e.target.value) })}
                className="stage-fader w-full"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#8B93A4]">Resonancia (Q)</span>
                <span className="font-mono tabular-nums text-[#E5E7EB]">
                  {resonance.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={0.3}
                max={4}
                step={0.1}
                value={resonance}
                onChange={(e) => onChange({ resonance: parseFloat(e.target.value) })}
                className="stage-fader w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#8B93A4]">Movimiento LFO</span>
                <span className="font-mono tabular-nums text-[#E5E7EB]">
                  {lfoRate.toFixed(2)} Hz
                </span>
              </div>
              <input
                type="range"
                min={0.02}
                max={0.5}
                step={0.01}
                value={lfoRate}
                onChange={(e) => onChange({ lfoRate: parseFloat(e.target.value) })}
                className="stage-fader w-full"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#8B93A4]">Crossfade</span>
                <span className="font-mono tabular-nums text-[#E5E7EB]">
                  {state.crossfadeSec.toFixed(1)} s
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={6}
                step={0.5}
                value={Math.max(0.5, Math.min(6, state.crossfadeSec))}
                onChange={(e) => onChange({ crossfadeSec: parseFloat(e.target.value) })}
                className="stage-fader w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#8B93A4]">Pan Estéreo (L / R)</span>
                <span className="font-mono tabular-nums text-[#E5E7EB]">
                  {Math.abs(pan) < 0.04
                    ? 'Centro'
                    : pan < 0
                      ? `L ${Math.round(Math.abs(pan) * 100)}`
                      : `R ${Math.round(pan * 100)}`}
                </span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={pan}
                onChange={(e) => onChange({ pan: parseFloat(e.target.value) })}
                className="stage-fader w-full"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#8B93A4]">Amplitud Estéreo</span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {Math.round(stereoWidth * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={stereoWidth}
                onChange={(e) => onChange({ stereoWidth: parseFloat(e.target.value) })}
                className="stage-fader w-full"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
