import React, { useRef, useState } from 'react';
import { ImagePlus, Lightbulb, Save, Trash2, X, Zap } from 'lucide-react';
import { KEY_NOTES } from '../data/defaultSetlist';
import { DEFAULT_QLC_CONFIG, sendQlcOscCue } from '../engine/qlcBridge';
import { QlcOscConfig, Song, TIME_SIGNATURE_OPTIONS } from '../types/audio';

interface SongMetadataModalProps {
  song: Song;
  qlcConfig?: QlcOscConfig;
  onSave: (updated: Song) => void;
  onClose: () => void;
}

export function SongMetadataModal({ song, qlcConfig, onSave, onClose }: SongMetadataModalProps) {
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist ?? '');
  const [description, setDescription] = useState(song.description ?? song.notes ?? '');
  const [bpm, setBpm] = useState(song.bpm);
  const [originalKey, setOriginalKey] = useState(song.originalKey);
  const [meter, setMeter] = useState(`${song.timeSignatureNumerator}/${song.timeSignatureDenominator}`);
  const [coverImage, setCoverImage] = useState<string | undefined>(song.coverImage);
  const [oscAddress, setOscAddress] = useState(song.oscAddress ?? '');
  const [oscValue, setOscValue] = useState<number>(song.oscValue ?? 1);
  const [oscStatus, setOscStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const imgRef = useRef<HTMLInputElement>(null);

  const handleTestSongOsc = async () => {
    const res = await sendQlcOscCue(qlcConfig ?? DEFAULT_QLC_CONFIG, oscAddress, oscValue);
    setOscStatus({ ok: res.ok, text: res.message });
  };

  const handleImageUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCoverImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [numStr, denStr] = meter.split('/');
    const num = parseInt(numStr, 10) || 4;
    const den = parseInt(denStr, 10) || 4;
    const cleanBpm = Math.max(40, Math.min(240, Number(bpm) || song.bpm));
    onSave({
      ...song,
      title: title.trim() || song.title,
      artist: artist.trim(),
      description: description.trim(),
      notes: description.trim(),
      bpm: cleanBpm,
      originalBpm: cleanBpm,
      originalKey,
      key: originalKey,
      timeSignatureNumerator: num,
      timeSignatureDenominator: den,
      coverImage,
      oscAddress: oscAddress.trim() || undefined,
      oscValue: Number.isFinite(Number(oscValue)) ? Number(oscValue) : 1,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Editar información de la canción"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[560px] bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Editar Ficha de Canción</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Cover Image */}
          <div className="flex items-center gap-4">
            <div className="w-24 h-24 rounded-2xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center shrink-0">
              {coverImage ? (
                <img src={coverImage} alt={title} className="w-full h-full object-cover" />
              ) : (
                <ImagePlus className="w-7 h-7 text-[#6B7280]" />
              )}
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-white">Foto / Portada del Multitrack</div>
              <input
                ref={imgRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageUpload(file);
                  e.target.value = '';
                }}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => imgRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-white cursor-pointer"
                >
                  Subir Imagen
                </button>
                {coverImage && (
                  <button
                    type="button"
                    onClick={() => setCoverImage(undefined)}
                    className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                    title="Quitar foto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-semibold text-[#8B93A4] block mb-1">Nombre de la Canción</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-[#8B93A4] block mb-1">Artista / Banda</span>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-[11px] font-semibold text-[#8B93A4] block mb-1">BPM</span>
              <input
                type="number"
                min={40}
                max={240}
                value={bpm}
                onChange={(e) => setBpm(parseInt(e.target.value, 10) || 120)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-[#8B93A4] block mb-1">Compás</span>
              <select
                value={meter}
                onChange={(e) => setMeter(e.target.value)}
                className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs font-mono text-white"
              >
                {TIME_SIGNATURE_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.label} className="bg-[#13161F]">
                    {opt.label} ({opt.group})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-[#8B93A4] block mb-1">Tonalidad</span>
              <select
                value={originalKey}
                onChange={(e) => setOriginalKey(e.target.value)}
                className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs font-mono text-white"
              >
                {KEY_NOTES.map((k) => (
                  <option key={k} value={k} className="bg-[#13161F]">
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-[11px] font-semibold text-[#8B93A4] block mb-1">Descripción / Notas</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Ej. Arreglo en vivo, entrada con pad, transición al coro..."
              className="w-full p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-xs text-white resize-none"
            />
          </label>

          {/* QLC+ OSC cue for song start */}
          <div className="rounded-xl bg-[var(--bg-primary)] border border-fuchsia-400/25 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-fuchsia-300">
              <Lightbulb className="w-3.5 h-3.5" />
              Iluminación QLC+ (OSC al seleccionar canción)
            </div>
            <div className="grid grid-cols-[1fr_76px_auto] gap-2 items-center">
              <input
                type="text"
                value={oscAddress}
                onChange={(e) => setOscAddress(e.target.value)}
                placeholder="/pulso/cancion_1"
                className="h-8 px-2.5 rounded-lg bg-[#13161F] border border-white/[0.1] text-xs font-mono text-fuchsia-200 placeholder:text-[#6B7280] focus:outline-none focus:border-fuchsia-400/60"
              />
              <input
                type="number"
                step="0.1"
                value={oscValue}
                onChange={(e) => setOscValue(Number(e.target.value))}
                title="Valor numérico OSC (float32)"
                className="h-8 px-2 rounded-lg bg-[#13161F] border border-white/[0.1] text-xs font-mono text-white text-center"
              />
              <button
                type="button"
                onClick={() => void handleTestSongOsc()}
                disabled={!oscAddress.trim()}
                className="h-8 px-2.5 rounded-lg bg-fuchsia-500/20 hover:bg-fuchsia-500/30 disabled:opacity-40 border border-fuchsia-400/40 text-[11px] font-bold text-fuchsia-200 inline-flex items-center gap-1 cursor-pointer"
                title="Disparar escena QLC+ manualmente"
              >
                <Zap className="w-3 h-3" />
                Probar
              </button>
            </div>
            {oscStatus && (
              <div
                className={`text-[10.5px] font-mono ${
                  oscStatus.ok ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {oscStatus.text}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl bg-white/[0.06] text-xs font-semibold text-[#D1D5DB] hover:bg-white/[0.1] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#090A0D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Guardar Cambios
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
