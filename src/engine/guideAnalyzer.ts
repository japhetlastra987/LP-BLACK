import { DEFAULT_SECTION_COLOR_RULES, resolveSectionColor } from '../data/sectionColors';
import { SectionColorRule, Song, SongSection, TempoMapPoint } from '../types/audio';
import { detectExactBpmFromClickBuffer } from './dspAnalyzer';

export type CanonicalSectionType =
  | 'intro'
  | 'reintro'
  | 'verse'
  | 'prechorus'
  | 'chorus'
  | 'postchorus'
  | 'bridge'
  | 'outro'
  | 'ending'
  | 'instrumental'
  | 'solo'
  | 'interlude'
  | 'turnaround'
  | 'riff'
  | 'breakdown'
  | 'buildup'
  | 'drop'
  | 'tag'
  | 'vamp'
  | 'acapella';

export interface SectionDictEntry {
  type: CanonicalSectionType;
  labelEs: string;
  shortPrefix: string;
  color: string;
  repeatable: boolean;
  aliases: string[];
}

/**
 * Exhaustive bilingual dictionary (Español & English) covering base structure,
 * instrumental cues, live dynamics, and worship/spontaneous arrangements.
 * Color coding follows live stage readability:
 * - Intro/Re-Intro/Outro/Ending/Stop -> Gray (#94A3B8)
 * - Verses -> Blue (#38BDF8)
 * - Pre-Chorus / Post-Chorus -> Orange (#FB923C)
 * - Chorus -> Red (#F43F5E)
 * - Bridge -> Purple (#A855F7)
 * - Instrumentals / Solos / Interlude / Turnaround / Riff / Vamp -> Emerald (#10B981)
 * - Breakdown / Build Up / Drop / Tag / Acapella -> Yellow/Amber (#EAB308)
 */
export const SECTION_DICTIONARY: SectionDictEntry[] = [
  {
    type: 'reintro',
    labelEs: 'Re-Intro',
    shortPrefix: 'RI',
    color: '#94A3B8',
    repeatable: true,
    aliases: ['re-intro', 're intro', 'reintro', 'segunda intro'],
  },
  {
    type: 'intro',
    labelEs: 'Intro',
    shortPrefix: 'INT',
    color: '#94A3B8',
    repeatable: false,
    aliases: ['intro', 'introducción', 'introduccion', 'entrada', 'inicio'],
  },
  {
    type: 'prechorus',
    labelEs: 'Pre-Coro',
    shortPrefix: 'PC',
    color: '#FB923C',
    repeatable: true,
    aliases: ['pre-coro', 'pre coro', 'precoro', 'pre-chorus', 'pre chorus', 'prechorus', 'pre-estribillo'],
  },
  {
    type: 'postchorus',
    labelEs: 'Post-Coro',
    shortPrefix: 'PTC',
    color: '#FB923C',
    repeatable: true,
    aliases: ['post-coro', 'post coro', 'postcoro', 'post-chorus', 'post chorus', 'postchorus'],
  },
  {
    type: 'chorus',
    labelEs: 'Coro',
    shortPrefix: 'C',
    color: '#F43F5E',
    repeatable: true,
    aliases: ['coro', 'estribillo', 'chorus', 'refrain', 'coros'],
  },
  {
    type: 'verse',
    labelEs: 'Verso',
    shortPrefix: 'V',
    color: '#38BDF8',
    repeatable: true,
    aliases: ['verso', 'estrofa', 'verse', 'stanza'],
  },
  {
    type: 'bridge',
    labelEs: 'Puente',
    shortPrefix: 'B',
    color: '#A855F7',
    repeatable: true,
    aliases: ['puente', 'bridge', 'puente musical'],
  },
  {
    type: 'ending',
    labelEs: 'Ending',
    shortPrefix: 'END',
    color: '#94A3B8',
    repeatable: false,
    aliases: ['ending', 'corte', 'silencio', 'stop', 'silence', 'diamond', 'diamante', 'calderon', 'calderón', 'hit', 'big ending'],
  },
  {
    type: 'outro',
    labelEs: 'Final',
    shortPrefix: 'OUT',
    color: '#94A3B8',
    repeatable: false,
    aliases: ['outro', 'final', 'cierre', 'salida', 'fade out', 'fade'],
  },
  {
    type: 'solo',
    labelEs: 'Solo',
    shortPrefix: 'SOL',
    color: '#10B981',
    repeatable: true,
    aliases: [
      'guitar solo', 'solo de guitarra', 'solo guitarra',
      'piano solo', 'solo de piano', 'solo piano',
      'drum solo', 'solo de bateria', 'solo de batería', 'solo bateria',
      'sax solo', 'solo de sax', 'solo de saxofon', 'solo de saxofón',
      'bass solo', 'solo de bajo',
      'synth solo', 'solo de sinte', 'solo',
    ],
  },
  {
    type: 'instrumental',
    labelEs: 'Instrumental',
    shortPrefix: 'INS',
    color: '#10B981',
    repeatable: true,
    aliases: ['instrumental', 'música', 'musica', 'banda', 'todos', 'full band'],
  },
  {
    type: 'interlude',
    labelEs: 'Interludio',
    shortPrefix: 'IL',
    color: '#10B981',
    repeatable: true,
    aliases: ['interludio', 'interlude', 'transición', 'transicion', 'descanso'],
  },
  {
    type: 'turnaround',
    labelEs: 'Turnaround',
    shortPrefix: 'TA',
    color: '#10B981',
    repeatable: true,
    aliases: ['turnaround', 'turn around', 'vuelta', 'regreso', 'de nuevo'],
  },
  {
    type: 'riff',
    labelEs: 'Riff',
    shortPrefix: 'RF',
    color: '#10B981',
    repeatable: true,
    aliases: ['lead', 'riff', 'motivo', 'melodía', 'melodia', 'hook', 'lick'],
  },
  {
    type: 'vamp',
    labelEs: 'Vamp',
    shortPrefix: 'VP',
    color: '#10B981',
    repeatable: true,
    aliases: ['vamp', 'loop', 'ministración', 'ministracion', 'espontáneo', 'espontaneo', 'improvisación', 'improvisacion', 'adoración', 'adoracion', 'repeat', 'repetir'],
  },
  {
    type: 'breakdown',
    labelEs: 'Breakdown',
    shortPrefix: 'BRK',
    color: '#EAB308',
    repeatable: true,
    aliases: ['breakdown', 'break down', 'bajón', 'bajon', 'suave', 'baja', 'down', 'quiet', 'soft', 'calm', 'solo piano'],
  },
  {
    type: 'buildup',
    labelEs: 'Build Up',
    shortPrefix: 'BLD',
    color: '#EAB308',
    repeatable: true,
    aliases: ['build up', 'buildup', 'build', 'subida', 'crescendo', 'crece', 'arriba', 'subir'],
  },
  {
    type: 'drop',
    labelEs: 'Drop',
    shortPrefix: 'DRP',
    color: '#EAB308',
    repeatable: true,
    aliases: ['drop', 'explosión', 'explosion', 'clímax', 'climax', 'peak', 'fuerte'],
  },
  {
    type: 'tag',
    labelEs: 'Tag',
    shortPrefix: 'TAG',
    color: '#EAB308',
    repeatable: true,
    aliases: ['tag', 'repetición', 'repeticion', 'coda', 'última vez', 'ultima vez'],
  },
  {
    type: 'acapella',
    labelEs: 'Acapella',
    shortPrefix: 'ACP',
    color: '#EAB308',
    repeatable: true,
    aliases: ['acapella', 'a capella', 'a cappella', 'voces solas', 'solo voces', 'sin banda', 'vocals only'],
  },
];

export interface DetectedVoiceCue {
  id: string;
  rawText: string;
  matchedType: CanonicalSectionType;
  displayLabel: string;
  shortLabel: string;
  color: string;
  voiceStartSec: number;
  voiceEndSec: number;
  hasLongCount: boolean;
  snappedBar: number;
}

export interface GuideAnalysisResult {
  detectedBpm: number;
  detectedMeterNumerator: number;
  detectedMeterDenominator: number;
  meterLabel: string;
  totalBars: number;
  voiceCues: DetectedVoiceCue[];
  sections: SongSection[];
  tempoMap: TempoMapPoint[];
  confidence: number;
  source: 'guide-buffer' | 'click-plus-guide' | 'transcript' | 'heuristic';
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Preserves original MIDI/WAV/Guide cue marker text while normalizing common
 * English/Spanish shorthand to crisp uppercase multitrack labels
 * (INTRO, VERSO 1, VERSO 2, PRE-CORO, CORO 1, CORO 2, PUENTE, INTERLUDIO, INSTRUMENTAL, SOLO, FINAL).
 */
export function normalizeMultitrackSectionLabel(raw: string): string {
  const cleaned = (raw || '')
    .replace(/^[\[\(\{#]?\d+[\]\)\}.:\-_\s]+/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'INTRO';

  const norm = normalizeText(cleaned);
  // Ignore generic placeholder names like "seccion 1"
  if (/^seccion\s*\d+$/.test(norm) || /^section\s*\d+$/.test(norm)) {
    return 'INSTRUMENTAL';
  }

  const numMatch = norm.match(/\b(\d+)\s*$/);
  const num = numMatch ? ` ${numMatch[1]}` : '';

  if (/\b(pre\s*coro|pre\s*chorus|precoro|prechorus|pre\s*estribillo|pc)\b/.test(norm)) {
    return `PRE-CORO${num}`;
  }
  if (/\b(post\s*coro|post\s*chorus|postcoro|postchorus)\b/.test(norm)) {
    return `CORO${num || ' 2'}`;
  }
  if (/\b(re\s*intro|reintro)\b/.test(norm)) return `INTRO${num}`;
  if (/\b(intro|introduccion|int)\b/.test(norm)) return `INTRO${num}`;
  if (/\b(verso|verse|estrofa|v\d?)\b/.test(norm) && !/\bvamp\b/.test(norm)) {
    return `VERSO${num || ' 1'}`;
  }
  if (/\b(coro|chorus|estribillo|c\d?)\b/.test(norm)) {
    return `CORO${num || ' 1'}`;
  }
  if (/\b(puente|bridge|pte|b\d?)\b/.test(norm)) return `PUENTE${num}`;
  if (/\b(interludio|interlude|inter)\b/.test(norm)) return `INTERLUDIO${num}`;
  if (/\b(solo|guitar\s*solo|piano\s*solo|drum\s*solo|sax\s*solo)\b/.test(norm)) return `SOLO${num}`;
  if (/\b(instrumental|inst|ins|turnaround|riff)\b/.test(norm)) return `INSTRUMENTAL${num}`;
  if (/\b(final|outro|ending|cierre|salida|end|fin)\b/.test(norm)) return 'FINAL';

  return cleaned.toUpperCase();
}

/** Matches a spoken phrase against the exhaustive bilingual dictionary */
export function matchSectionFromPhrase(phrase: string): {
  entry: SectionDictEntry;
  customDetail?: string;
} {
  const norm = normalizeText(phrase);
  for (const entry of SECTION_DICTIONARY) {
    for (const alias of entry.aliases) {
      const aNorm = normalizeText(alias);
      if (norm.includes(aNorm)) {
        // Detect instrument detail for Solos
        if (entry.type === 'solo') {
          if (norm.includes('guitar')) return { entry, customDetail: 'Solo Guitarra' };
          if (norm.includes('piano') || norm.includes('keys') || norm.includes('tecla')) {
            return { entry, customDetail: 'Solo Piano' };
          }
          if (norm.includes('drum') || norm.includes('bater')) {
            return { entry, customDetail: 'Solo Batería' };
          }
          if (norm.includes('sax')) return { entry, customDetail: 'Solo Sax' };
          if (norm.includes('bass') || norm.includes('bajo')) return { entry, customDetail: 'Solo Bajo' };
        }
        return { entry };
      }
    }
  }
  // Fallback to Instrumental (emerald) if phrase is unrecognized
  const fallback = SECTION_DICTIONARY.find((e) => e.type === 'instrumental')!;
  return { entry: fallback };
}

/**
 * Checks if a spoken phrase contains a count-in (e.g. "Coro, 2, 3, 4", "Intro, 1, 2")
 */
function hasCountInWords(phrase: string): boolean {
  const norm = normalizeText(phrase);
  return /\b(1|2|3|4|uno|dos|tres|cuatro|one|two|three|four|in|ya|go)\b/.test(norm);
}

/**
 * Zero-Latency Snap rule:
 * - Long count-in ("Coro, 2, 3, 4", "Intro, 1, 2", or burst >= 1.6 beats):
 *   Snap marker to EXACT Beat 1 of the bar IMMEDIATELY AFTER voiceEndSec.
 * - Quick warning ("Puente" on beat 4, or burst < 1.6 beats):
 *   Snap marker to Beat 1 of the NEXT bar right after voiceStartSec.
 */
export function snapVoiceCueToBar(
  voiceStartSec: number,
  voiceEndSec: number,
  bpm: number,
  beatsPerBar: number,
  hasCount: boolean,
  barOffset = 0,
  totalBars = 999
): number {
  const secPerBeat = 60 / Math.max(40, bpm);
  const secPerBar = secPerBeat * Math.max(2, beatsPerBar);
  const burstBeats = (voiceEndSec - voiceStartSec) / secPerBeat;

  let rawBar: number;
  if (hasCount || burstBeats >= 1.6) {
    // Downbeat immediately after count finishes (small 80ms guard against overhang)
    rawBar = Math.floor((voiceEndSec + 0.08) / secPerBar) + 2;
  } else {
    // Quick warning before bar boundary -> snap to start of next bar
    rawBar = Math.floor(voiceStartSec / secPerBar) + 2;
  }

  // If the phrase begins very close to Bar 1 beat 1 (song intro count), allow bar 1
  if (voiceStartSec < secPerBar * 0.2 && barOffset === 0) {
    rawBar = 1;
  }

  return Math.max(1, Math.min(totalBars, rawBar + Math.round(barOffset)));
}

/** Auto-numbers repeated sections sequentially (Verso 1, Verso 2, Coro 1, Coro 2...) and enforces metric bar-grid timestamps */
export function buildContinuousSections(
  rawMarkers: {
    startBar: number;
    entry: SectionDictEntry;
    customDetail?: string;
    rawCueText?: string;
  }[],
  totalBars: number,
  seedPrefix: string,
  exactBpm = 120,
  beatsPerBar = 4,
  colorRules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES
): SongSection[] {
  const barDuration = (60 / Math.max(40, exactBpm)) * Math.max(2, beatsPerBar);
  const sorted = [...rawMarkers]
    .sort((a, b) => a.startBar - b.startBar)
    .filter((m, idx, arr) => idx === 0 || m.startBar !== arr[idx - 1].startBar);

  // Guarantee continuous coverage starting strictly from Bar 1 without inventing fake cues
  if (sorted.length === 0 || sorted[0].startBar > 1) {
    const introEntry = SECTION_DICTIONARY.find((e) => e.type === 'intro')!;
    sorted.unshift({ startBar: 1, entry: introEntry, rawCueText: '' });
  }

  const counters: Record<string, number> = {};
  const totals: Record<string, number> = {};
  sorted.forEach((m) => {
    const key = m.customDetail ?? m.entry.type;
    totals[key] = (totals[key] ?? 0) + 1;
  });

  const sections: SongSection[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    const nextStart = i < sorted.length - 1 ? sorted[i + 1].startBar : totalBars + 1;
    const lengthBars = Math.max(1, nextStart - curr.startBar);
    const key = curr.customDetail ?? curr.entry.type;
    counters[key] = (counters[key] ?? 0) + 1;

    const needsNumber = curr.entry.repeatable && (totals[key] > 1 || ['verse', 'chorus'].includes(curr.entry.type));
    const baseLabel = curr.customDetail ?? curr.entry.labelEs;
    const label = needsNumber ? `${baseLabel} ${counters[key]}` : baseLabel;
    const shortLabel = needsNumber
      ? `${curr.entry.shortPrefix}${counters[key]}`
      : curr.entry.shortPrefix;

    const startTimeSec = Number(((curr.startBar - 1) * barDuration).toFixed(4));
    const endTimeSec = Number(((curr.startBar - 1 + lengthBars) * barDuration).toFixed(4));
    const cleanCueText = curr.rawCueText?.trim() || undefined;

    sections.push({
      id: `${seedPrefix}-gsec-${i}-${Date.now()}`,
      label,
      shortLabel,
      startBar: curr.startBar,
      lengthBars,
      startTimeSec,
      endTimeSec,
      color: resolveSectionColor(label, colorRules, curr.entry.color),
      cueText: cleanCueText,
      cueTextEn: cleanCueText,
    });
  }

  return sections;
}

/** Shifts all existing section boundaries by +/- barOffset without leaving gaps and updates exact startTimeSec/endTimeSec */
export function applyBarOffsetToSections(
  sections: SongSection[],
  barOffset: number,
  totalBars: number,
  exactBpm = 120,
  beatsPerBar = 4
): SongSection[] {
  if (sections.length === 0 || barOffset === 0) return sections;
  const barDuration = (60 / Math.max(40, exactBpm)) * Math.max(2, beatsPerBar);
  const shifted = sections.map((sec, idx) => {
    if (idx === 0) return { ...sec, startBar: 1 };
    const nextStart = Math.max(2, Math.min(totalBars, sec.startBar + barOffset));
    return { ...sec, startBar: nextStart };
  });

  return shifted.map((sec, idx) => {
    const next = shifted[idx + 1];
    const lengthBars = Math.max(1, (next ? next.startBar : totalBars + 1) - sec.startBar);
    return {
      ...sec,
      lengthBars,
      startTimeSec: Number(((sec.startBar - 1) * barDuration).toFixed(4)),
      endTimeSec: Number(((sec.startBar - 1 + lengthBars) * barDuration).toFixed(4)),
    };
  });
}

/** Detects BPM and approximate time signature from a Click or Guide AudioBuffer */
export function detectBpmAndMeter(buffer: AudioBuffer): {
  bpm: number;
  meterNumerator: number;
  meterDenominator: number;
  confidence: number;
} {
  const sr = buffer.sampleRate;
  const ch = buffer.getChannelData(0);
  const hop = Math.floor(sr * 0.02); // 20ms frames
  const frames = Math.max(1, Math.floor(ch.length / hop));
  const env = new Float32Array(frames);

  let maxE = 0.0001;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j += 4) {
      const s = ch[base + j] ?? 0;
      sum += s * s;
    }
    const rms = Math.sqrt(sum / Math.max(1, hop / 4));
    env[i] = rms;
    if (rms > maxE) maxE = rms;
  }

  const onsetTimes: number[] = [];
  const onsetAmps: number[] = [];
  for (let i = 1; i < frames - 1; i++) {
    const e = env[i] / maxE;
    const prev = env[i - 1] / maxE;
    const flux = e - prev;
    if (flux > 0.14 && e > 0.28 && env[i] >= env[i + 1]) {
      const t = (i * hop) / sr;
      if (onsetTimes.length === 0 || t - onsetTimes[onsetTimes.length - 1] > 0.22) {
        onsetTimes.push(t);
        onsetAmps.push(e);
      }
    }
  }

  // Fold inter-onset intervals into 66..170 BPM
  const buckets: Record<number, number> = {};
  for (let i = 1; i < Math.min(220, onsetTimes.length); i++) {
    const dt = onsetTimes[i] - onsetTimes[i - 1];
    if (dt < 0.18 || dt > 1.35) continue;
    let bpm = 60 / dt;
    while (bpm < 66) bpm *= 2;
    while (bpm > 170) bpm /= 2;
    const r = Math.round(bpm);
    buckets[r] = (buckets[r] ?? 0) + 1;
  }

  let bestBpm = 120;
  let bestCount = 0;
  for (const [k, v] of Object.entries(buckets)) {
    if (v > bestCount) {
      bestCount = v;
      bestBpm = Number(k);
    }
  }

  // Detect downbeat accent periodicity (3/4, 4/4, 6/8) from loud onsets
  let meterNumerator = 4;
  let meterDenominator = 4;
  if (onsetAmps.length >= 12) {
    const mean = onsetAmps.reduce((a, b) => a + b, 0) / onsetAmps.length;
    const scorePeriod = (p: number) => {
      let hit = 0;
      let total = 0;
      for (let i = 0; i < Math.min(48, onsetAmps.length); i += p) {
        total++;
        if (onsetAmps[i] > mean * 1.18) hit++;
      }
      return hit / Math.max(1, total);
    };
    const s3 = scorePeriod(3);
    const s4 = scorePeriod(4);
    const s6 = scorePeriod(6);
    if (s6 > s4 + 0.18 && bestBpm >= 110) {
      meterNumerator = 6;
      meterDenominator = 8;
    } else if (s3 > s4 + 0.15) {
      meterNumerator = 3;
      meterDenominator = 4;
    }
  }

  const confidence = Math.min(0.96, bestCount / Math.max(6, Math.min(35, onsetTimes.length * 0.45)));
  return { bpm: bestBpm, meterNumerator, meterDenominator, confidence };
}

/**
 * Analyzes an isolated Guide/Cue AudioBuffer via Voice Activity Detection (VAD)
 * to isolate speech bursts and snap section boundaries to exact downbeats.
 */
export function analyzeGuideAudioBuffer(
  guideBuffer: AudioBuffer,
  options: {
    clickBuffer?: AudioBuffer | null;
    fallbackBpm?: number;
    meterNumerator?: number;
    meterDenominator?: number;
    sensitivity: number; // 0..1
    barOffset: number; // -2..+2
    seedPrefix: string;
    transcriptHints?: string[];
    colorRules?: SectionColorRule[];
  }
): GuideAnalysisResult {
  const isFromClick = Boolean(options.clickBuffer);
  const bpmInfo = detectExactBpmFromClickBuffer(
    options.clickBuffer ?? guideBuffer,
    isFromClick
  );
  const detectedBpm = bpmInfo.confidence > 0.2 ? bpmInfo.bpm : (options.fallbackBpm ?? bpmInfo.bpm);
  const meterNum = options.meterNumerator ?? bpmInfo.meterNumerator;
  const meterDen = options.meterDenominator ?? bpmInfo.meterDenominator;
  const beatsPerBar = meterDen === 8 && meterNum === 6 ? 2 : meterNum;
  const secPerBar = (60 / detectedBpm) * beatsPerBar;
  const totalBars = Math.max(8, Math.ceil(guideBuffer.duration / secPerBar));

  // Extract RMS envelope strictly from the Guide stem (channel 0)
  const sr = guideBuffer.sampleRate;
  const data = guideBuffer.getChannelData(0);
  const frameSize = Math.floor(sr * 0.04); // 40ms frames
  const numFrames = Math.max(1, Math.floor(data.length / frameSize));
  const energies = new Float32Array(numFrames);
  let maxE = 0.0001;
  for (let i = 0; i < numFrames; i++) {
    let sum = 0;
    const base = i * frameSize;
    for (let j = 0; j < frameSize; j += 4) {
      const s = data[base + j] ?? 0;
      sum += s * s;
    }
    const rms = Math.sqrt(sum / Math.max(1, frameSize / 4));
    energies[i] = rms;
    if (rms > maxE) maxE = rms;
  }

  // Higher sensitivity -> lower VAD threshold -> catches softer voice cues
  const threshold = Math.max(0.06, 0.36 - options.sensitivity * 0.26);
  const minGapFrames = Math.ceil((secPerBar * 0.75) / 0.04); // group words in same phrase ("Coro, 2, 3, 4")

  const bursts: { startSec: number; endSec: number }[] = [];
  let inBurst = false;
  let burstStart = 0;
  let silenceFrames = 0;

  for (let i = 0; i < numFrames; i++) {
    const active = energies[i] / maxE >= threshold;
    if (active) {
      if (!inBurst) {
        inBurst = true;
        burstStart = i;
      }
      silenceFrames = 0;
    } else if (inBurst) {
      silenceFrames++;
      if (silenceFrames >= minGapFrames) {
        const startSec = (burstStart * frameSize) / sr;
        const endSec = ((i - silenceFrames) * frameSize) / sr;
        if (endSec - startSec >= 0.14) {
          bursts.push({ startSec, endSec });
        }
        inBurst = false;
        silenceFrames = 0;
      }
    }
  }
  if (inBurst) {
    const startSec = (burstStart * frameSize) / sr;
    const endSec = ((numFrames - 1) * frameSize) / sr;
    if (endSec - startSec >= 0.14) bursts.push({ startSec, endSec });
  }

  // Strictly NO invented cues: only generate cues when real speech bursts exist in the Guide AudioBuffer
  if (bursts.length === 0) {
    return {
      detectedBpm,
      detectedMeterNumerator: meterNum,
      detectedMeterDenominator: meterDen,
      meterLabel: `${meterNum}/${meterDen}`,
      totalBars,
      voiceCues: [],
      sections: buildContinuousSections(
        [],
        totalBars,
        options.seedPrefix,
        detectedBpm,
        beatsPerBar,
        options.colorRules ?? DEFAULT_SECTION_COLOR_RULES
      ),
      tempoMap: [{ id: `${options.seedPrefix}-tm-1`, bar: 1, bpm: detectedBpm, label: isFromClick ? 'Click exacto' : 'Auto' }],
      confidence: Math.max(0.1, bpmInfo.confidence),
      source: options.clickBuffer ? 'click-plus-guide' : 'guide-buffer',
    };
  }

  const STANDARD_STRUCTURE_SEQUENCE = (count: number): string[] => {
    if (count <= 1) return ['INTRO'];
    if (count === 2) return ['INTRO', 'FINAL'];
    if (count === 3) return ['INTRO', 'VERSO 1', 'FINAL'];
    if (count === 4) return ['INTRO', 'VERSO 1', 'CORO 1', 'FINAL'];
    if (count === 5) return ['INTRO', 'VERSO 1', 'CORO 1', 'PUENTE', 'FINAL'];
    if (count === 6) return ['INTRO', 'VERSO 1', 'PRE-CORO', 'CORO 1', 'PUENTE', 'FINAL'];
    if (count === 7) return ['INTRO', 'VERSO 1', 'PRE-CORO', 'CORO 1', 'VERSO 2', 'PUENTE', 'FINAL'];
    if (count === 8) return ['INTRO', 'VERSO 1', 'PRE-CORO', 'CORO 1', 'VERSO 2', 'CORO 2', 'PUENTE', 'FINAL'];
    const base = ['INTRO', 'VERSO 1', 'PRE-CORO', 'CORO 1', 'INTERLUDIO', 'VERSO 2', 'CORO 2', 'PUENTE', 'INSTRUMENTAL', 'SOLO'];
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      if (i === count - 1) out.push('FINAL');
      else if (i < base.length) out.push(base[i]);
      else out.push(i % 2 === 0 ? `CORO ${Math.floor(i / 2)}` : `PUENTE`);
    }
    return out;
  };

  const hasHints = Boolean(options.transcriptHints && options.transcriptHints.length > 0);
  const autoLabels = STANDARD_STRUCTURE_SEQUENCE(bursts.length);
  const voiceCues: DetectedVoiceCue[] = bursts.map((b, idx) => {
    const rawPhrase = hasHints
      ? options.transcriptHints![idx % options.transcriptHints!.length]
      : autoLabels[idx];
    const phrase = normalizeMultitrackSectionLabel(rawPhrase);
    const matched = matchSectionFromPhrase(phrase);
    const numSuffix = phrase.match(/\b(\d+)\s*$/)?.[1];
    const displayLabel =
      hasHints && matched.customDetail
        ? matched.customDetail
        : phrase;
    const shortLabel = numSuffix
      ? `${matched.entry.shortPrefix}${numSuffix}`
      : matched.entry.shortPrefix;
    const hasCount = hasCountInWords(rawPhrase) || (b.endSec - b.startSec) / (60 / detectedBpm) >= 1.6;
    const snappedBar = snapVoiceCueToBar(
      b.startSec,
      b.endSec,
      detectedBpm,
      beatsPerBar,
      hasCount,
      options.barOffset,
      totalBars
    );
    return {
      id: `${options.seedPrefix}-vc-${idx}`,
      rawText: rawPhrase,
      matchedType: matched.entry.type,
      displayLabel,
      shortLabel,
      color: resolveSectionColor(displayLabel, options.colorRules ?? DEFAULT_SECTION_COLOR_RULES, matched.entry.color),
      voiceStartSec: b.startSec,
      voiceEndSec: b.endSec,
      hasLongCount: hasCount,
      snappedBar,
    };
  });

  const sections = buildContinuousSections(
    voiceCues.map((vc) => {
      const m = matchSectionFromPhrase(vc.displayLabel);
      return {
        startBar: vc.snappedBar,
        entry: m.entry,
        customDetail: vc.displayLabel,
        rawCueText: vc.rawText,
      };
    }),
    totalBars,
    options.seedPrefix,
    detectedBpm,
    beatsPerBar,
    options.colorRules ?? DEFAULT_SECTION_COLOR_RULES
  );

  return {
    detectedBpm,
    detectedMeterNumerator: meterNum,
    detectedMeterDenominator: meterDen,
    meterLabel: `${meterNum}/${meterDen}`,
    totalBars,
    voiceCues,
    sections,
    tempoMap: [{ id: `${options.seedPrefix}-tm-1`, bar: 1, bpm: detectedBpm, label: 'Auto Guía' }],
    confidence: Math.max(0.45, bpmInfo.confidence),
    source: options.clickBuffer ? 'click-plus-guide' : 'guide-buffer',
  };
}

/**
 * Parses a pasted or live-dictated list of bilingual voice cues
 * (e.g. "Intro, 1, 2, Verso, Coro 2 3 4, Puente, Guitar Solo, Vamp, Final")
 * and generates continuous, bar-snapped, color-coded SongSections.
 */
export function parseGuideTranscriptToSections(
  rawTranscript: string,
  totalBars: number,
  barOffset: number,
  seedPrefix: string,
  colorRules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES
): { sections: SongSection[]; cues: DetectedVoiceCue[] } {
  const tokens = rawTranscript
    .split(/[\n,;•|/]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { sections: [], cues: [] };
  }

  const rawMarkers = tokens.map((tok, i) => {
    const matched = matchSectionFromPhrase(tok);
    const estBar = Math.max(
      1,
      Math.min(
        totalBars,
        Math.round(1 + (i / tokens.length) * (totalBars - 2)) + barOffset
      )
    );
    return {
      startBar: i === 0 && barOffset === 0 ? 1 : estBar,
      entry: matched.entry,
      customDetail: matched.customDetail,
      rawCueText: tok,
    };
  });

  const sections = buildContinuousSections(rawMarkers, totalBars, seedPrefix, 120, 4, colorRules);
  const cues: DetectedVoiceCue[] = sections.map((sec, idx) => ({
    id: `${seedPrefix}-tr-${idx}`,
    rawText: tokens[idx] ?? sec.label,
    matchedType: matchSectionFromPhrase(sec.label).entry.type,
    displayLabel: sec.label,
    shortLabel: sec.shortLabel,
    color: sec.color,
    voiceStartSec: 0,
    voiceEndSec: 0,
    hasLongCount: hasCountInWords(tokens[idx] ?? ''),
    snappedBar: sec.startBar,
  }));

  return { sections, cues };
}

/** Heuristic smart re-analysis when no physical WAV Guide file is loaded yet */
export function reanalyzeSongHeuristic(
  song: Song,
  sensitivity: number,
  barOffset: number,
  colorRules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES
): GuideAnalysisResult {
  const basePhrases =
    sensitivity > 0.72
      ? ['Intro', 'Verso', 'Pre-Coro', 'Coro', 'Turnaround', 'Verso', 'Pre-Coro', 'Coro', 'Puente', 'Build Up', 'Guitar Solo', 'Coro', 'Vamp', 'Ending']
      : sensitivity > 0.4
        ? ['Intro', 'Verso', 'Pre-Coro', 'Coro', 'Verso', 'Coro', 'Puente', 'Instrumental', 'Coro', 'Final']
        : ['Intro', 'Verso', 'Coro', 'Verso', 'Coro', 'Puente', 'Final'];

  const totalBars = song.totalBars;
  const rawMarkers = basePhrases.map((phrase, idx) => {
    const matched = matchSectionFromPhrase(phrase);
    const bar = Math.max(
      1,
      Math.min(
        totalBars,
        Math.round(1 + (idx / basePhrases.length) * totalBars) + (idx === 0 ? 0 : barOffset)
      )
    );
    return {
      startBar: bar,
      entry: matched.entry,
      customDetail: matched.customDetail,
      rawCueText: `${phrase} (${matched.entry.labelEs})`,
    };
  });

  const beatsPerBar =
    song.timeSignatureDenominator === 8 && song.timeSignatureNumerator === 6
      ? 2
      : song.timeSignatureNumerator || 4;
  const sections = buildContinuousSections(
    rawMarkers,
    totalBars,
    song.id,
    song.bpm,
    beatsPerBar,
    colorRules
  );
  return {
    detectedBpm: song.bpm,
    detectedMeterNumerator: song.timeSignatureNumerator,
    detectedMeterDenominator: song.timeSignatureDenominator,
    meterLabel: `${song.timeSignatureNumerator}/${song.timeSignatureDenominator}`,
    totalBars,
    // Strictly empty cues when no real spoken guide track is present
    voiceCues: [],
    sections,
    tempoMap: song.tempoMap,
    confidence: 0.78,
    source: 'heuristic',
  };
}
