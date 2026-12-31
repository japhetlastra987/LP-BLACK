import React, { useRef, useState } from 'react';
import {
  FileAudio,
  Mic,
  MicOff,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { DetectedVoiceCue } from '../engine/guideAnalyzer';
import { Song } from '../types/audio';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface GuideAnalyzerPopoverProps {
  song: Song;
  selectedStemId: string;
  sensitivity: number; // 0..1
  barOffset: number; // -2..2
  meterLabel: string; // e.g. "4/4"
  lastVoiceCues: DetectedVoiceCue[];
  lastSummary: string | null;
  isAnalyzing: boolean;
  onSelectStemId: (stemId: string) => void;
  onChangeSensitivity: (val: number) => void;
  onChangeBarOffset: (offset: number) => void;
  onChangeMeter: (num: number, den: number) => void;
  onDetectSections: () => void;
  onDetectBpm: () => void;
  onReanalyzeAll: () => void;
  onUploadGuideFile: (file: File) => void;
  onParseTranscript: (transcript: string) => void;
  onClose: () => void;
}

const METER_OPTIONS = [
  { label: '4/4', num: 4, den: 4 },
  { label: '3/4', num: 3, den: 4 },
  { label: '6/8', num: 6, den: 8 },
  { label: '2/4', num: 2, den: 4 },
  { label: '5/4', num: 5, den: 4 },
  { label: '7/8', num: 7, den: 8 },
];

export function GuideAnalyzerPopover({
  song,
  selectedStemId,
  sensitivity,
  barOffset,
  meterLabel,
  lastVoiceCues,
  lastSummary,
  isAnalyzing,
  onSelectStemId,
  onChangeSensitivity,
  onChangeBarOffset,
  onChangeMeter,
  onDetectSections,
  onDetectBpm,
  onReanalyzeAll,
  onUploadGuideFile,
  onParseTranscript,
  onClose,
}: GuideAnalyzerPopoverProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [showTranscriptBox, setShowTranscriptBox] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);

  const sensitivityLabel =
    sensitivity >= 0.7 ? 'Alta' : sensitivity >= 0.38 ? 'Media' : 'Baja';

  const guideStems = song.stems.filter(
    (s) => s.role === 'guide' || s.role === 'click' || s.role === 'vocals'
  );
  const selectableStems = guideStems.length > 0 ? guideStems : song.stems;

  const handleToggleDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setShowTranscriptBox(true);
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = 'es-ES';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event) => {
        const chunks: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i]?.[0]?.transcript;
          if (item) chunks.push(item.trim());
        }
        if (chunks.length > 0) {
          setTranscript((prev) =>
            prev ? `${prev}, ${chunks[chunks.length - 1]}` : chunks.join(', ')
          );
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setShowTranscriptBox(true);
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setShowTranscriptBox(true);
    }
  };

  return (
    <div
      className="w-[340px] sm:w-[368px] rounded-2xl bg-[#161A23]/95 backdrop-blur-xl border border-amber-400/25 shadow-[0_24px_64px_rgba(0,0,0,0.72),0_0_0_1px_rgba(255,255,255,0.05)] p-4 text-white space-y-3.5"
      role="dialog"
      aria-label="Re-analizar Guía y Estructura"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <h3 className="text-[13px] font-bold tracking-tight text-white truncate">
            Re-analizar Guía &amp; Estructura
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg bg-white/[0.05] text-[#9CA3AF] hover:text-white hover:bg-white/[0.1] cursor-pointer"
          aria-label="Cerrar panel de análisis"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Stem selector + Meter */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <label className="text-[11px] font-medium text-[#C3C9D6] shrink-0">
            Pista de Guía:
          </label>
          <select
            value={selectedStemId}
            onChange={(e) => onSelectStemId(e.target.value)}
            className="flex-1 min-w-0 max-w-[205px] px-2.5 py-1.5 rounded-lg bg-[#0D1017] border border-white/[0.12] text-[11px] font-bold text-white focus:outline-none focus:border-amber-400/60"
          >
            {selectableStems.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name.toUpperCase()} {s.hasCustomFile ? '(WAV)' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Detection Sensitivity Slider */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-medium text-[#C3C9D6] shrink-0">
            Sensibilidad:
          </span>
          <div className="flex-1 flex items-center gap-2.5">
            <input
              type="range"
              min={0.15}
              max={0.95}
              step={0.05}
              value={sensitivity}
              onChange={(e) => onChangeSensitivity(parseFloat(e.target.value))}
              className="flex-1 h-1.5 rounded-full accent-amber-400 cursor-pointer bg-white/[0.12]"
            />
            <span className="text-[11px] font-semibold text-amber-300 w-10 text-right tabular-nums">
              {sensitivityLabel}
            </span>
          </div>
        </div>

        {/* Bar Offset / Compensación Slider (-2 .. +2) */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-medium text-[#C3C9D6] shrink-0 inline-flex items-center gap-1">
            <SlidersHorizontal className="w-3 h-3 text-amber-400/80" />
            Offset Compás:
          </span>
          <div className="flex-1 flex items-center gap-2">
            <input
              type="range"
              min={-2}
              max={2}
              step={1}
              value={barOffset}
              onChange={(e) => onChangeBarOffset(parseInt(e.target.value, 10))}
              className="flex-1 h-1.5 rounded-full accent-amber-400 cursor-pointer bg-white/[0.12]"
            />
            <span className="text-[11px] font-mono font-bold text-white w-10 text-right tabular-nums">
              {barOffset > 0 ? `+${barOffset}` : barOffset}
            </span>
          </div>
        </div>

        {/* Time Signature Selector */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-medium text-[#C3C9D6] shrink-0">
            Métrica:
          </span>
          <div className="flex items-center gap-1">
            {METER_OPTIONS.map((m) => {
              const active = meterLabel === m.label;
              return (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => onChangeMeter(m.num, m.den)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                    active
                      ? 'bg-amber-500/25 border-amber-400/70 text-amber-200'
                      : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Primary Action Buttons (matching official reference!) */}
      <div className="grid grid-cols-3 gap-1.5 pt-0.5">
        <button
          type="button"
          disabled={isAnalyzing}
          onClick={onDetectSections}
          className="px-2 py-2 rounded-lg bg-[#232834] border border-white/[0.1] text-[10.5px] font-semibold text-[#E5E7EB] hover:bg-[#2C3242] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          Detectar Secciones
        </button>
        <button
          type="button"
          disabled={isAnalyzing}
          onClick={onDetectBpm}
          className="px-2 py-2 rounded-lg bg-[#232834] border border-white/[0.1] text-[10.5px] font-semibold text-[#E5E7EB] hover:bg-[#2C3242] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          Detectar BPM
        </button>
        <button
          type="button"
          disabled={isAnalyzing}
          onClick={onReanalyzeAll}
          className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-amber-400 text-[#090A0D] text-[10.5px] font-extrabold hover:bg-amber-300 shadow-[0_0_20px_rgba(251,191,36,0.3)] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3 h-3" />
          {isAnalyzing ? 'Analizando...' : 'Re-analizar Todo'}
        </button>
      </div>

      {/* Extra isolated Guide WAV Upload & Voice Command Parser */}
      <div className="flex items-center gap-1.5 pt-1 border-t border-white/[0.06]">
        <input
          ref={fileInputRef}
          type="file"
          accept=".wav,.mp3,.aiff,.aif,.flac,.m4a"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadGuideFile(f);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[10.5px] font-semibold text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] cursor-pointer"
        >
          <FileAudio className="w-3.5 h-3.5 text-amber-400" />
          Cargar Guía WAV/MP3
        </button>
        <button
          type="button"
          onClick={() => setShowTranscriptBox((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
            showTranscriptBox
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
              : 'bg-white/[0.04] border-white/[0.08] text-[#D1D5DB] hover:text-white'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          Comandos
        </button>
      </div>

      {showTranscriptBox && (
        <div className="space-y-1.5 p-2.5 rounded-xl bg-[#0D1017] border border-white/[0.08]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-[#9CA3AF]">
              Diccionario ES/EN (ej. Coro, 2, 3, 4, Puente, Guitar Solo, Vamp)
            </span>
            <button
              type="button"
              onClick={handleToggleDictation}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                isListening
                  ? 'bg-rose-500 text-white animate-pulse'
                  : 'bg-white/[0.08] text-[#E5E7EB] hover:bg-white/[0.15]'
              }`}
            >
              {isListening ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
              {isListening ? 'Parar' : 'Dictar'}
            </button>
          </div>
          <textarea
            rows={2}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Intro 1 2, Verso, Pre-Coro, Coro 2 3 4, Puente, Breakdown, Vamp, Final"
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#141821] border border-white/[0.1] text-[11px] text-white placeholder-[#5B6373] resize-none focus:outline-none focus:border-amber-400/50"
          />
          <button
            type="button"
            disabled={!transcript.trim()}
            onClick={() => onParseTranscript(transcript)}
            className="w-full py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/40 text-[10.5px] font-bold text-sky-200 hover:bg-sky-500/30 disabled:opacity-40 cursor-pointer"
          >
            Aplicar Comandos al Compás Exacto
          </button>
        </div>
      )}

      {/* Compact preview of snapped voice cues */}
      {lastVoiceCues.length > 0 && (
        <div className="max-h-[92px] overflow-y-auto flex flex-wrap gap-1 pt-0.5">
          {lastVoiceCues.map((vc) => (
            <span
              key={vc.id}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[9.5px] font-mono text-[#E5E7EB]"
              title={`${vc.rawText} → Compás ${vc.snappedBar}`}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: vc.color }}
              />
              <span className="truncate max-w-[82px]">{vc.displayLabel}</span>
              <span className="text-[#8B93A4]">c.{vc.snappedBar}</span>
            </span>
          ))}
        </div>
      )}

      {/* Helper footer */}
      <p className="text-[10.5px] leading-snug text-[#8B93A4]">
        {lastSummary ??
          'Analiza la pista de Guía aislada para cuantizar marcadores al tiempo 1 del siguiente compás.'}
      </p>
    </div>
  );
}
