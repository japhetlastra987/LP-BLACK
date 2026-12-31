import React, { useState } from 'react';
import { Layers, Plus, Trash2, X } from 'lucide-react';
import { buildOutputBuses } from '../data/defaultSetlist';
import { BusGroupConfig, BusGroupId, OutputChannelCount, Song, StemTrack } from '../types/audio';

interface BusGroupsModalProps {
  groups: BusGroupConfig[];
  outputChannelCount: OutputChannelCount;
  customAuxLabels?: Record<string, string>;
  activeSong: Song | null;
  onUpdateGroups: (next: BusGroupConfig[]) => void;
  onUpdateStem: (stemId: string, patch: Partial<StemTrack>) => void;
  onClose: () => void;
}

const PRESET_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#EAB308', '#84CC16',
  '#22C55E', '#10B981', '#06B6D4', '#38BDF8', '#3B82F6',
  '#6366F1', '#8B5CF6', '#A855F7', '#EC4899', '#F43F5E',
];

export function BusGroupsModal({
  groups,
  outputChannelCount,
  customAuxLabels,
  activeSong,
  onUpdateGroups,
  onUpdateStem,
  onClose,
}: BusGroupsModalProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#38BDF8');
  const outputBuses = buildOutputBuses(outputChannelCount, customAuxLabels);
  const [newOut, setNewOut] = useState(outputBuses[0]?.id ?? 'out-1-2');

  const handleAddGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const label = newName.trim();
    const id = `grp-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`;
    const next: BusGroupConfig[] = [
      ...groups,
      {
        id,
        label,
        shortLabel: label.slice(0, 10),
        color: newColor,
        outputBusId: newOut,
      },
    ];
    onUpdateGroups(next);
    setNewName('');
  };

  const handleUpdateGroup = (id: string, patch: Partial<BusGroupConfig>) => {
    const next = groups.map((g) => (g.id === id ? { ...g, ...patch } : g));
    onUpdateGroups(next);
    const updated = next.find((g) => g.id === id);
    if (updated && activeSong) {
      activeSong.stems
        .filter((s) => s.busGroupId === id)
        .forEach((s) => {
          onUpdateStem(s.id, {
            ...(patch.color ? { color: patch.color, customColor: patch.color } : {}),
            ...(patch.outputBusId ? { outputBusId: patch.outputBusId } : {}),
          });
        });
    }
  };

  const handleDeleteGroup = (id: string) => {
    if (groups.length <= 1) return;
    onUpdateGroups(groups.filter((g) => g.id !== id));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Configuración de Agrupaciones"
    >
      <div
        className="w-full max-w-[780px] max-h-[88vh] flex flex-col bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-400">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Agrupaciones de Pistas, Color y Salidas (OUT)</h2>
              <p className="text-[11px] text-[#8B93A4]">
                Define grupos personalizados con su color y salida física para rutear y organizar todas tus canciones.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-[#8B93A4] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Create new group */}
          <form onSubmit={handleAddGroup} className="p-3.5 rounded-2xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex flex-wrap items-end gap-2.5">
            <label className="flex-1 min-w-[160px]">
              <span className="text-[10px] font-bold text-[#8B93A4] block mb-1">Nombre de Agrupación</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Percusión, Metales, Coros..."
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-white"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold text-[#8B93A4] block mb-1">Color</span>
              <input
                type="color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                className="w-11 h-9 rounded-lg border border-white/[0.15] bg-transparent cursor-pointer"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold text-[#8B93A4] block mb-1">Salida Física (OUT)</span>
              <select
                value={newOut}
                onChange={(e) => setNewOut(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-white"
              >
                {outputBuses.map((b) => (
                  <option key={b.id} value={b.id} className="bg-[#13161F]">
                    {b.shortLabel} ({b.channels})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="h-9 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#090A0D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Crear Grupo
            </button>
          </form>

          {/* Existing groups list */}
          <div className="space-y-2">
            {groups.map((grp) => (
              <div
                key={grp.id}
                className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex flex-wrap items-center gap-3"
              >
                <input
                  type="color"
                  value={grp.color}
                  onChange={(e) => handleUpdateGroup(grp.id, { color: e.target.value })}
                  className="w-8 h-8 rounded-lg border border-white/[0.2] bg-transparent cursor-pointer shrink-0"
                  title="Color del grupo"
                />
                <input
                  type="text"
                  value={grp.label}
                  onChange={(e) => handleUpdateGroup(grp.id, { label: e.target.value, shortLabel: e.target.value.slice(0, 12) })}
                  className="flex-1 min-w-[140px] h-8 px-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs font-semibold text-white"
                />
                <div className="hidden sm:flex items-center gap-1">
                  {PRESET_COLORS.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleUpdateGroup(grp.id, { color: c })}
                      className={`w-4 h-4 rounded-full cursor-pointer border ${grp.color === c ? 'border-white scale-110' : 'border-transparent opacity-70 hover:opacity-100'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <select
                  value={grp.outputBusId}
                  onChange={(e) => handleUpdateGroup(grp.id, { outputBusId: e.target.value })}
                  className="h-8 px-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs font-mono text-white"
                >
                  {outputBuses.map((b) => (
                    <option key={b.id} value={b.id} className="bg-[#13161F]">
                      {b.shortLabel}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleDeleteGroup(grp.id)}
                  className="p-1.5 rounded-lg text-[#8B93A4] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  title="Eliminar grupo"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Assign active song stems to groups */}
          {activeSong && activeSong.stems.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
              <h3 className="text-xs font-bold text-white">
                Asignar Pistas de "{activeSong.title}" a sus Agrupaciones
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeSong.stems.map((stem) => (
                  <div
                    key={stem.id}
                    className="p-2 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: stem.customColor ?? stem.color }}
                      />
                      <span className="text-xs text-white truncate">{stem.name}</span>
                    </div>
                    <select
                      value={stem.busGroupId}
                      onChange={(e) => {
                        const targetGrp = groups.find((g) => g.id === e.target.value);
                        if (targetGrp) {
                          onUpdateStem(stem.id, {
                            busGroupId: targetGrp.id as BusGroupId,
                            color: targetGrp.color,
                            customColor: targetGrp.color,
                            outputBusId: targetGrp.outputBusId,
                          });
                        }
                      }}
                      className="h-7 px-2 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[11px] text-white"
                    >
                      {groups.map((g) => (
                        <option key={g.id} value={g.id} className="bg-[#13161F]">
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
