import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Music2,
  RefreshCw,
  Sliders,
  Sparkles,
  Speaker,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { AUDIO_INTERFACES } from '../data/defaultSetlist';
import { audioEngine } from '../engine/audioEngine';
import {
  AudioEngineConfig,
  AudioInterfaceProfile,
  OutputBusId,
  OutputChannelCount,
  StemRole,
} from '../types/audio';

export type StageRoutingPresetId =
  | 'split_mono'
  | 'multichannel_4'
  | 'multichannel_4_discrete'
  | 'stereo_rehearsal';

export interface OnboardingApplyPayload {
  interfaceId: string;
  driver: AudioInterfaceProfile['driver'];
  outputChannelCount: OutputChannelCount;
  sampleRate: 44100 | 48000;
  bufferSize: 256 | 512;
  presetId: StageRoutingPresetId;
  autoPanEnabled: boolean;
  globalRoutingEnabled: boolean;
  globalRoutingMap: Record<StemRole, OutputBusId>;
  customAuxLabels?: Record<string, string>;
}

/**
 * Resolves the exact discrete output bus (Out 1..4) for the 4-output live band preset:
 * - Out 1: Guías y Click
 * - Out 2: Pads, Strings, Órganos, FX, BGVs, Piano
 * - Out 3: Guitarras y Keys
 * - Out 4: Percusiones, Loops, Synth Bass
 */
export function resolveDiscrete4OutputBus(stemName: string, role: StemRole): OutputBusId {
  const n = stemName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Out 1: Guías y Click
  if (
    role === 'click' ||
    role === 'guide' ||
    /\b(click|clic|metro|metronom|count|guia|guide|cue)\b/.test(n)
  ) {
    return 'out-1';
  }

  // Out 4: Percusiones, Loops, Synth Bass
  if (
    /\b(perc|percusion|percussion|loop|loops|bateria|drum|drums|kick|snare|tom|hat|shaker|tambor|bongo|conga|synth\s*bass|sub\s*bass|bass|bajo|sub|808)\b/.test(
      n
    ) ||
    role === 'drums' ||
    role === 'bass'
  ) {
    return 'out-4';
  }

  // Out 2: Pads, Strings, Órganos, FX, BGVs, Piano
  if (
    /\b(pad|pads|ambient|atmos|string|strings|cuerda|cuerdas|violin|cello|orchestr|organ|organo|hammond|rhodes|fx|sfx|riser|swell|hit|bgv|bgvs|coro|coros|choir|voz|voces|vocal|vocals|piano|grand)\b/.test(
      n
    ) ||
    role === 'pads' ||
    role === 'fx' ||
    role === 'vocals'
  ) {
    return 'out-2';
  }

  // Out 3: Guitarras y Keys
  if (
    /\b(gtr|guitar|guitarra|guitarras|ag|eg|acustic|electr|key|keys|teclado|teclados|clav|arp|lead|brass)\b/.test(
      n
    ) ||
    role === 'guitar' ||
    role === 'keys'
  ) {
    return 'out-3';
  }

  // Remaining synth layers fall into Out 4 (or synth bass) unless matched above
  if (role === 'synth') {
    return 'out-4';
  }
  return 'out-3';
}

interface OnboardingWizardModalProps {
  config: AudioEngineConfig;
  canDismiss?: boolean;
  onComplete: (payload: OnboardingApplyPayload) => void;
  onClose?: () => void;
}

function buildPresetRoutingMap(presetId: StageRoutingPresetId): Record<StemRole, OutputBusId> {
  if (presetId === 'split_mono') {
    return {
      click: 'out-1',
      guide: 'out-1',
      drums: 'out-2',
      bass: 'out-2',
      guitar: 'out-2',
      keys: 'out-2',
      pads: 'out-2',
      synth: 'out-2',
      vocals: 'out-2',
      fx: 'out-2',
    };
  }
  if (presetId === 'multichannel_4') {
    return {
      click: 'out-3',
      guide: 'out-4',
      drums: 'out-1-2',
      bass: 'out-1-2',
      guitar: 'out-1-2',
      keys: 'out-1-2',
      pads: 'out-1-2',
      synth: 'out-1-2',
      vocals: 'out-1-2',
      fx: 'out-1-2',
    };
  }
  if (presetId === 'multichannel_4_discrete') {
    return {
      click: 'out-1',
      guide: 'out-1',
      pads: 'out-2',
      fx: 'out-2',
      vocals: 'out-2',
      guitar: 'out-3',
      keys: 'out-3',
      drums: 'out-4',
      bass: 'out-4',
      synth: 'out-4',
    };
  }
  return {
    click: 'out-1-2',
    guide: 'out-1-2',
    drums: 'out-1-2',
    bass: 'out-1-2',
    guitar: 'out-1-2',
    keys: 'out-1-2',
    pads: 'out-1-2',
    synth: 'out-1-2',
    vocals: 'out-1-2',
    fx: 'out-1-2',
  };
}

function inferInitialPreset(config: AudioEngineConfig): StageRoutingPresetId {
  if (
    config.outputChannelCount >= 4 &&
    config.globalRoutingMap?.click === 'out-1' &&
    config.globalRoutingMap?.pads === 'out-2' &&
    config.globalRoutingMap?.guitar === 'out-3' &&
    config.globalRoutingMap?.drums === 'out-4'
  ) {
    return 'multichannel_4_discrete';
  }
  if (config.autoPanEnabled || config.outputChannelCount === 2) {
    return config.globalRoutingMap?.click === 'out-1' && config.globalRoutingMap?.drums === 'out-2'
      ? 'split_mono'
      : 'stereo_rehearsal';
  }
  if (config.outputChannelCount >= 4) return 'multichannel_4';
  return 'stereo_rehearsal';
}

export function OnboardingWizardModal({
  config,
  canDismiss = false,
  onComplete,
  onClose,
}: OnboardingWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [interfaces, setInterfaces] = useState<AudioInterfaceProfile[]>(AUDIO_INTERFACES);
  const [isScanning, setIsScanning] = useState(false);
  const [scanHint, setScanHint] = useState<string | null>(null);

  const [interfaceId, setInterfaceId] = useState<string>(config.interfaceId || AUDIO_INTERFACES[0].id);
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(
    config.sampleRate === 44100 ? 44100 : 48000
  );
  const [bufferSize, setBufferSize] = useState<256 | 512>(
    config.bufferSize === 512 ? 512 : 256
  );
  const [presetId, setPresetId] = useState<StageRoutingPresetId>(() => inferInitialPreset(config));

  const [activeBeat, setActiveBeat] = useState(0);
  const [isPlayingPad, setIsPlayingPad] = useState(false);
  const [lastSoundTestMsg, setLastSoundTestMsg] = useState<string | null>(null);
  const activeClickRef = useRef<{ stop: () => void } | null>(null);
  const activePadRef = useRef<{ stop: () => void } | null>(null);

  const selectedIface = useMemo(
    () => interfaces.find((i) => i.id === interfaceId) ?? interfaces[0],
    [interfaces, interfaceId]
  );

  const refreshInterfaces = async () => {
    setIsScanning(true);
    setScanHint(null);
    try {
      const detected = await nativeAudioBridge.detectAudioInterfaces();
      if (Array.isArray(detected) && detected.length > 0) {
        setInterfaces(detected);
        if (!detected.some((d) => d.id === interfaceId)) {
          setInterfaceId(detected[0].id);
        }
        setScanHint(`${detected.length} dispositivo(s) de salida detectado(s).`);
      } else {
        setScanHint('Usando lista estándar de interfaces compatibles.');
      }
    } catch {
      setScanHint('No se pudo consultar cpal; usando lista estándar.');
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    void refreshInterfaces();
    return () => {
      activeClickRef.current?.stop();
      activePadRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopTestAudio = () => {
    activeClickRef.current?.stop();
    activeClickRef.current = null;
    activePadRef.current?.stop();
    activePadRef.current = null;
    setActiveBeat(0);
    setIsPlayingPad(false);
  };

  const handleTestClick = () => {
    activeClickRef.current?.stop();
    const pan = presetId === 'split_mono' ? -1 : 0;
    const channelText =
      presetId === 'split_mono'
        ? 'Canal Izquierdo (L / Out 1)'
        : presetId === 'multichannel_4_discrete'
          ? 'Salida 1 (Guías y Click) · Vista previa estéreo'
          : presetId === 'multichannel_4'
            ? 'Salidas 3-4 (Click/Guía) · Vista previa estéreo'
            : 'Salida Estéreo (Out 1-2)';
    setLastSoundTestMsg(`Reproduciendo 4 tiempos → ${channelText}`);
    activeClickRef.current = audioEngine.playOnboardingClickTest(
      config.clickSoundStyle ?? 'rim',
      pan,
      (beat) => {
        setActiveBeat(beat);
        if (beat === 0) activeClickRef.current = null;
      }
    );
  };

  const handleTestPad = () => {
    if (isPlayingPad && activePadRef.current) {
      activePadRef.current.stop();
      activePadRef.current = null;
      setIsPlayingPad(false);
      return;
    }
    activePadRef.current?.stop();
    const pan = presetId === 'split_mono' ? 1 : 0;
    const channelText =
      presetId === 'split_mono'
        ? 'Canal Derecho (R / Out 2)'
        : presetId === 'multichannel_4_discrete'
          ? 'Salida 2 (Pads, Strings, Órganos, FX, BGVs, Piano)'
          : 'Salida Estéreo Principal (Out 1-2)';
    setIsPlayingPad(true);
    setLastSoundTestMsg(`Reproduciendo Pad de prueba (Do Mayor 9) → ${channelText}`);
    activePadRef.current = audioEngine.playOnboardingPadTest(pan, () => {
      setIsPlayingPad(false);
      activePadRef.current = null;
    });
  };

  const handleFinish = () => {
    stopTestAudio();
    const is4Ch = presetId === 'multichannel_4' || presetId === 'multichannel_4_discrete';
    const outputChannelCount: OutputChannelCount =
      presetId === 'split_mono'
        ? 2
        : is4Ch
          ? ((selectedIface.channelCount >= 4 ? selectedIface.channelCount : 4) as OutputChannelCount)
          : ((selectedIface.channelCount >= 2 ? selectedIface.channelCount : 2) as OutputChannelCount);

    const customAuxLabels =
      presetId === 'multichannel_4_discrete'
        ? {
            'out-1': 'Guías y Click',
            'out-2': 'Pads, Strings, Órganos, FX, BGVs, Piano',
            'out-3': 'Guitarras y Keys',
            'out-4': 'Percusiones, Loops, Synth Bass',
          }
        : undefined;

    onComplete({
      interfaceId: selectedIface.id,
      driver: selectedIface.driver,
      outputChannelCount,
      sampleRate,
      bufferSize,
      presetId,
      autoPanEnabled: presetId === 'split_mono',
      globalRoutingEnabled: true,
      globalRoutingMap: buildPresetRoutingMap(presetId),
      customAuxLabels,
    });
  };

  const latencyMs = ((bufferSize / sampleRate) * 1000).toFixed(1);

  const routingCards: Array<{
    id: StageRoutingPresetId;
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
    outputs: Array<{ text: string; toneClass: string }>;
  }> = [
    {
      id: 'split_mono',
      title: 'Modo Audífonos / Cable Y (Split Mono)',
      subtitle: 'Ideal para tocar con laptop directa o interfaz de 2 salidas.',
      badge: 'Más rápido',
      icon: Headphones,
      accentClass: 'border-amber-400/60 bg-amber-500/10',
      outputs: [
        { text: 'Out 1 (L) → Click y Guía', toneClass: 'text-amber-200' },
        { text: 'Out 2 (R) → Música / Secuencia', toneClass: 'text-cyan-200' },
      ],
    },
    {
      id: 'multichannel_4_discrete',
      title: '4 Salidas Independientes (Subgrupos Mono)',
      subtitle: 'Separa la banda en 4 envíos directos hacia la consola FOH/Monitores.',
      badge: 'Mezcla Pro 4 CH',
      icon: Sliders,
      accentClass: 'border-fuchsia-400/60 bg-fuchsia-500/10',
      outputs: [
        { text: 'Out 1 → Guías y Click', toneClass: 'text-rose-200' },
        { text: 'Out 2 → Pads, Strings, Órganos, FX, BGVs, Piano', toneClass: 'text-emerald-200' },
        { text: 'Out 3 → Guitarras y Keys', toneClass: 'text-amber-200' },
        { text: 'Out 4 → Percusiones, Loops, Synth Bass', toneClass: 'text-cyan-200' },
      ],
    },
    {
      id: 'multichannel_4',
      title: 'Interfaz Multicanal (Estéreo 1-2 + Click 3-4)',
      subtitle: 'Música en estéreo limpio para el público y monitoreo separado.',
      badge: 'Recomendado en vivo',
      icon: Sliders,
      accentClass: 'border-cyan-400/60 bg-cyan-500/10',
      outputs: [
        { text: 'Out 1-2 → Música Estéreo (PA)', toneClass: 'text-cyan-200' },
        { text: 'Out 3-4 → Click y Guía dedicados', toneClass: 'text-amber-200' },
      ],
    },
    {
      id: 'stereo_rehearsal',
      title: 'Modo Ensayo / Estéreo Estándar',
      subtitle: 'Todo mezclado en estéreo para audífonos o bocinas de ensayo.',
      badge: 'Ensayo',
      icon: Speaker,
      accentClass: 'border-emerald-400/60 bg-emerald-500/10',
      outputs: [
        { text: 'Out 1-2 → Click + Guía', toneClass: 'text-amber-200' },
        { text: 'Out 1-2 → Música / Secuencia', toneClass: 'text-cyan-200' },
      ],
    },
  ];

  const stepsMeta = [
    { num: 1 as const, label: 'Interfaz y Rendimiento' },
    { num: 2 as const, label: 'Ruteo de Escenario' },
    { num: 3 as const, label: 'Prueba de Sonido' },
  ];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Asistente de Configuración de Audio de Pulso"
    >
      <div className="w-full max-w-[760px] max-h-[90vh] flex flex-col bg-[#0F131B] border border-white/[0.12] rounded-2xl shadow-[0_32px_100px_rgba(0,0,0,0.85)] overflow-hidden text-white">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-white/[0.08] bg-gradient-to-r from-amber-500/[0.08] via-transparent to-cyan-500/[0.08]">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/45 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-white">
                  Bienvenido a Pulso v1.0
                </h2>
                <p className="text-xs text-[#9AA4B6]">
                  Deja lista tu interfaz de audio y salidas de escenario en menos de 1 minuto.
                </p>
              </div>
            </div>
            {canDismiss && onClose && (
              <button
                type="button"
                onClick={() => {
                  stopTestAudio();
                  onClose();
                }}
                className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                aria-label="Cerrar asistente"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Step indicators */}
          <div className="grid grid-cols-3 gap-2 mt-4">
            {stepsMeta.map((s) => {
              const active = step === s.num;
              const done = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => {
                    stopTestAudio();
                    setStep(s.num);
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-white/[0.1] border-amber-400/60 text-white'
                      : done
                        ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
                        : 'bg-white/[0.02] border-white/[0.06] text-[#7D8798] hover:text-white/80'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      active
                        ? 'bg-amber-400 text-[#0B0D11]'
                        : done
                          ? 'bg-emerald-400 text-[#0B0D11]'
                          : 'bg-white/[0.08] text-[#9AA4B6]'
                    }`}
                  >
                    {done ? <Check className="w-3 h-3" /> : s.num}
                  </span>
                  <span className="text-[11px] font-semibold truncate">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#B8C0D0]">
                    Dispositivo de salida activo (cpal)
                  </label>
                  <button
                    type="button"
                    onClick={() => void refreshInterfaces()}
                    disabled={isScanning}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] font-semibold text-cyan-200 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${isScanning ? 'animate-spin' : ''}`} />
                    {isScanning ? 'Buscando…' : 'Volver a detectar'}
                  </button>
                </div>
                <select
                  value={interfaceId}
                  onChange={(e) => setInterfaceId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#090C12] border border-white/[0.14] text-sm text-white focus:outline-none focus:border-amber-400/70 cursor-pointer"
                >
                  {interfaces.map((iface) => (
                    <option key={iface.id} value={iface.id} className="bg-[#13161F]">
                      {iface.name} — {iface.driver} ({iface.channelCount} canales)
                    </option>
                  ))}
                </select>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B93A4]">
                  <span>{selectedIface.connection}</span>
                  {scanHint && <span className="text-emerald-300">{scanHint}</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#B8C0D0] block">
                    Frecuencia de muestreo
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {([44100, 48000] as const).map((sr) => {
                      const active = sampleRate === sr;
                      return (
                        <button
                          key={sr}
                          type="button"
                          onClick={() => setSampleRate(sr)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-cyan-400 bg-cyan-500/15 text-white shadow-[0_0_20px_rgba(6,182,212,0.18)]'
                              : 'border-white/[0.1] bg-white/[0.03] text-[#9AA4B6] hover:text-white'
                          }`}
                        >
                          <div className="text-sm font-mono font-bold">{sr / 1000} kHz</div>
                          <div className="text-[11px] opacity-80 mt-0.5">
                            {sr === 48000 ? 'Estándar en vivo' : 'Compatible CD'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#B8C0D0] block">
                    Tamaño de buffer recomendado
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { size: 256 as const, desc: 'Baja latencia' },
                        { size: 512 as const, desc: 'Máxima estabilidad' },
                      ] as const
                    ).map((opt) => {
                      const active = bufferSize === opt.size;
                      return (
                        <button
                          key={opt.size}
                          type="button"
                          onClick={() => setBufferSize(opt.size)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-amber-400 bg-amber-500/15 text-white shadow-[0_0_20px_rgba(245,158,11,0.18)]'
                              : 'border-white/[0.1] bg-white/[0.03] text-[#9AA4B6] hover:text-white'
                          }`}
                        >
                          <div className="text-sm font-mono font-bold">{opt.size} samples</div>
                          <div className="text-[11px] opacity-80 mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#9AA4B6]">
                  Latencia estimada del buffer:{' '}
                  <strong className="font-mono text-emerald-300">{latencyMs} ms</strong>
                </span>
                <span className="text-[#7D8798] font-mono text-[11px]">
                  {selectedIface.driver} · {sampleRate} Hz · {bufferSize} smp
                </span>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Elige tu configuración rápida de salidas (1 clic)
                </h3>
                <p className="text-xs text-[#9AA4B6] mt-0.5">
                  Podrás cambiar salidas individuales por pista en cualquier momento desde el Mezclador o Ajustes.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {routingCards.map((card) => {
                  const Icon = card.icon;
                  const active = presetId === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setPresetId(card.id)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        active
                          ? `${card.accentClass} shadow-lg`
                          : 'border-white/[0.09] bg-white/[0.025] hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-start gap-3.5">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                            active
                              ? 'bg-white/[0.12] border-white/[0.25] text-white'
                              : 'bg-[#0A0D13] border-white/[0.08] text-[#9AA4B6]'
                          }`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-white">{card.title}</span>
                            <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-md bg-white/[0.08] text-white/90">
                              {card.badge}
                            </span>
                          </div>
                          <p className="text-xs text-[#9AA4B6] mt-1">{card.subtitle}</p>
                          <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] font-mono">
                            {card.outputs.map((out) => (
                              <span
                                key={out.text}
                                className={`px-2.5 py-1 rounded-lg bg-[#090C12]/80 border border-white/[0.1] ${out.toneClass}`}
                              >
                                {out.text}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-1 ${
                            active ? 'border-white bg-white text-[#0B0D11]' : 'border-white/[0.25]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold text-white">Prueba de sonido instantánea</h3>
                <p className="text-xs text-[#9AA4B6] mt-0.5">
                  Verifica que tus audífonos y bocinas reciban cada señal en el lado correcto antes del ensayo.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={handleTestClick}
                  className={`group p-5 rounded-2xl border text-left transition-all cursor-pointer ${
                    activeBeat > 0
                      ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_28px_rgba(245,158,11,0.28)]'
                      : 'bg-[#090C12] border-amber-400/35 hover:bg-amber-500/10 hover:border-amber-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/45 flex items-center justify-center">
                      <Volume2 className="w-5 h-5 text-amber-300" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4].map((b) => (
                        <span
                          key={b}
                          className={`w-6 h-6 rounded-lg font-mono text-xs font-bold flex items-center justify-center border transition-all ${
                            activeBeat === b
                              ? b === 1
                                ? 'bg-amber-400 border-amber-300 text-[#0B0D11] scale-110'
                                : 'bg-cyan-400 border-cyan-300 text-[#0B0D11] scale-110'
                              : 'bg-white/[0.04] border-white/[0.1] text-[#7D8798]'
                          }`}
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mt-4 text-base font-bold text-white">Probar Click (4 tiempos)</div>
                  <div className="text-xs text-[#9AA4B6] mt-1">
                    {presetId === 'split_mono'
                      ? 'Envía 4 golpes solo al canal Izquierdo (L).'
                      : presetId === 'multichannel_4_discrete'
                        ? 'Simula el pulso de Click y Guías para Out 1.'
                        : presetId === 'multichannel_4'
                          ? 'Simula el pulso de metrónomo para Out 3-4.'
                          : 'Envía 4 golpes en estéreo (Out 1-2).'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleTestPad}
                  className={`group p-5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isPlayingPad
                      ? 'bg-cyan-500/20 border-cyan-400 shadow-[0_0_28px_rgba(6,182,212,0.28)]'
                      : 'bg-[#090C12] border-cyan-400/35 hover:bg-cyan-500/10 hover:border-cyan-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-11 h-11 rounded-xl bg-cyan-500/20 border border-cyan-400/45 flex items-center justify-center">
                      {isPlayingPad ? (
                        <Waves className="w-5 h-5 text-cyan-200 animate-pulse" />
                      ) : (
                        <Music2 className="w-5 h-5 text-cyan-300" />
                      )}
                    </div>
                    <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg bg-white/[0.06] text-cyan-200">
                      {isPlayingPad ? 'Sonando…' : 'Cmaj9 · 3s'}
                    </span>
                  </div>
                  <div className="mt-4 text-base font-bold text-white">Probar Música / Pad</div>
                  <div className="text-xs text-[#9AA4B6] mt-1">
                    {presetId === 'split_mono'
                      ? 'Envía un pad cálido solo al canal Derecho (R).'
                      : presetId === 'multichannel_4_discrete'
                        ? 'Simula Pads, Strings, Órganos, FX, BGVs y Piano en Out 2.'
                        : 'Envía un pad cálido estéreo a Out 1-2.'}
                  </div>
                </button>
              </div>

              {lastSoundTestMsg && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3.5 py-2 text-xs text-emerald-200 font-medium">
                  {lastSoundTestMsg}
                </div>
              )}

              {/* Summary strip */}
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase text-[#7D8798] font-bold">Interfaz</div>
                  <div className="text-white font-semibold truncate mt-0.5">{selectedIface.name}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#7D8798] font-bold">Calidad</div>
                  <div className="text-cyan-200 font-mono font-semibold mt-0.5">
                    {sampleRate / 1000} kHz · {bufferSize}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#7D8798] font-bold">Latencia</div>
                  <div className="text-emerald-300 font-mono font-semibold mt-0.5">
                    ~{latencyMs} ms
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#7D8798] font-bold">Ruteo</div>
                  <div className="text-amber-200 font-semibold mt-0.5 truncate">
                    {presetId === 'split_mono'
                      ? 'Cable Y (L/R)'
                      : presetId === 'multichannel_4_discrete'
                        ? '4 Salidas Mono'
                        : presetId === 'multichannel_4'
                          ? 'Multicanal 4+'
                          : 'Estéreo 1-2'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-[#0B0E14] flex items-center justify-between gap-3">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  stopTestAudio();
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                Anterior
              </button>
            ) : (
              <span className="text-[11px] text-[#7D8798]">
                Puedes volver a abrir este asistente en Ajustes.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => {
                  stopTestAudio();
                  setStep((s) => (s === 1 ? 2 : 3));
                }}
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0D11] text-xs font-extrabold cursor-pointer shadow-[0_0_18px_rgba(245,158,11,0.3)]"
              >
                Siguiente
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06120D] text-xs font-extrabold cursor-pointer shadow-[0_0_18px_rgba(16,185,129,0.35)]"
              >
                <Check className="w-4 h-4" />
                Finalizar y Empezar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
