import { SectionColorRule, Song, SongSection } from '../types/audio';

export const DEFAULT_SECTION_COLOR_RULES: SectionColorRule[] = [
  // Intro / Outro: Azul / Cian
  {
    id: 'rule-intro',
    groupName: 'INTRO',
    color: '#3B82F6',
    aliases: ['intro', 'int', 'introduccion', 're-intro', 'reintro', 'apertura', 'in'],
  },
  {
    id: 'rule-outro',
    groupName: 'OUTRO',
    color: '#06B6D4',
    aliases: ['outro', 'salida', 'out'],
  },
  // Verso (Verse 1, 2, 3...): Verde / Esmeralda
  {
    id: 'rule-verso',
    groupName: 'VERSO',
    color: '#10B981',
    aliases: [
      'verso', 'verso 1', 'verso 2', 'verso 3', 'verso 4', 'verso 5', 'verso 6',
      'verse', 'verse 1', 'verse 2', 'verse 3', 'verse 4', 'verse 5', 'verse 6',
      'estrofa', 'estrofa 1', 'estrofa 2', 'estrofa 3',
      'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v', 'verso i', 'verso ii', 'verso iii',
    ],
  },
  // Pre-Coro (Pre-Chorus): Ámbar / Amarillo
  {
    id: 'rule-precoro',
    groupName: 'PRE-CORO',
    color: '#F59E0B',
    aliases: [
      'precoro', 'pre coro', 'pre-coro', 'pre-chorus', 'pre chorus', 'prechorus',
      'preestribillo', 'pre-estribillo', 'pre estribillo', 'pc', 'pre', 'pcoro',
    ],
  },
  // Coro (Chorus): Rojo / Coral
  {
    id: 'rule-coro',
    groupName: 'CORO',
    color: '#EF4444',
    aliases: [
      'coro', 'coro 1', 'coro 2', 'coro 3', 'coro 4',
      'chorus', 'chorus 1', 'chorus 2', 'chorus 3', 'chorus 4',
      'estribillo', 'postcoro', 'post-coro', 'post coro', 'post-chorus',
      'c1', 'c2', 'c3', 'c4', 'c', 'coro i', 'coro ii', 'coro iii',
    ],
  },
  // Puente (Bridge): Morado / Violeta
  {
    id: 'rule-puente',
    groupName: 'PUENTE',
    color: '#8B5CF6',
    aliases: [
      'puente', 'puente 1', 'puente 2', 'puente 3',
      'bridge', 'bridge 1', 'bridge 2', 'bridge 3',
      'b1', 'b2', 'b3', 'b', 'p1', 'p2', 'pte', 'puente i', 'puente ii', 'puente iii',
    ],
  },
  // Interludio: Naranja
  {
    id: 'rule-interludio',
    groupName: 'INTERLUDIO',
    color: '#F97316',
    aliases: ['interludio', 'interlude', 'transicion', 'inter', 'il', 'breakdown', 'puente instrumental'],
  },
  // Instrumental / Solo: Índigo
  {
    id: 'rule-instrumental',
    groupName: 'INSTRUMENTAL',
    color: '#6366F1',
    aliases: ['instrumental', 'inst', 'ins', 'solo', 'musica', 'banda', 'riff', 'lead', 'guitars'],
  },
  // Tag / Turnaround / Vamp: Rosa / Magenta
  {
    id: 'rule-tag',
    groupName: 'TAG / VAMP',
    color: '#EC4899',
    aliases: [
      'tag', 'turnaround', 'vamp', 'refrain', 'coda', 'espontaneo',
      'ministracion', 'adoracion', 'loop', 'vp', 'rap', 'rap 1', 'rap 2',
      'hook', 'coro suave', 'baja',
    ],
  },
  // Final / Ending: Gris pizarra / Azul oscuro
  {
    id: 'rule-final',
    groupName: 'FINAL',
    color: '#64748B',
    aliases: ['final', 'ending', 'fin', 'fade', 'cierre', 'stop', 'corte', 'diamante', 'silencio', 'end'],
  },
  {
    id: 'rule-en-blanco',
    groupName: 'EN BLANCO',
    color: '#475569',
    aliases: ['en blanco', 'blank', 'pausa'],
  },
];

export function normalizeSectionText(input: string): string {
  let clean = (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  // Strip repeated leading numeric / bracket / punctuation prefixes: "01 INTRO", "1. VERSO", "[03] - INS"
  for (let i = 0; i < 3; i++) {
    const next = clean
      .replace(/^[\[\(\{#]?\d+[\]\)\}.:\-_\s]+/, '')
      .replace(/^[\[\(\{#\s\-_.:]+/, '')
      .trim();
    if (next === clean) break;
    clean = next;
  }

  return clean
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getContrastTextColor(hexColor: string): '#090B10' | '#FFFFFF' {
  const raw = (hexColor || '').replace('#', '').trim();
  if (raw.length !== 6) return '#FFFFFF';
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return '#FFFFFF';
  // Relative luminance (WCAG)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#090B10' : '#FFFFFF';
}

export function resolveSectionColor(
  label: string,
  rules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES,
  fallbackColor = '#64748B'
): string {
  const activeRules = rules && rules.length > 0 ? rules : DEFAULT_SECTION_COLOR_RULES;
  const norm = normalizeSectionText(label);
  if (!norm) return fallbackColor;

  // 1) Coincidencia exacta
  for (const rule of activeRules) {
    if (normalizeSectionText(rule.groupName) === norm) {
      return rule.color;
    }
    for (const alias of rule.aliases) {
      if (normalizeSectionText(alias) === norm) {
        return rule.color;
      }
    }
  }

  // 2) Coincidencia más específica (prioriza palabras completas y mayor longitud)
  let bestColor: string | null = null;
  let bestScore = -1;

  for (const rule of activeRules) {
    const candidates = [rule.groupName, ...rule.aliases];
    for (const cand of candidates) {
      const cNorm = normalizeSectionText(cand);
      if (!cNorm) continue;

      const escaped = cNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryRegex = new RegExp(`(^|\\s)${escaped}(\\s|$)`);

      if (boundaryRegex.test(norm)) {
        const score = cNorm.length + 100;
        if (score > bestScore) {
          bestScore = score;
          bestColor = rule.color;
        }
      } else if (cNorm.length >= 3 && norm.startsWith(cNorm)) {
        const score = cNorm.length + 50;
        if (score > bestScore) {
          bestScore = score;
          bestColor = rule.color;
        }
      } else if (cNorm.length >= 4 && norm.includes(cNorm)) {
        const score = cNorm.length;
        if (score > bestScore) {
          bestScore = score;
          bestColor = rule.color;
        }
      }
    }
  }

  return bestColor ?? fallbackColor;
}

export function applyColorRulesToSections(
  sections: SongSection[],
  rules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES
): SongSection[] {
  return sections.map((sec) => ({
    ...sec,
    color: resolveSectionColor(sec.label || sec.shortLabel || '', rules, '#64748B'),
  }));
}

export function applyColorRulesToSongs(
  songs: Song[],
  rules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES
): Song[] {
  return songs.map((song) => ({
    ...song,
    sections: applyColorRulesToSections(song.sections, rules),
  }));
}

