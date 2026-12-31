import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  Download,
  FolderPlus,
  Library,
  Music,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { KEY_NOTES } from '../data/defaultSetlist';
import { Song } from '../types/audio';

type SortOption = 'az' | 'za' | 'bpm_asc' | 'bpm_desc' | 'key_asc' | 'key_desc' | 'recent';

interface LibraryViewProps {
  library: Song[];
  setlistIds: Set<string>;
  isImportingFolder: boolean;
  onAddToSetlist: (song: Song) => void;
  onCreateSongInLibrary: (title: string, artist: string, bpm: number, key: string) => void;
  onDeleteFromLibrary: (songId: string) => void;
  onImportFolderToLibrary: (files: FileList) => void;
  onEditSong: (song: Song) => void;
  onDownloadSongJson: (song: Song) => void;
  onToggleSongAutoGain?: (songId: string) => void;
  onRecalculateAutoGain?: (songId: string) => void;
  onLoadDemoProject?: () => void;
}

export function LibraryView({
  library,
  setlistIds,
  isImportingFolder,
  onAddToSetlist,
  onCreateSongInLibrary,
  onDeleteFromLibrary,
  onImportFolderToLibrary,
  onEditSong,
  onDownloadSongJson,
  onToggleSongAutoGain,
  onRecalculateAutoGain,
  onLoadDemoProject,
}: LibraryViewProps) {
  const [search, setSearch] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('az');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [newBpm, setNewBpm] = useState(120);
  const [newKey, setNewKey] = useState('C');

  const folderInputRef = useRef<HTMLInputElement>(null);

  const artists = useMemo(() => {
    const set = new Set<string>();
    library.forEach((s) => {
      if (s.artist?.trim()) set.add(s.artist.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [library]);

  const filteredSongs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = library.filter((s) => {
      if (selectedArtist !== 'ALL' && (s.artist?.trim() || '') !== selectedArtist) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.artist ?? '').toLowerCase().includes(q) ||
        s.originalKey.toLowerCase().includes(q) ||
        String(s.bpm).includes(q)
      );
    });

    const sorted = [...list];
    switch (sortBy) {
      case 'az':
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'es'));
        break;
      case 'za':
        sorted.sort((a, b) => b.title.localeCompare(a.title, 'es'));
        break;
      case 'bpm_asc':
        sorted.sort((a, b) => a.bpm - b.bpm);
        break;
      case 'bpm_desc':
        sorted.sort((a, b) => b.bpm - a.bpm);
        break;
      case 'key_asc':
        sorted.sort((a, b) => a.originalKey.localeCompare(b.originalKey));
        break;
      case 'key_desc':
        sorted.sort((a, b) => b.originalKey.localeCompare(a.originalKey));
        break;
      case 'recent':
        sorted.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
        break;
    }
    return sorted;
  }, [library, search, selectedArtist, sortBy]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onCreateSongInLibrary(
      newTitle.trim(),
      newArtist.trim() || 'Artista Local',
      Math.max(40, Math.min(240, newBpm || 120)),
      newKey
    );
    setNewTitle('');
    setNewArtist('');
    setNewBpm(120);
    setNewKey('C');
    setShowCreateForm(false);
  };

  return (
    <div className="h-full overflow-y-auto px-4 lg:px-6 py-5 max-w-[1600px] mx-auto space-y-5">
      <input
        ref={folderInputRef}
        type="file"
        multiple
        accept="audio/*,.alac,.flac,.aiff,.aif,.wav,.mp3,.aac,.m4a,.ogg,.oga,.wma"
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFolderToLibrary(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#13161F]/90 border border-white/[0.06] rounded-2xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Library className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white tracking-tight">Mi Librería</h1>
            <p className="text-xs text-[#8B93A4]">
              Catálogo maestro de multitracks y secuencias ·{' '}
              <span className="text-white font-mono tabular-nums">{library.length}</span> canciones guardadas
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            disabled={isImportingFolder}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090A0D] text-xs font-bold transition-all cursor-pointer disabled:opacity-60"
          >
            <FolderPlus className="w-4 h-4" />
            {isImportingFolder ? 'Analizando multitrack…' : 'Subir Multitrack (Carpeta)'}
          </button>

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-white text-xs font-semibold transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nueva Canción
          </button>

          {onLoadDemoProject && (
            <button
              type="button"
              onClick={onLoadDemoProject}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-semibold transition-all cursor-pointer"
              title="Cargar canciones de ejemplo opcionales para probar el flujo completo"
            >
              <Music className="w-4 h-4" />
              Cargar proyecto demo
            </button>
          )}
        </div>
      </div>

      {/* Quick Create Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="bg-[#13161F]/95 border border-amber-500/30 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
        >
          <label className="md:col-span-2 block">
            <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">Título</span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Ej. Mi Secuencia en Vivo"
              required
              className="w-full h-9 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-amber-500/60"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">Artista / Banda</span>
            <input
              type="text"
              value={newArtist}
              onChange={(e) => setNewArtist(e.target.value)}
              placeholder="Ej. Banda Principal"
              className="w-full h-9 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-amber-500/60"
            />
          </label>
          <div className="flex gap-2">
            <label className="flex-1 block">
              <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">BPM</span>
              <input
                type="number"
                min={40}
                max={240}
                value={newBpm}
                onChange={(e) => setNewBpm(parseInt(e.target.value, 10) || 120)}
                className="w-full h-9 px-2.5 rounded-xl bg-[#0B0D11] border border-white/[0.1] text-xs font-mono text-white"
              />
            </label>
            <label className="w-20 block">
              <span className="text-[11px] font-medium text-[#8B93A4] mb-1 block">Tono</span>
              <select
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                className="w-full h-9 px-2 rounded-xl bg-[#0B0D11] border border-white/[0.1] text-xs font-mono text-white"
              >
                {KEY_NOTES.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#05110B] text-xs font-bold cursor-pointer"
            >
              Guardar en Librería
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="h-9 px-2.5 rounded-xl bg-white/[0.06] text-[#8B93A4] hover:text-white cursor-pointer"
              aria-label="Cancelar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* Filter & Sort Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 bg-[#13161F]/80 border border-white/[0.06] rounded-2xl p-3">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="w-3.5 h-3.5 text-[#8B93A4] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar canción, artista, BPM o tono…"
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#0B0D11] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-amber-500/50"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setSearch('');
            setSelectedArtist('ALL');
          }}
          className={`h-9 px-3.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
            selectedArtist === 'ALL' && !search
              ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
              : 'bg-[#0B0D11] border-white/[0.08] text-[#D1D5DB] hover:bg-white/[0.06]'
          }`}
        >
          Ver Todos ({library.length})
        </button>

        <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-[#0B0D11] border border-white/[0.08]">
          <User className="w-3.5 h-3.5 text-[#8B93A4]" />
          <select
            value={selectedArtist}
            onChange={(e) => setSelectedArtist(e.target.value)}
            className="bg-transparent text-xs text-[#E5E7EB] focus:outline-none cursor-pointer"
            aria-label="Filtrar por artista"
          >
            <option value="ALL" className="bg-[#13161F]">
              Todos los artistas
            </option>
            {artists.map((a) => (
              <option key={a} value={a} className="bg-[#13161F]">
                {a}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-[#0B0D11] border border-white/[0.08]">
          {sortBy === 'za' || sortBy === 'bpm_desc' ? (
            <ArrowDownAZ className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <ArrowUpAZ className="w-3.5 h-3.5 text-amber-400" />
          )}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="bg-transparent text-xs text-[#E5E7EB] focus:outline-none cursor-pointer"
            aria-label="Ordenar canciones"
          >
            <option value="az" className="bg-[#13161F]">
              Ascendente (A–Z)
            </option>
            <option value="za" className="bg-[#13161F]">
              Descendente (Z–A)
            </option>
            <option value="bpm_asc" className="bg-[#13161F]">
              BPM ↑ (Lento a Rápido)
            </option>
            <option value="bpm_desc" className="bg-[#13161F]">
              BPM ↓ (Rápido a Lento)
            </option>
            <option value="key_asc" className="bg-[#13161F]">
              Tono ↑ (A–G)
            </option>
            <option value="key_desc" className="bg-[#13161F]">
              Tono ↓ (G–A)
            </option>
            <option value="recent" className="bg-[#13161F]">
              Más recientes
            </option>
          </select>
        </div>
      </div>

      {/* Empty State */}
      {library.length === 0 ? (
        <div className="bg-[#13161F]/70 border border-dashed border-white/[0.12] rounded-2xl p-10 flex flex-col items-center text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Music className="w-8 h-8" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h2 className="text-base font-bold text-white">Tu librería está vacía</h2>
            <p className="text-xs text-[#8B93A4] leading-relaxed">
              Pulso inicia limpio para que subas tus propios multitracks (ALAC, FLAC, AIFF, WAV, MP3, AAC, OGG Vorbis y WMA).
              Si falta Click/Tempo o Guía/Cues, podrás elegir qué archivo cumple cada función antes de importar.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090A0D] text-xs font-bold cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              Cargar Carpeta Multitrack
            </button>
          </div>
        </div>
      ) : filteredSongs.length === 0 ? (
        <div className="bg-[#13161F]/60 border border-white/[0.06] rounded-2xl p-8 text-center text-xs text-[#8B93A4]">
          No hay canciones que coincidan con tu búsqueda o filtro de artista.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredSongs.map((song) => {
            const inSetlist = setlistIds.has(song.id);
            const confirmDel = pendingDeleteId === song.id;
            return (
              <div
                key={song.id}
                className="bg-[#13161F]/90 border border-white/[0.07] hover:border-white/[0.16] rounded-2xl p-4 flex flex-col justify-between gap-3 transition-all"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center shrink-0">
                      {song.coverImage ? (
                        <img src={song.coverImage} alt={song.title} className="w-full h-full object-cover" />
                      ) : (
                        <Music className="w-5 h-5 text-amber-400/70" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">{song.title}</h3>
                      <p className="text-xs text-[#8B93A4] truncate mt-0.5">
                        {song.artist || 'Sin artista'} · {song.stems.length} pistas · {song.timeSignatureNumerator}/{song.timeSignatureDenominator}
                      </p>
                      {(song.description || song.notes) && (
                        <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                          {song.description || song.notes}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div className="flex items-center gap-1">
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[11px] font-mono font-bold text-amber-400">
                        {song.originalKey}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[11px] font-mono tabular-nums text-[#E5E7EB]">
                        {song.bpm} BPM
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-[#8B93A4]">
                      {song.timeSignatureNumerator}/{song.timeSignatureDenominator}
                    </span>
                  </div>
                </div>

                {/* Color section preview bar */}
                {song.sections.length > 0 && (
                  <div className="flex h-2 rounded-full overflow-hidden gap-0.5 bg-[#0B0D11]">
                    {song.sections.map((sec) => (
                      <div
                        key={sec.id}
                        style={{ backgroundColor: sec.color, flexGrow: Math.max(1, sec.lengthBars) }}
                        title={sec.label}
                      />
                    ))}
                  </div>
                )}

                {/* Auto-Gain Leveling Badge */}
                <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                  <button
                    type="button"
                    onClick={() => onToggleSongAutoGain?.(song.id)}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border transition-all cursor-pointer ${
                      song.autoGainEnabled !== false
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                        : 'bg-white/[0.04] border-white/[0.08] text-[#8B93A4]'
                    }`}
                    title="Activar o desactivar Auto-Gain para esta canción"
                  >
                    <span className="font-bold">AUTO-GAIN</span>
                    {typeof song.trimGain === 'number' ? (
                      <span>
                        {song.trimGain >= 1 ? '+' : ''}
                        {(20 * Math.log10(Math.max(0.1, song.trimGain))).toFixed(1)} dB
                      </span>
                    ) : (
                      <span>0.0 dB</span>
                    )}
                  </button>
                  <div className="flex items-center gap-2 text-[#8B93A4]">
                    {typeof song.integratedRmsDb === 'number' && (
                      <span title="RMS integrado / Pico máximo">
                        RMS {song.integratedRmsDb.toFixed(1)} · PK {(song.peakDb ?? -1).toFixed(1)}
                      </span>
                    )}
                    {onRecalculateAutoGain && (
                      <button
                        type="button"
                        onClick={() => onRecalculateAutoGain(song.id)}
                        className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[9.5px] font-sans font-semibold text-[#D1D5DB] cursor-pointer"
                        title="Recalcular Auto-Gain desde las pistas cargadas"
                      >
                        Analizar
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onAddToSetlist(song)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      inSetlist
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                        : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-[#090A0D]'
                    }`}
                  >
                    {inSetlist ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        En Setlist (Duplicar)
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        Agregar al Setlist
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditSong(song)}
                    className="h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[#D1D5DB] hover:text-white inline-flex items-center gap-1 text-[11px] cursor-pointer"
                    title="Editar foto, artista, BPM, compás y descripción"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDownloadSongJson(song)}
                    className="h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[#D1D5DB] hover:text-white inline-flex items-center gap-1 text-[11px] cursor-pointer"
                    title="Descargar ficha JSON de la canción"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (confirmDel) {
                        onDeleteFromLibrary(song.id);
                        setPendingDeleteId(null);
                      } else {
                        setPendingDeleteId(song.id);
                        window.setTimeout(() => {
                          setPendingDeleteId((prev) => (prev === song.id ? null : prev));
                        }, 3000);
                      }
                    }}
                    className={`h-8 px-2.5 rounded-xl border inline-flex items-center gap-1 text-[11px] font-semibold transition-all cursor-pointer ${
                      confirmDel
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-white/[0.04] border-white/[0.08] text-[#8B93A4] hover:text-rose-300 hover:border-rose-500/30'
                    }`}
                    title={confirmDel ? 'Haz clic otra vez para eliminar' : 'Eliminar de Mi Librería'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {confirmDel && <span>Confirmar</span>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
