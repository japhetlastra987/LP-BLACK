import React, { useMemo, useState } from 'react';
import { Mic2, Plus, Search, Trash2, Volume2, X } from 'lucide-react';
import { CUSTOM_CUE_LIBRARY } from '../data/livePresets';
import { speechCueEngine } from '../engine/speechCueEngine';
import {
  CueVoiceGender,
  CustomBandCue,
  GuideLanguage,
  Song,
} from '../types/audio';

interface CustomBandCuesModalProps {
  song: Song;
  currentBar: number;
  defaultLanguage: GuideLanguage;
  onAddCue: (cue: Omit<CustomBandCue, 'id'>) => void;
  onDeleteCue: (cueId: string) => void;
  onClose: () => void;
}

export function CustomBandCuesModal({
  song,
  currentBar,
  defaultLanguage,
  onAddCue,
  onDeleteCue,
  onClose,
}: CustomBandCuesModalProps) {
  const [search, setSearch] = useState('');
  const [label, setLabel] = useState('');
  const [spokenText, setSpokenText] = useState('');
  const [bar, setBar] = useState(Math.max(1, Math.min(song.totalBars, currentBar)));
  const [language, setLanguage] = useState<GuideLanguage>(defaultLanguage);
  const [voiceGender, setVoiceGender] = useState<CueVoiceGender>('female');
  const [offsetBars, setOffsetBars] = useState(-1);

  const filteredPresets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CUSTOM_CUE_LIBRARY;
    return CUSTOM_CUE_LIBRARY.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.spokenText.toLowerCase().includes(q) ||
        p.spokenTextEn.toLowerCase().includes(q)
    );
  }, [search]);

  const handleInsertPreset = (preset: (typeof CUSTOM_CUE_LIBRARY)[number]) => {
    onAddCue({
      label: preset.label,
      spokenText: preset.spokenText,
      spokenTextEn: preset.spokenTextEn,
      bar: Math.max(1, Math.min(song.totalBars, bar)),
      language,
      voiceGender,
      triggerOffsetBars: offsetBars,
      category: preset.category,
    });
    speechCueEngine.speak(
      language === 'en' ? preset.spokenTextEn : preset.spokenText,
      language,
      voiceGender
    );
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim() || spokenText.trim();
    const cleanSpoken = spokenText.trim() || cleanLabel;
    if (!cleanLabel) return;
    onAddCue({
      label: cleanLabel,
      spokenText: cleanSpoken,
      spokenTextEn: cleanSpoken,
      bar: Math.max(1, Math.min(song.totalBars, bar)),
      language,
      voiceGender,
      triggerOffsetBars: offsetBars,
      category: 'custom',
    });
    speechCueEngine.speak(cleanSpoken, language, voiceGender);
    setLabel('');
    setSpokenText('');
  };

  const existingCues = [...(song.customCues ?? [])].sort((a, b) => a.bar - b.bar);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-label="Custom Band Cues"
    >
      <div className="w-full max-w-[680px] max-h-[88vh] flex flex-col bg-[#12151C]/95 border border-white/[0.1] rounded-2xl shadow-[0_28px_90px_rgba(0,0,0,0.8)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center">
              <Mic2 className="w-4 h-4 text-rose-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Custom Band Cues · Smart Cue Generator
              </h2>
              <p className="text-[11px] text-[#8B93A4]">
                Crea y programa guías habladas instantáneas (TTS) para {song.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            aria-label="Cerrar Custom Band Cues"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Placement & Voice Controls */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="text-[11px] text-[#9CA3AF]">
              Compás objetivo
              <input
                type="number"
                min={1}
                max={song.totalBars}
                value={bar}
                onChange={(e) => setBar(Number(e.target.value))}
                className="mt-1 w-full px-2.5 py-1.5 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs font-mono text-white"
              />
            </label>
            <label className="text-[11px] text-[#9CA3AF]">
              Anticipación
              <select
                value={offsetBars}
                onChange={(e) => setOffsetBars(Number(e.target.value))}
                className="mt-1 w-full px-2.5 py-1.5 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs text-white"
              >
                <option value={-1}>1 compás antes</option>
                <option value={0}>En el compás</option>
                <option value={-2}>2 compases antes</option>
              </select>
            </label>
            <label className="text-[11px] text-[#9CA3AF]">
              Idioma TTS
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as GuideLanguage)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs text-white"
              >
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
            </label>
            <label className="text-[11px] text-[#9CA3AF]">
              Voz Guía
              <select
                value={voiceGender}
                onChange={(e) => setVoiceGender(e.target.value as CueVoiceGender)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs text-white"
              >
                <option value="female">Femenina</option>
                <option value="male">Masculina</option>
              </select>
            </label>
          </div>

          {/* Search & Quick Presets */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar señal (ej. Piano In, Vocals Out, Drums In, Coro)..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs text-white placeholder:text-[#6B7280]"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {filteredPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex items-center justify-between gap-1 px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:border-rose-400/40 transition-all"
                >
                  <button
                    type="button"
                    onClick={() => handleInsertPreset(preset)}
                    className="flex-1 text-left cursor-pointer min-w-0"
                  >
                    <div className="text-xs font-semibold text-white truncate">
                      {preset.label}
                    </div>
                    <div className="text-[10px] text-[#8B93A4] truncate">
                      {language === 'en' ? preset.spokenTextEn : preset.spokenText}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      speechCueEngine.speak(
                        language === 'en' ? preset.spokenTextEn : preset.spokenText,
                        language,
                        voiceGender
                      )
                    }
                    className="p-1.5 rounded-lg text-[#8B93A4] hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    title="Escuchar vista previa TTS"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Custom Text Generator Form */}
          <form
            onSubmit={handleCreateCustom}
            className="p-3.5 rounded-2xl bg-[#0B0D11]/80 border border-white/[0.06] space-y-2.5"
          >
            <div className="text-[11px] font-semibold text-[#D1D5DB]">
              Crear nueva señal de voz personalizada (TTS instantáneo)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Etiqueta (ej. Solo Guitarra)"
                className="sm:col-span-4 px-2.5 py-1.5 rounded-xl bg-[#13161F] border border-white/[0.08] text-xs text-white"
              />
              <input
                type="text"
                value={spokenText}
                onChange={(e) => setSpokenText(e.target.value)}
                placeholder="Frase hablada (ej. Sube intensidad en dos, tres)"
                className="sm:col-span-6 px-2.5 py-1.5 rounded-xl bg-[#13161F] border border-white/[0.08] text-xs text-white"
              />
              <button
                type="submit"
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-rose-500 text-white text-xs font-bold hover:bg-rose-400 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Añadir
              </button>
            </div>
          </form>

          {/* Scheduled Cues on This Song */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-white">
              Señales programadas en esta canción ({existingCues.length})
            </div>
            {existingCues.length === 0 ? (
              <p className="text-xs text-[#6B7280]">
                Aún no hay Custom Band Cues en esta canción.
              </p>
            ) : (
              <div className="space-y-1.5">
                {existingCues.map((cc) => (
                  <div
                    key={cc.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-400/30 font-mono text-[10px] font-bold text-rose-300 shrink-0">
                        c.{cc.bar}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {cc.label}
                        </div>
                        <div className="text-[10px] text-[#8B93A4] truncate">
                          “{cc.language === 'en' ? cc.spokenTextEn ?? cc.spokenText : cc.spokenText}” · {cc.triggerOffsetBars === 0 ? 'en compás' : `${Math.abs(cc.triggerOffsetBars)}c antes`}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          speechCueEngine.speak(
                            cc.language === 'en' ? cc.spokenTextEn ?? cc.spokenText : cc.spokenText,
                            cc.language,
                            cc.voiceGender
                          )
                        }
                        className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                        title="Probar voz"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCue(cc.id)}
                        className="p-1.5 rounded-lg text-[#6B7280] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        title="Eliminar señal"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
