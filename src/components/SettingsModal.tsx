import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Cable,
  Download,
  FolderDown,
  FolderUp,
  Laptop,
  Lightbulb,
  Mic,
  MonitorPlay,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import { AUDIO_INTERFACES, buildOutputBuses } from '../data/defaultSetlist';
import {
  DEFAULT_QLC_CONFIG,
  sendQlcSceneCue,
  triggerQlcBlackoutCue,
} from '../engine/qlcBridge';
import { checkForAppUpdate } from '../engine/updaterService';
import {
  AppTheme,
  AudioEngineConfig,
  AudioInterfaceProfile,
  ClickSoundStyle,
  JumpQuantize,
  MeterVisualStyle,
  QlcStatus,
  SyncRole,
  WaveformVisualStyle,
} from '../types/audio';
import { VuMeter } from './VuMeter';

interface SettingsModalProps {
  config: AudioEngineConfig;
  customAuxLabels: Record<string, string>;
  shareCode: string;
  onUpdateConfig: (patch: Partial<AudioEngineConfig>) => void;
  onSelectInterface: (interfaceId: string) => void;
  onUpdateAuxLabel: (busId: string, label: string) => void;
  onResetAuxLabels: () => void;
  onPreviewClick: (style: ClickSoundStyle) => void;
  onLoadDemoProject?: () => void;
  midiLearnMode?: boolean;
  onToggleMidiLearnMode?: () => void;
  onExportPortableShow?: () => void;
  onImportPortableShow?: () => void;
  portableShowStatus?: string | null;
  qlcStatus?: QlcStatus;
  qlcBusy?: boolean;
  onQlcConnect?: () => Promise<void> | void;
  onQlcDisconnect?: () => Promise<void> | void;
  onQlcToggleAutoConnect?: (enabled: boolean) => Promise<void> | void;
  onOpenOnboardingWizard?: () => void;
  onClose: () => void;
}

const JUMP_OPTIONS: { id: JumpQuantize; label: string }[] = [
  { id: 'instant', label: 'Instantáneo' },
  { id: '1bar', label: 'Siguiente Compás (1 Bar)' },
  { id: '2bars', label: 'En 2 Compases (2 Bars)' },
  { id: 'end-section', label: 'Fin de Sección (End of Section)' },
];

const CUE_VOICES = [
  'Felipe (Español)',
  'Paulina (Español)',
  'Mónica (Español Neutro)',
  'Samantha (English)',
  'David (English)',
];

const CLICK_SOUNDS: { id: ClickSoundStyle; label: string }[] = [
  { id: 'rim', label: 'Rim (Clásico Estudio)' },
  { id: 'woodblock', label: 'Woodblock (Madera)' },
  { id: 'beep', label: 'Beep (Seno Limpio)' },
  { id: 'cowbell', label: 'Cowbell (En Vivo)' },
  { id: 'electronic', label: 'Electronic (Percusivo)' },
];

const THEMES: { id: AppTheme; label: string; bg: string; swatch: string }[] = [
  { id: 'auto', label: 'Auto', bg: '#1E293B', swatch: '#64748B' },
  { id: 'dark', label: 'Oscuro Studio', bg: '#0B0D11', swatch: '#F59E0B' },
  { id: 'light', label: 'Claro Escenario', bg: '#EEF2F7', swatch: '#0284C7' },
  { id: 'contrast', label: 'Alto Contraste', bg: '#000000', swatch: '#22D3EE' },
  { id: 'midnight', label: 'Midnight Azul', bg: '#060B18', swatch: '#38BDF8' },
  { id: 'amber', label: 'Ámbar Warm', bg: '#130E09', swatch: '#FBBF24' },
  { id: 'rustic', label: 'Rústico Madera', bg: '#16100B', swatch: '#D97706' },
  { id: 'neon', label: 'Artístico Neón', bg: '#070612', swatch: '#EC4899' },
  { id: 'nordic', label: 'Minimalista Nórdico', bg: '#E7ECEF', swatch: '#0F766E' },
  { id: 'vintage', label: 'Vintage Analógico', bg: '#181712', swatch: '#C9A24B' },
  { id: 'emerald', label: 'Esmeralda Catedral', bg: '#061410', swatch: '#10B981' },
];

const ALL_THEME_CLASSES = [
  'theme-dark',
  'theme-light',
  'theme-contrast',
  'theme-midnight',
  'theme-amber',
  'theme-rustic',
  'theme-neon',
  'theme-nordic',
  'theme-vintage',
  'theme-emerald',
];

const WAVEFORM_STYLES: { id: WaveformVisualStyle; label: string }[] = [
  { id: 'daw-solid', label: 'DAW Sólido' },
  { id: 'rectified', label: 'Rectificado (Media Onda)' },
  { id: 'led-bars', label: 'Barras Espectrales LED' },
  { id: 'vector-outline', label: 'Contorno Vectorial' },
];

const METER_STYLES: { id: MeterVisualStyle; label: string }[] = [
  { id: 'led-segmented', label: 'LED Segmentado Clásico' },
  { id: 'continuous-gradient', label: 'Barra Continua Gradiente' },
  { id: 'dual-rms-peak', label: 'Dual RMS + Peak' },
  { id: 'high-contrast', label: 'Alto Contraste Minimalista' },
];

const PEAK_HOLD_OPTIONS: { ms: number; label: string }[] = [
  { ms: 500, label: '0.5s (Rápido)' },
  { ms: 1200, label: '1.2s (Estudio)' },
  { ms: 1500, label: '1.5s (Consola)' },
  { ms: 3000, label: '3.0s (Largo)' },
  { ms: 0, label: 'Infinito (Hold Manual)' },
];

type SettingsTab = 'general' | 'aux' | 'sync' | 'guide';

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 rounded-full border transition-all duration-200 cursor-pointer ${
        checked
          ? 'bg-cyan-500 border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.35)]'
          : 'bg-white/[0.08] border-white/[0.12]'
      }`}
    >
      <span
        className={`inline-block h-5.5 w-5.5 rounded-full bg-white shadow transform transition-transform duration-200 mt-[2px] ${
          checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export function SettingsModal({
  config,
  customAuxLabels,
  shareCode,
  onUpdateConfig,
  onSelectInterface,
  onUpdateAuxLabel,
  onResetAuxLabels,
  onPreviewClick,
  onLoadDemoProject,
  midiLearnMode = false,
  onToggleMidiLearnMode,
  onExportPortableShow,
  onImportPortableShow,
  portableShowStatus,
  qlcStatus,
  qlcBusy = false,
  onQlcConnect,
  onQlcDisconnect,
  onQlcToggleAutoConnect,
  onOpenOnboardingWizard,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [detectedInterfaces, setDetectedInterfaces] = useState<AudioInterfaceProfile[] | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectStatus, setDetectStatus] = useState<string | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [micRefreshNote, setMicRefreshNote] = useState<string | null>(null);
  const [diagLog, setDiagLog] = useState<string>('');
  const [diagLoading, setDiagLoading] = useState(false);
  const [qlcTesting, setQlcTesting] = useState(false);
  const [qlcTestStatus, setQlcTestStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const qlcCfg = config.qlcOsc ?? DEFAULT_QLC_CONFIG;

  const updateQlcConfig = (patch: Partial<typeof qlcCfg>) => {
    onUpdateConfig({ qlcOsc: { ...qlcCfg, ...patch } });
  };

  const handleTestQlcOsc = async () => {
    setQlcTesting(true);
    setQlcTestStatus(null);
    const res = await sendQlcSceneCue(qlcCfg, '/pulso/scene/1', true);
    setQlcTestStatus({ ok: res.ok, text: res.message });
    setQlcTesting(false);
  };

  const handleTestQlcBlackout = async () => {
    setQlcTesting(true);
    setQlcTestStatus(null);
    const res = await triggerQlcBlackoutCue(qlcCfg, true);
    setQlcTestStatus({ ok: res.ok, text: res.message });
    setQlcTesting(false);
  };

  const refreshDiagnosticsLog = async () => {
    setDiagLoading(true);
    try {
      const content = await nativeAudioBridge.readDiagnosticsLog(200);
      setDiagLog(content);
    } finally {
      setDiagLoading(false);
    }
  };

  const handleDownloadDiagLog = () => {
    const blob = new Blob([diagLog || 'Sin eventos registrados.\n'], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pulso_diagnostics.log';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearDiagLog = async () => {
    await nativeAudioBridge.clearDiagnosticsLog();
    setDiagLog('');
  };

  const loadAudioInputs = async (requestPermission = false) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      setMicRefreshNote('Este navegador no expone dispositivos de micrófono.');
      return;
    }
    try {
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        const tmp = await navigator.mediaDevices.getUserMedia({ audio: true });
        tmp.getTracks().forEach((tr) => tr.stop());
      }
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list.filter((d) => d.kind === 'audioinput');
      setAudioInputs(mics);
      setMicRefreshNote(
        mics.length > 0 ? `${mics.length} entrada(s) detectada(s).` : 'Sin micrófonos detectados.'
      );
    } catch {
      setMicRefreshNote('Permiso de micrófono no concedido.');
    }
  };

  useEffect(() => {
    void loadAudioInputs(false);
    void refreshDiagnosticsLog();
  }, []);

  const handleCheckUpdate = async () => {
    setIsCheckingUpdate(true);
    setUpdateMessage('Buscando actualizaciones...');
    const res = await checkForAppUpdate({
      autoInstall: true,
      onProgress: (msg) => setUpdateMessage(msg),
    });
    setUpdateMessage(res.message);
    setIsCheckingUpdate(false);
  };

  const interfaceList = detectedInterfaces && detectedInterfaces.length > 0
    ? detectedInterfaces
    : AUDIO_INTERFACES;
  const activeIface =
    interfaceList.find((i) => i.id === config.interfaceId) ?? interfaceList[0];
  const outputBuses = buildOutputBuses(config.outputChannelCount, customAuxLabels);

  const handleDetectInterfaces = async () => {
    setIsDetecting(true);
    setDetectStatus(null);
    try {
      const list = await nativeAudioBridge.detectAudioInterfaces();
      if (Array.isArray(list) && list.length > 0) {
        setDetectedInterfaces(list);
        setDetectStatus(
          `${list.length} interfaz(es) detectada(s) (ASIO / WASAPI / CoreAudio / JACK)`
        );
      } else {
        setDetectStatus('No se encontraron interfaces adicionales.');
      }
    } catch {
      setDetectStatus('No se pudo consultar el motor nativo de audio.');
    } finally {
      setIsDetecting(false);
    }
  };

  const fadeSec = config.fadeOutSeconds ?? 5;
  const transSec = config.transitionDurationSec ?? 5;
  const clickStyle = config.clickSoundStyle ?? 'rim';
  const cueVoice = config.cueVoiceName ?? 'Felipe (Español)';
  const theme = config.appTheme ?? 'dark';
  const syncRole: SyncRole = config.syncRole ?? 'standalone';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="w-full max-w-[680px] max-h-[88vh] flex flex-col bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded-2xl shadow-[0_30px_90px_rgba(0,0,0,0.75)] overflow-hidden transition-colors duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-[var(--text-primary)] tracking-tight">Ajustes (Settings)</h2>
            <div className="flex flex-wrap items-center gap-1 bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-xl p-0.5">
              {(
                [
                  { id: 'general', label: 'General', icon: Sliders },
                  { id: 'aux', label: `Salidas / AUX (${config.outputChannelCount})`, icon: Cable },
                  { id: 'sync', label: 'Master / Receptora', icon: Laptop },
                  { id: 'guide', label: 'Guía Escenario', icon: BookOpen },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      tab === t.id
                        ? 'bg-white/[0.12] text-white'
                        : 'text-[#8B93A4] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            aria-label="Cerrar ajustes"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto px-6 py-3 divide-y divide-white/[0.07]">
          {tab === 'general' && (
            <>
              {/* Onboarding Audio Setup Wizard launcher */}
              {onOpenOnboardingWizard && (
                <div className="py-3.5">
                  <div className="rounded-2xl bg-gradient-to-r from-amber-500/[0.12] to-cyan-500/[0.08] border border-amber-400/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-amber-300" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white">Asistente de Configuración</div>
                        <div className="text-xs text-[#A5B0C2]">
                          Reconfigura tu interfaz de audio, presets de salidas y prueba de sonido guiada en 3 pasos.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOnboardingWizard();
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0D11] text-xs font-extrabold whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Abrir Asistente
                    </button>
                  </div>
                </div>
              )}

              {/* Jump time */}
              <div className="flex items-center justify-between gap-4 py-4">
                <span className="text-sm font-semibold text-white">Jump time (Salto de sección)</span>
                <select
                  value={config.quantizeMode}
                  onChange={(e) => onUpdateConfig({ quantizeMode: e.target.value as JumpQuantize })}
                  className="w-60 h-10 px-3 rounded-xl bg-white/[0.07] border border-white/[0.1] text-sm text-white focus:outline-none cursor-pointer"
                >
                  {JUMP_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id} className="bg-[#13161F]">
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Cue Sound */}
              <div className="flex items-center justify-between gap-4 py-4">
                <span className="text-sm font-semibold text-white">Cue Sound (Voz de Guía)</span>
                <select
                  value={cueVoice}
                  onChange={(e) => {
                    const name = e.target.value;
                    onUpdateConfig({
                      cueVoiceName: name,
                      guideLanguage: name.toLowerCase().includes('english') ? 'en' : 'es',
                    });
                  }}
                  className="w-60 h-10 px-3 rounded-xl bg-white/[0.07] border border-white/[0.1] text-sm text-white focus:outline-none cursor-pointer"
                >
                  {CUE_VOICES.map((v) => (
                    <option key={v} value={v} className="bg-[#13161F]">
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {/* Click Sound */}
              <div className="flex items-center justify-between gap-4 py-4">
                <span className="text-sm font-semibold text-white">Click Sound (Metrónomo)</span>
                <div className="flex items-center gap-2">
                  <select
                    value={clickStyle}
                    onChange={(e) =>
                      onUpdateConfig({ clickSoundStyle: e.target.value as ClickSoundStyle })
                    }
                    className="w-48 h-10 px-3 rounded-xl bg-white/[0.07] border border-white/[0.1] text-sm text-white focus:outline-none cursor-pointer"
                  >
                    {CLICK_SOUNDS.map((c) => (
                      <option key={c.id} value={c.id} className="bg-[#13161F]">
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onPreviewClick(clickStyle)}
                    className="h-10 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    title="Escuchar prueba del sonido de click"
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Appearance / 10 Visual Themes */}
              <div className="py-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <span className="text-sm font-semibold text-[var(--text-primary)] block">
                      Apariencia (10 Temas Visuales)
                    </span>
                    <span className="text-xs text-[#8B93A4]">
                      Cambia colores, paneles, bordes y contraste sin afectar las formas de onda ni medidores.
                    </span>
                  </div>
                  <span className="text-[11px] font-mono font-bold uppercase text-[var(--accent-color)]">
                    {THEMES.find((t) => t.id === theme)?.label ?? theme}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {THEMES.map((t) => {
                    const active = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          const html = document.documentElement;
                          html.classList.remove(...ALL_THEME_CLASSES);
                          const resolved =
                            t.id === 'auto'
                              ? window.matchMedia('(prefers-color-scheme: light)').matches
                                ? 'light'
                                : 'dark'
                              : t.id;
                          html.classList.add(`theme-${resolved}`);
                          onUpdateConfig({ appTheme: t.id });
                        }}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[var(--accent-color)] bg-[var(--accent-soft)] shadow-sm'
                            : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-md border border-white/25 shrink-0 flex items-center justify-center"
                          style={{ backgroundColor: t.bg }}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: t.swatch }}
                          />
                        </span>
                        <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                          {t.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Talkback MD (Monitor-Only + Auto-Ducking -8 dB) */}
              <div className="py-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Mic className="w-4 h-4 text-rose-400" />
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        Talkback de Director Musical (MD)
                      </div>
                      <div className="text-xs text-[#8B93A4]">
                        Solo sale al bus de Cue/In-Ears (L), nunca al público (FOH R).
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadAudioInputs(true)}
                    className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    Detectar Mic
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">
                      Micrófono de entrada
                    </span>
                    <select
                      value={config.mdTalkbackDeviceId ?? ''}
                      onChange={(e) => onUpdateConfig({ mdTalkbackDeviceId: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-xl bg-white/[0.07] border border-white/[0.1] text-xs text-white focus:outline-none cursor-pointer"
                    >
                      <option value="" className="bg-[#13161F]">
                        Predeterminado del sistema
                      </option>
                      {audioInputs.map((mic, i) => (
                        <option key={mic.deviceId || i} value={mic.deviceId} className="bg-[#13161F]">
                          {mic.label || `Micrófono ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">
                      Tecla rápida (mantener presionada)
                    </span>
                    <select
                      value={(config.mdTalkbackKey ?? 't').toLowerCase()}
                      onChange={(e) => onUpdateConfig({ mdTalkbackKey: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-xl bg-white/[0.07] border border-white/[0.1] text-xs text-white focus:outline-none cursor-pointer"
                    >
                      <option value="t" className="bg-[#13161F]">Tecla T (Por defecto)</option>
                      <option value="m" className="bg-[#13161F]">Tecla M</option>
                      <option value="g" className="bg-[#13161F]">Tecla G</option>
                      <option value="b" className="bg-[#13161F]">Tecla B</option>
                      <option value="f9" className="bg-[#13161F]">Tecla F9</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8B93A4]">Auto-Ducking en monitores al hablar</span>
                    <span className="font-mono font-bold text-rose-300">
                      {config.mdTalkbackDuckDb ?? -8} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-18}
                    max={-2}
                    step={1}
                    value={config.mdTalkbackDuckDb ?? -8}
                    onChange={(e) =>
                      onUpdateConfig({ mdTalkbackDuckDb: Number(e.target.value) })
                    }
                    className="stage-fader w-full"
                    style={{ '--fader-glow': '#F43F5E' } as React.CSSProperties}
                  />
                </div>
                {micRefreshNote && (
                  <p className="text-[11px] text-[#8B93A4]">{micRefreshNote}</p>
                )}
              </div>

              {/* Protección en Vivo & Auto-Gain */}
              <div className="py-4 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    Protección en Vivo y Nivelación
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">Auto-Gain por canción</div>
                    <div className="text-xs text-[#8B93A4]">
                      Aplica el trim RMS/Peak calculado para que todas las canciones suenen parejas.
                    </div>
                  </div>
                  <Toggle
                    checked={config.autoGainEnabled ?? true}
                    onChange={(next) => onUpdateConfig({ autoGainEnabled: next })}
                    label="Auto-Gain por canción"
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      Anti-Suspensión (Wake-Lock)
                    </div>
                    <div className="text-xs text-[#8B93A4]">
                      Impide que la pantalla o el sistema entren en reposo durante el servicio.
                    </div>
                  </div>
                  <Toggle
                    checked={config.wakeLockEnabled ?? true}
                    onChange={(next) => onUpdateConfig({ wakeLockEnabled: next })}
                    label="Anti-Suspensión Wake-Lock"
                  />
                </div>
              </div>

              {/* Fade in / out duration */}
              <div className="py-4 space-y-2.5">
                <span className="text-sm font-semibold text-white block">
                  Fade in / out duration
                </span>
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min={0}
                    max={15}
                    step={0.5}
                    value={fadeSec}
                    onChange={(e) => onUpdateConfig({ fadeOutSeconds: parseFloat(e.target.value) })}
                    className="stage-fader flex-1"
                    style={{ '--fader-glow': '#06B6D4' } as React.CSSProperties}
                  />
                  <span className="w-10 text-right font-mono tabular-nums text-sm text-[#E5E7EB]">
                    {fadeSec}s
                  </span>
                </div>
              </div>

              {/* Transition duration */}
              <div className="py-4 space-y-2.5">
                <span className="text-sm font-semibold text-white block">
                  Transition duration (Crossfade entre temas)
                </span>
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min={0}
                    max={15}
                    step={0.5}
                    value={transSec}
                    onChange={(e) =>
                      onUpdateConfig({ transitionDurationSec: parseFloat(e.target.value) })
                    }
                    className="stage-fader flex-1"
                    style={{ '--fader-glow': '#06B6D4' } as React.CSSProperties}
                  />
                  <span className="w-10 text-right font-mono tabular-nums text-sm text-[#E5E7EB]">
                    {transSec}s
                  </span>
                </div>
              </div>

              {/* Pan Toggle */}
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <div className="text-sm font-semibold text-white">Pan (Auto-Pan L/R)</div>
                  <div className="text-xs text-[#8B93A4]">
                    Click y Guía a la Izquierda (L) · Música al Derecho (R)
                  </div>
                </div>
                <Toggle
                  checked={config.autoPanEnabled}
                  onChange={(next) => onUpdateConfig({ autoPanEnabled: next })}
                  label="Auto Pan L/R"
                />
              </div>

              {/* Tonic Pad follows Key of Tracks */}
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Tonic Pad follows Key of Tracks
                  </div>
                  <div className="text-xs text-[#8B93A4]">
                    El pad ambiental cambia automáticamente al tono de la canción activa.
                  </div>
                </div>
                <Toggle
                  checked={config.padFollowsTrackKey ?? true}
                  onChange={(next) =>
                    onUpdateConfig({ padFollowsTrackKey: next, autoPadOnSongChange: next })
                  }
                  label="Pad sigue tonalidad"
                />
              </div>

              {/* Count-In Toggle */}
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <div className="text-sm font-semibold text-white">Count-In</div>
                  <div className="text-xs text-[#8B93A4]">
                    Reproduce un compás de click y un anuncio antes de iniciar la canción.
                  </div>
                </div>
                <Toggle
                  checked={config.countInEnabled}
                  onChange={(next) => onUpdateConfig({ countInEnabled: next })}
                  label="Count-In"
                />
              </div>

              {/* Iluminación en Vivo (QLC+ OSC sobre UDP) */}
              <div className="py-4 border-t border-white/[0.08]">
                <div className="rounded-2xl bg-[#0B0D11] border border-fuchsia-400/25 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/35 flex items-center justify-center shrink-0">
                        <Lightbulb className="w-4 h-4 text-fuchsia-300" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">
                            Iluminación en Vivo (QLC+ OSC)
                          </span>
                          {(() => {
                            const hasErr = Boolean(qlcStatus?.lastError);
                            const isConn = Boolean(qlcStatus?.isConnected && !hasErr);
                            const dot = isConn
                              ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse'
                              : hasErr
                                ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]'
                                : 'bg-zinc-400';
                            const label = isConn
                              ? 'QLC+ Conectado'
                              : hasErr
                                ? 'Error QLC+'
                                : 'QLC+ Desconectado';
                            const badge = isConn
                              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                              : hasErr
                                ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                                : 'bg-white/[0.05] border-white/[0.1] text-[#B8C0D0]';
                            return (
                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                                {label}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="text-xs text-[#8B93A4]">
                          Sincronización maestra OSC sobre UDP vinculada al timeline (Play, Seek, Loop, Vamp y Stop) sin tocar el hilo de audio.
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {(onQlcConnect || onQlcDisconnect) && (
                        <button
                          type="button"
                          disabled={qlcBusy}
                          onClick={() =>
                            void (qlcStatus?.isConnected && !qlcStatus?.lastError
                              ? onQlcDisconnect?.()
                              : onQlcConnect?.())
                          }
                          className={`h-8 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                            qlcStatus?.isConnected && !qlcStatus?.lastError
                              ? 'bg-rose-500/18 hover:bg-rose-500/28 border-rose-400/45 text-rose-100'
                              : 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-100'
                          }`}
                        >
                          {qlcStatus?.isConnected && !qlcStatus?.lastError
                            ? qlcBusy
                              ? 'Desconectando…'
                              : 'Desconectar'
                            : qlcBusy
                              ? 'Conectando…'
                              : 'Conectar'}
                        </button>
                      )}
                      <Toggle
                        checked={qlcCfg.enabled}
                        onChange={(next) => updateQlcConfig({ enabled: next })}
                        label="Activar Iluminación en Vivo QLC+ OSC"
                      />
                    </div>
                  </div>

                  {qlcStatus?.lastError && (
                    <div className="text-[11px] font-mono rounded-lg px-3 py-1.5 bg-rose-500/10 border border-rose-400/30 text-rose-200">
                      {qlcStatus.lastError}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Conexión Automática al iniciar
                      </div>
                      <div className="text-[11px] text-[#8B93A4]">
                        Un monitor en segundo plano (cada 5 s) reconecta QLC+ automáticamente sin tocar el hilo de audio.
                      </div>
                    </div>
                    <Toggle
                      checked={qlcCfg.autoConnect !== false}
                      onChange={(next) => {
                        if (onQlcToggleAutoConnect) {
                          void onQlcToggleAutoConnect(next);
                        } else {
                          updateQlcConfig({ autoConnect: next });
                        }
                      }}
                      label="Conexión Automática QLC+ al iniciar"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_104px_1fr] gap-2.5 items-end">
                    <label className="block">
                      <span className="text-[11px] font-medium text-[#8B93A4] block mb-1">
                        IP destino QLC+
                      </span>
                      <input
                        type="text"
                        value={qlcCfg.host}
                        onChange={(e) => updateQlcConfig({ host: e.target.value })}
                        placeholder="127.0.0.1"
                        className="w-full h-9 px-3 rounded-xl bg-[#13161F] border border-white/[0.1] text-xs font-mono text-white focus:outline-none focus:border-fuchsia-400/60"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-[#8B93A4] block mb-1">
                        Puerto UDP
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={qlcCfg.port}
                        onChange={(e) =>
                          updateQlcConfig({
                            port: Math.max(1, Math.min(65535, Number(e.target.value) || 7700)),
                          })
                        }
                        placeholder="7700"
                        className="w-full h-9 px-3 rounded-xl bg-[#13161F] border border-white/[0.1] text-xs font-mono text-white focus:outline-none focus:border-fuchsia-400/60"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-[#8B93A4] block mb-1">
                        Ruta Blackout al detener
                      </span>
                      <input
                        type="text"
                        value={qlcCfg.blackoutAddress ?? '/pulso/blackout'}
                        onChange={(e) => updateQlcConfig({ blackoutAddress: e.target.value })}
                        placeholder="/pulso/blackout"
                        className="w-full h-9 px-3 rounded-xl bg-[#13161F] border border-white/[0.1] text-xs font-mono text-fuchsia-200 focus:outline-none focus:border-fuchsia-400/60"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-[#C7CFDF] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={qlcCfg.blackoutOnStop !== false}
                        onChange={(e) => updateQlcConfig({ blackoutOnStop: e.target.checked })}
                        className="accent-fuchsia-500 w-3.5 h-3.5"
                      />
                      Disparar Blackout automáticamente al pulsar Stop
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTestQlcOsc()}
                        disabled={qlcTesting}
                        className="h-9 px-3.5 rounded-xl bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/45 text-xs font-bold text-fuchsia-200 whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        {qlcTesting ? 'Enviando…' : 'Probar conexión (Escena 1)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTestQlcBlackout()}
                        disabled={qlcTesting}
                        className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.15] text-xs font-bold text-white whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        Blackout
                      </button>
                    </div>
                  </div>

                  {qlcTestStatus && (
                    <div
                      className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
                        qlcTestStatus.ok
                          ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                          : 'bg-amber-500/10 border-amber-400/30 text-amber-200'
                      }`}
                    >
                      {qlcTestStatus.text}
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Demo Project Loader */}
              {onLoadDemoProject && (
                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <div className="text-sm font-semibold text-white">Proyecto de demostración</div>
                    <div className="text-xs text-[#8B93A4]">
                      Pulso inicia limpio. Carga canciones de ejemplo solo si deseas probar el mezclador.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadDemoProject();
                      onClose();
                    }}
                    className="h-9 px-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-200 whitespace-nowrap cursor-pointer"
                  >
                    Cargar proyecto demo
                  </button>
                </div>
              )}

              {/* Native MIDI Learn & Portable Show Pack */}
              <div className="py-4 space-y-3 border-t border-white/[0.08]">
                {onToggleMidiLearnMode && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">Modo MIDI Learn</div>
                      <div className="text-xs text-[#8B93A4]">
                        Ilumina Play, Stop, Canciones, Espontáneo, Talkback, Ambient Pad y Secciones 1–8 para mapear pedales/pads USB.
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void nativeAudioBridge.reconnectMidi()}
                        className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-[#D1D5DB] whitespace-nowrap cursor-pointer"
                        title="Reconectar controladores MIDI USB (midir)"
                      >
                        Reconectar USB
                      </button>
                      <Toggle
                        checked={midiLearnMode}
                        onChange={() => {
                          onToggleMidiLearnMode();
                        }}
                        label="Modo MIDI Learn"
                      />
                    </div>
                  </div>
                )}

                {(onExportPortableShow || onImportPortableShow) && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <div>
                      <div className="text-sm font-semibold text-white">Paquete Portátil de Show</div>
                      <div className="text-xs text-[#8B93A4]">
                        Copia todos los stems y un manifiesto con rutas relativas para abrir el servicio en otra PC (Windows/macOS).
                      </div>
                      {portableShowStatus && (
                        <div className="text-[11px] text-amber-300 mt-1">{portableShowStatus}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {onExportPortableShow && (
                        <button
                          type="button"
                          onClick={onExportPortableShow}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-semibold text-amber-200 whitespace-nowrap cursor-pointer"
                        >
                          <FolderDown className="w-3.5 h-3.5" />
                          Exportar Show Portátil
                        </button>
                      )}
                      {onImportPortableShow && (
                        <button
                          type="button"
                          onClick={onImportPortableShow}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-xs font-semibold text-emerald-200 whitespace-nowrap cursor-pointer"
                        >
                          <FolderUp className="w-3.5 h-3.5" />
                          Importar Show
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Waveform Visual Style & Section Coloring */}
              <div className="py-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">Estilo de Waveform</div>
                    <div className="text-xs text-[#8B93A4]">
                      Selecciona cómo se dibuja la onda en la línea de tiempo.
                    </div>
                  </div>
                  <select
                    value={config.waveformStyle ?? 'daw-solid'}
                    onChange={(e) =>
                      onUpdateConfig({ waveformStyle: e.target.value as WaveformVisualStyle })
                    }
                    className="w-60 h-10 px-3 rounded-xl bg-white/[0.07] border border-white/[0.1] text-sm text-white focus:outline-none cursor-pointer"
                  >
                    {WAVEFORM_STYLES.map((w) => (
                      <option key={w.id} value={w.id} className="bg-[#13161F]">
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      Colorear Waveform por sección
                    </div>
                    <div className="text-xs text-[#8B93A4]">
                      Activa tus reglas de color por sección o usa el degradado unificado de consola.
                    </div>
                  </div>
                  <Toggle
                    checked={config.waveformColorBySection ?? true}
                    onChange={(next) => onUpdateConfig({ waveformColorBySection: next })}
                    label="Colorear Waveform por sección"
                  />
                </div>
              </div>

              {/* Peak Meters dBFS Style & Peak Hold */}
              <div className="py-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">Estilo de Medidores dBFS</div>
                    <div className="text-xs text-[#8B93A4]">
                      Lectura real de 0 a -60 dBFS con indicador Clip.
                    </div>
                  </div>
                  <select
                    value={config.meterStyle ?? 'led-segmented'}
                    onChange={(e) =>
                      onUpdateConfig({ meterStyle: e.target.value as MeterVisualStyle })
                    }
                    className="w-60 h-10 px-3 rounded-xl bg-white/[0.07] border border-white/[0.1] text-sm text-white focus:outline-none cursor-pointer"
                  >
                    {METER_STYLES.map((m) => (
                      <option key={m.id} value={m.id} className="bg-[#13161F]">
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">Retención de Pico (Peak Hold)</div>
                    <div className="text-xs text-[#8B93A4]">
                      Tiempo que permanece marcada la línea de pico máximo.
                    </div>
                  </div>
                  <select
                    value={config.meterPeakHoldMs ?? 1500}
                    onChange={(e) =>
                      onUpdateConfig({ meterPeakHoldMs: Number(e.target.value) })
                    }
                    className="w-60 h-10 px-3 rounded-xl bg-white/[0.07] border border-white/[0.1] text-sm text-white focus:outline-none cursor-pointer"
                  >
                    {PEAK_HOLD_OPTIONS.map((opt) => (
                      <option key={opt.ms} value={opt.ms} className="bg-[#13161F]">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Live Mini Preview of Selected Meter Style */}
                <div className="rounded-xl bg-[#0B0D11] border border-white/[0.08] p-3 flex items-center justify-between gap-4">
                  <span className="text-[11px] font-medium text-[#8B93A4]">
                    Vista previa dBFS (0 a -60 dB)
                  </span>
                  <div className="flex items-center gap-3 w-52">
                    <VuMeter
                      orientation="horizontal"
                      styleMode={config.meterStyle ?? 'led-segmented'}
                      reading={{
                        rms: 0.68,
                        peak: 0.84,
                        peakHold: 0.93,
                        rmsDb: -19,
                        peakDb: -9.6,
                        peakHoldDb: -4.2,
                        clipped: false,
                      }}
                      showDbValue
                      showClipLabel
                      heightClass="h-3"
                      className="flex-1"
                    />
                  </div>
                </div>

                {/* Eco-Audio (Bajo Consumo / Escenario) */}
                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                      <Zap className="w-4 h-4 text-emerald-400" />
                      Modo Eco-Audio (Bajo Consumo / Escenario)
                    </div>
                    <div className="text-xs text-[#8B93A4] mt-0.5">
                      Desactiva animaciones pesadas del waveform y reduce el refresco de medidores VU a 15 FPS (~66 ms) para máxima estabilidad.
                    </div>
                  </div>
                  <Toggle
                    checked={Boolean(config.ecoAudioMode)}
                    onChange={(next) => onUpdateConfig({ ecoAudioMode: next })}
                    label="Modo Eco-Audio"
                  />
                </div>

                {/* Respaldos Rotativos + Registro de Diagnóstico */}
                <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                        <Activity className="w-4 h-4 text-cyan-400" />
                        Diagnóstico y Respaldos Rotativos
                      </div>
                      <div className="text-xs text-[#8B93A4] mt-0.5">
                        Pulso conserva automáticamente los últimos <strong className="text-white">5 respaldos</strong> de <code className="font-mono text-[11px] text-amber-300">pulso_library.json</code> (.bak.1 a .bak.5) y registra eventos críticos en <code className="font-mono text-[11px] text-cyan-300">pulso_diagnostics.log</code>.
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void refreshDiagnosticsLog()}
                        disabled={diagLoading}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-[#D1D5DB] cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3 h-3 ${diagLoading ? 'animate-spin' : ''}`} />
                        Actualizar
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadDiagLog}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] font-semibold text-cyan-200 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        Descargar .log
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClearDiagLog()}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-[11px] font-semibold text-rose-200 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Limpiar
                      </button>
                    </div>
                  </div>
                  <pre className="w-full max-h-40 overflow-auto rounded-xl bg-[#07090D] border border-white/[0.08] p-3 text-[10.5px] font-mono text-[#CBD5E1] leading-relaxed whitespace-pre-wrap break-words">
                    {diagLog.trim() || 'Sin eventos críticos registrados todavía.'}
                  </pre>
                </div>

                {/* Actualizaciones automáticas (Tauri v2 Updater) */}
                <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">Actualizaciones de Pulso</div>
                    <div className="text-xs text-[#8B93A4]">
                      {updateMessage ?? 'Comprueba si hay una nueva versión disponible para escritorio.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCheckUpdate()}
                    disabled={isCheckingUpdate}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-bold text-cyan-200 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                    {isCheckingUpdate ? 'Buscando…' : 'Buscar actualizaciones'}
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'aux' && (
            <div className="py-4 space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#8B93A4]">
                    Interfaz de Audio Física (Behringer, Focusrite, M-Audio, PreSonus, MOTU, Dante)
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleDetectInterfaces()}
                    disabled={isDetecting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] font-bold text-cyan-200 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isDetecting ? 'animate-spin' : ''}`} />
                    {isDetecting ? 'Escaneando…' : 'Detectar Interfaces Conectadas'}
                  </button>
                </div>
                <select
                  value={config.interfaceId}
                  onChange={(e) => onSelectInterface(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.12] text-sm text-white focus:outline-none cursor-pointer"
                >
                  {interfaceList.map((iface) => (
                    <option key={iface.id} value={iface.id} className="bg-[#13161F]">
                      {iface.name} — {iface.driver} ({iface.channelCount} ch)
                    </option>
                  ))}
                </select>
                {detectStatus && (
                  <div className="text-[11px] text-emerald-300 font-medium">{detectStatus}</div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B93A4]">
                  <span>{activeIface.connection}</span>
                  <span className="font-mono text-cyan-300">
                    {config.sampleRate / 1000} kHz · {config.bufferSize} samples · Alta Calidad 24/32-bit float
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-bold text-white uppercase tracking-wider">
                  Nombres y Asignaciones AUX ({config.outputChannelCount} salidas físicas)
                </span>
                <button
                  type="button"
                  onClick={onResetAuxLabels}
                  className="inline-flex items-center gap-1 text-[11px] text-[#8B93A4] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restaurar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                {outputBuses
                  .filter((b) => !b.isStereo)
                  .map((bus) => (
                    <div
                      key={bus.id}
                      className="flex items-center gap-2 bg-[#0B0D11] border border-white/[0.08] rounded-xl px-3 py-2"
                    >
                      <span className="text-[11px] font-mono font-bold text-amber-400 w-12 shrink-0">
                        {bus.id.toUpperCase().replace('-', ' ')}
                      </span>
                      <input
                        type="text"
                        value={customAuxLabels[bus.id] ?? ''}
                        onChange={(e) => onUpdateAuxLabel(bus.id, e.target.value)}
                        placeholder={bus.destination}
                        className="flex-1 bg-transparent text-xs text-white placeholder:text-[#6B7280] focus:outline-none"
                      />
                    </div>
                  ))}
              </div>
            </div>
          )}

          {tab === 'sync' && (
            <div className="py-4 space-y-4">
              <div className="bg-sky-500/10 border border-sky-500/25 rounded-xl p-3.5 text-xs text-sky-200 leading-relaxed">
                Usa <strong>2 laptops en red local</strong>: la <strong>Master</strong> reproduce el
                multitrack de alta calidad y envía las señales en tiempo real; la{' '}
                <strong>Receptora</strong> silencia su audio y controla automáticamente{' '}
                <strong>FreeStyler DMX</strong>, <strong>ProPresenter</strong> y{' '}
                <strong>OBS Studio</strong>.
              </div>

              <div className="space-y-2">
                <span className="text-xs font-bold text-white uppercase tracking-wider block">
                  Rol de esta computadora
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'standalone',
                        title: 'Independiente',
                        desc: 'Una sola laptop (Audio + Luces + OBS)',
                      },
                      {
                        id: 'master',
                        title: 'Master (Audio)',
                        desc: 'Da Play, saca el sonido y emite eventos',
                      },
                      {
                        id: 'receiver',
                        title: 'Receptora (Control)',
                        desc: 'Audio silenciado · Controla DMX, ProP y OBS',
                      },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onUpdateConfig({ syncRole: r.id })}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        syncRole === r.id
                          ? 'bg-cyan-500/15 border-cyan-400 text-white'
                          : 'bg-[#0B0D11] border-white/[0.08] text-[#8B93A4] hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5" />
                        {r.title}
                      </div>
                      <div className="text-[11px] opacity-80 mt-1">{r.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="block">
                  <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">
                    Código de Sesión
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={shareCode}
                    className="w-full h-9 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs font-mono text-amber-300"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">
                    Relay WebSocket LAN (Opcional)
                  </span>
                  <input
                    type="text"
                    value={config.syncWsUrl ?? ''}
                    onChange={(e) => onUpdateConfig({ syncWsUrl: e.target.value })}
                    placeholder="ws://192.168.1.50:8787"
                    className="w-full h-9 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-cyan-500/60"
                  />
                </label>
              </div>
              <p className="text-[11px] text-[#8B93A4]">
                Sin relay WebSocket, la sincronización funciona inmediatamente entre pestañas/ventanas
                locales vía BroadcastChannel. Con un relay WS en LAN, conecta dos laptops distintas
                por Ethernet/WiFi.
              </p>
            </div>
          )}

          {tab === 'guide' && (
            <div className="py-4 space-y-4">
              <div className="rounded-2xl bg-[#0B0D11] border border-white/[0.08] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Guía Rápida de Escenario (Diagrama de Conexión)
                    </h3>
                    <p className="text-xs text-[#8B93A4] mt-0.5">
                      Referencia visual de puertos y flujos para conectar luces, pantallas, músicos y computadoras en red local.
                    </p>
                  </div>
                  <span className="text-[10px] font-mono font-bold uppercase px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                    100% Red Local · Offline
                  </span>
                </div>

                {/* Mini Architecture Signal Flow Diagram */}
                <div className="rounded-xl bg-[#07090D] border border-white/[0.08] p-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono">
                  <span className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/45 text-amber-200 font-bold">
                    PULSO MASTER
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
                  <span className="px-2 py-1.5 rounded-lg bg-fuchsia-500/15 border border-fuchsia-400/35 text-fuchsia-200">
                    DMX · 7700 / 3332
                  </span>
                  <span className="px-2 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200">
                    ProP / OBS · 4455
                  </span>
                  <span className="px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                    Stage View · 8080
                  </span>
                  <span className="px-2 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-200">
                    LAN 4 PCs · 8787
                  </span>
                </div>
              </div>

              {/* 3 Concise Visual Cards */}
              <div className="grid grid-cols-1 gap-3">
                {/* Card 1: QLC+ & FreeStyler DMX */}
                <div className="rounded-2xl bg-[#0B0D11] border border-fuchsia-400/25 p-4 flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/35 flex items-center justify-center shrink-0">
                    <Lightbulb className="w-5 h-5 text-fuchsia-300" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-white">QLC+ y FreeStyler DMX</h4>
                      <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-fuchsia-500/15 border border-fuchsia-400/30 text-fuchsia-200">
                          UDP 7700 (OSC)
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12] text-[#CBD5E1]">
                          TCP 3332 (FSOC)
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#9AA4B6] leading-relaxed">
                      Asigna rutas OSC como <code className="font-mono text-fuchsia-200">/pulso/scene/1</code> en cada sección (Intro, Verso, Coro, Puente). Al presionar Play, Seek o cambiar de sección, Pulso dispara automáticamente la escena y envía <code className="font-mono text-fuchsia-200">/pulso/blackout</code> al pulsar Stop.
                    </p>
                  </div>
                </div>

                {/* Card 2: ProPresenter & OBS Studio */}
                <div className="rounded-2xl bg-[#0B0D11] border border-sky-400/25 p-4 flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                    <MonitorPlay className="w-5 h-5 text-sky-300" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-white">ProPresenter y OBS Studio</h4>
                      <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-200">
                          HTTP API v1 / OSC
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12] text-[#CBD5E1]">
                          WS v5 · 4455
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#9AA4B6] leading-relaxed">
                      Activa el servidor de red en ProPresenter y WebSocket Server en OBS Studio. Añade cues de diapositiva y nombre de escena directamente en la línea de tiempo (o sección); el módulo <strong>MIDI/DMX</strong> gestiona la conexión automática y manual de las 4 apps.
                    </p>
                  </div>
                </div>

                {/* Card 3: Musicians Phones (QR) + 4 PCs LAN Sync */}
                <div className="rounded-2xl bg-[#0B0D11] border border-emerald-400/25 p-4 flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                    <QrCode className="w-5 h-5 text-emerald-300" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-white">
                        Teléfonos de Músicos (QR) y Sync LAN (4 PCs)
                      </h4>
                      <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
                          HTTP/SSE 8080
                        </span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200">
                          WS LAN 8787
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#9AA4B6] leading-relaxed">
                      En la vista <strong>Sync</strong>, inicia Stage View y escanea el código QR desde celulares en el mismo WiFi usando{' '}
                      <code className="font-mono text-emerald-200">/stage?role=singer</code>,{' '}
                      <code className="font-mono text-emerald-200">band</code> o{' '}
                      <code className="font-mono text-emerald-200">md</code>. Para sincronizar hasta <strong>4 PCs simultáneas</strong> (1 Master + 3 Receptoras), usa el Hub WebSocket en puerto <code className="font-mono text-cyan-200">8787</code> (Ethernet recomendado).
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
