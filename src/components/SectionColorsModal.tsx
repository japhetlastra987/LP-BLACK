import React, { useState } from 'react';
import { Palette, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { DEFAULT_SECTION_COLOR_RULES } from '../data/sectionColors';
import { SectionColorRule } from '../types/audio';

interface SectionColorsModalProps {
  rules: SectionColorRule[];
  onClose: () => void;
  onChangeRules: (nextRules: SectionColorRule[]) => void;
}

export function SectionColorsModal({
  rules,
  onClose,
  onChangeRules,
}: SectionColorsModalProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#FF8C00');

  const handleUpdateColor = (id: string, color: string) => {
    onChangeRules(rules.map((r) => (r.id === id ? { ...r, color } : r)));
  };

  const handleUpdateName = (id: string, groupName: string) => {
    onChangeRules(
      rules.map((r) =>
        r.id === id
          ? {
              ...r,
              groupName,
              aliases: Array.from(
                new Set([groupName.toLowerCase().trim(), ...r.aliases])
              ),
            }
          : r
      )
    );
  };

  const handleDelete = (id: string) => {
    onChangeRules(rules.filter((r) => r.id !== id));
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim().toUpperCase();
    if (!clean) return;
    const rule: SectionColorRule = {
      id: `rule-custom-${Date.now()}`,
      groupName: clean,
      color: newColor,
      aliases: [clean.toLowerCase()],
    };
    onChangeRules([rule, ...rules]);
    setNewName('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#13161F] border border-white/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
              <Palette className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Reglas Globales de Color por Sección
              </h2>
              <p className="text-[11px] text-[#8B93A4]">
                Al cambiar cualquier color se actualiza automáticamente en todas las canciones (insensible a mayúsculas y tildes).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeRules(DEFAULT_SECTION_COLOR_RULES)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px] font-semibold text-[#D1D5DB] hover:bg-white/[0.1] cursor-pointer"
              title="Restaurar paleta oficial"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/[0.05] text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Add New Rule */}
        <form
          onSubmit={handleAdd}
          className="px-5 py-3 bg-[#0C0F16] border-b border-white/[0.06] flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nuevo grupo (ej. INTRO 2, PRE CORO)"
            className="flex-1 min-w-[180px] h-9 px-3 text-xs rounded-xl bg-white/[0.05] border border-white/[0.08] text-white placeholder:text-[#6B7280] focus:outline-none focus:border-amber-400"
          />
          <input
            type="color"
            value={newColor}
            onChange={(e) => setNewColor(e.target.value)}
            className="h-9 w-11 rounded-lg bg-transparent border border-white/[0.12] cursor-pointer"
          />
          <span className="font-mono text-[11px] text-[#9CA3AF] w-16">{newColor.toUpperCase()}</span>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-amber-500 text-[#090A0D] text-xs font-bold hover:bg-amber-400 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Agregar regla
          </button>
        </form>

        {/* Editable Rules Table */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#0D1017] border border-white/[0.06] hover:border-white/[0.14] transition-colors"
              >
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                  style={{ backgroundColor: rule.color }}
                />
                <input
                  type="text"
                  value={rule.groupName}
                  onChange={(e) => handleUpdateName(rule.id, e.target.value)}
                  className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white uppercase focus:outline-none"
                />
                <input
                  type="color"
                  value={rule.color}
                  onChange={(e) => handleUpdateColor(rule.id, e.target.value.toUpperCase())}
                  className="w-7 h-7 rounded-md bg-transparent border border-white/[0.12] cursor-pointer shrink-0"
                  title="Cambiar color"
                />
                <span className="font-mono text-[10px] text-[#9CA3AF] w-[58px] text-right shrink-0">
                  {rule.color.toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={() => handleDelete(rule.id)}
                  className="p-1 text-[#6B7280] hover:text-rose-400 cursor-pointer shrink-0"
                  title="Eliminar regla"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-white/[0.06] bg-[#0C0F16] flex items-center justify-between">
          <span className="text-[11px] text-[#8B93A4]">
            {rules.length} reglas activas · guardadas localmente
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-amber-500 text-[#090A0D] text-xs font-bold hover:bg-amber-400 cursor-pointer"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
