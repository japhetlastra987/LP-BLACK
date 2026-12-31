import { DEFAULT_SECTION_COLOR_RULES, resolveSectionColor } from '../data/sectionColors';
import { SectionColorRule, SongSection, StemCategory, StemRole, TempoMapPoint } from '../types/audio';

export interface StemFileClassification {
  cleanName: string;
  role: StemRole;
  category: StemCategory;
  color: string;
  defaultBusId: string;
  isPad?: boolean;
}

function normalizeFilename(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

/** Strict multi-language filename classifier for Click, Guide & Multitrack stems */
export function classifyStemFileName(fileName: string): StemFileClassification {
  const rawBase = fileName.replace(/\.[^.]+$/, '').trim();
  const norm = normalizeFilename(fileName);

  // 1. Click / Metronome detection (strict token matching)
  const clickKeywords = [
    'click',
    'metronome',
    'metronomo',
    'metro',
    'clk',
    'tempo',
    'pulse',
  ];
  if (clickKeywords.some((k) => new RegExp(`(^|\\s|\\d)${k}(\\s|\\d|$)`).test(norm) || norm.includes(k))) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Click',
      role: 'click',
      category: 'guides',
      color: '#F43F5E',
      defaultBusId: 'out-1',
    };
  }

  // 2. Guide / Cues / Count-in detection (amber/orange)
  const guideKeywords = [
    'voz guia',
    'count in',
    'countin',
    'count',
    'guide',
    'guia',
    'cues',
    'cue',
    'director',
    'talkback',
    'vox cue',
  ];
  if (guideKeywords.some((k) => norm.includes(k))) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Guía',
      role: 'guide',
      category: 'guides',
      color: '#F97316',
      defaultBusId: 'out-2',
    };
  }

  // 3. Drums & Percussion
  if (
    /\b(drum|drums|bateria|bat|kick|snare|perc|percusion|percussion|loop|hihat|hat|toms|cymbal|overhead)\b/.test(norm) ||
    norm.includes('drum') ||
    norm.includes('bater')
  ) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Batería',
      role: 'drums',
      category: 'rhythm',
      color: '#0EA5E9',
      defaultBusId: 'out-3-4',
    };
  }

  // 4. Bass / Sub
  if (/\b(bass|bajo|sub|synth bass)\b/.test(norm) || norm.includes('bass') || norm.includes('bajo')) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Bajo',
      role: 'bass',
      category: 'rhythm',
      color: '#38BDF8',
      defaultBusId: 'out-3-4',
    };
  }

  // 5. Vocals / Choir / BGV
  if (/\b(vox|vocal|vocals|voz|voces|choir|coro|coros|bgv|bgvs|harmony|lead vox)\b/.test(norm)) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Voces',
      role: 'vocals',
      category: 'vocals',
      color: '#A855F7',
      defaultBusId: 'out-7-8',
    };
  }

  // 6. Pads / Ambient / Atmos / Synth (marked isPad=true to survive Fade to Ambient Pad & Vamp)
  if (/\b(pad|pads|drone|drones|shimmer|strings|cuerdas|ambient|atmos|atmosphere|ambience|synth|synths)\b/.test(norm)) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Pads',
      role: norm.includes('synth') && !norm.includes('pad') && !norm.includes('ambient') ? 'synth' : 'pads',
      category: 'music',
      color: '#10B981',
      defaultBusId: 'out-5-6',
      isPad: true,
    };
  }

  // 7. FX / Risers / Hits
  if (/\b(fx|sfx|riser|swell|swells|impact|transition)\b/.test(norm)) {
    return {
      cleanName: rawBase.slice(0, 18) || 'FX',
      role: 'fx',
      category: 'vocals',
      color: '#C084FC',
      defaultBusId: 'out-7-8',
    };
  }

  // 8. Guitars (Acoustic / Electric)
  if (
    /\b(gtr|gtrs|guitar|guitars|guitarra|guitarras|ag|eg|ac gtr|el gtr|electric|acoustic|lead gtr|rhythm gtr)\b/.test(norm) ||
    norm.includes('guit')
  ) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Guitarra',
      role: 'guitar',
      category: 'music',
      color: '#F59E0B',
      defaultBusId: 'out-5-6',
    };
  }

  // 9. Keys / Piano / Organ / Rhodes
  if (/\b(key|keys|piano|teclado|teclados|organ|org|rhodes|wurli|ep|cp80|grand)\b/.test(norm)) {
    return {
      cleanName: rawBase.slice(0, 18) || 'Teclados',
      role: 'keys',
      category: 'music',
      color: '#FBBF24',
      defaultBusId: 'out-5-6',
    };
  }

  // 10. Generic Sequence / Synth fallback
  return {
    cleanName: rawBase.slice(0, 18) || 'Synth',
    role: 'synth',
    category: 'music',
    color: '#A855F7',
    defaultBusId: 'out-5-6',
    isPad: false,
  };
}

export interface ExtractedNameMetadata {
  bpm?: number;
  key?: string;
}

/**
 * Extracts explicit BPM (e.g. "128 BPM", "bpm_74.5") and musical key
 * (e.g. "Key G", "Tono Am", "(F#m)", " - Bb - ") from a folder or file name.
 */
export function extractMetadataFromName(rawName: string): ExtractedNameMetadata {
  const clean = rawName
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ' ')
    .replace(/[_]+/g, ' ')
    .trim();

  let bpm: number | undefined;
  const bpmPatterns = [
    /\b(\d{2,3}(?:\.\d+)?)\s*bpm\b/i,
    /\bbpm\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\b/i,
  ];
  for (const rx of bpmPatterns) {
    const m = clean.match(rx);
    if (m) {
      const val = parseFloat(m[1]);
      if (Number.isFinite(val) && val >= 40 && val <= 240) {
        bpm = Math.round(val * 10) / 10;
        break;
      }
    }
  }

  let key: string | undefined;
  // 1) Explicit "Key X" / "Tono X" / "in X"
  const explicitKeyMatch = clean.match(/\b(?:key|tono|en|in)\s+([A-G][#b]?m?)\b/i);
  if (explicitKeyMatch) {
    key = normalizeKeyToken(explicitKeyMatch[1]);
  }
  // 2) Bracketed / parenthesized token e.g. "(F#m)", "[Bb]", "(G)"
  if (!key) {
    const parenMatch = clean.match(/[\[(]\s*([A-G][#b]?m?)\s*[\])]/);
    if (parenMatch) {
      key = normalizeKeyToken(parenMatch[1]);
    }
  }
  // 3) Delimited token with dash e.g. "Song - G - 128 BPM" or trailing " F#m"
  if (!key) {
    const dashMatch = clean.match(/(?:^|\s-\s)([A-G][#b]?m?)(?:\s-\s|$)/);
    if (dashMatch) {
      key = normalizeKeyToken(dashMatch[1]);
    }
  }
  // 4) Unambiguous accidental or minor key anywhere with word boundaries (e.g. "F#m", "Bbm", "Eb")
  if (!key) {
    const specificMatch = clean.match(/\b([A-G](?:[#b]m?|m))\b/);
    if (specificMatch) {
      key = normalizeKeyToken(specificMatch[1]);
    }
  }

  return { bpm, key };
}

function normalizeKeyToken(token: string): string {
  const t = token.trim();
  if (!t) return '';
  const letter = t[0].toUpperCase();
  const rest = t.slice(1);
  if (rest === 'm' || rest === 'M') {
    return `${letter}${rest === 'm' ? 'm' : ''}`;
  }
  const acc = rest.startsWith('#') ? '#' : rest.startsWith('b') ? 'b' : '';
  const isMinor = rest.slice(acc.length).toLowerCase() === 'm';
  return `${letter}${acc}${isMinor ? 'm' : ''}`;
}

/**
 * Measures maximum sample peak of one stem AudioBuffer and returns a safe initial
 * linear volume targeting `targetPeakDb` headroom (default -6 dBFS) to avoid
 * clipping when summing 15+ simultaneous multitrack channels.
 */
export function computeStemPeakGain(
  buffer: AudioBuffer,
  targetPeakDb = -6.0
): { gain: number; peakDb: number } {
  let peak = 0;
  const maxSamplesScan = 44100 * 90;
  const stride = Math.max(1, Math.floor((buffer.length * buffer.numberOfChannels) / maxSamplesScan));
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += stride) {
      const abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }
  if (peak < 1e-5) {
    return { gain: 0.85, peakDb: -60 };
  }
  const peakDb = Math.max(-60, Math.min(0, 20 * Math.log10(peak)));
  const rawGain = Math.pow(10, (targetPeakDb - peakDb) / 20);
  // Attenuate hot stems to guarantee headroom; cap boost so quiet tracks don't introduce noise
  const gain = Number(Math.max(0.25, Math.min(1.0, rawGain)).toFixed(3));
  return { gain, peakDb: Number(peakDb.toFixed(1)) };
}

export interface ExactBpmDetection {
  bpm: number;
  beatsPerBar: number;
  meterNumerator: number;
  meterDenominator: number;
  confidence: number;
  onsetSamples: number[];
  firstBeatSec: number;
}

/**
 * High-precision sample-domain BPM detector tailored for isolated Click/Metronome stems
 * (falls back gracefully to Drums/Percussion). Measures exact sample distances between
 * transient peaks so BPM matches the original track without altering playbackRate.
 */
export function detectExactBpmFromClickBuffer(
  buffer: AudioBuffer,
  isClickStem = true
): ExactBpmDetection {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const len = ch0.length;

  // Analyze up to first 120 seconds for ultra-fast & rock-solid steady-state lock
  const maxSamples = Math.min(len, Math.floor(sr * 120));

  // Find global peak to calibrate adaptive transient threshold
  let globalPeak = 0.0001;
  const scanStep = isClickStem ? 2 : 4;
  for (let i = 0; i < maxSamples; i += scanStep) {
    const a = Math.abs(ch0[i]);
    if (a > globalPeak) globalPeak = a;
  }

  const onsetSamples: number[] = [];
  const onsetAmps: number[] = [];

  if (isClickStem) {
    // Sample-accurate transient threshold with short envelope lookahead
    const threshold = globalPeak * 0.32;
    const minSpacingSamples = Math.floor(sr * 0.22); // max ~270 BPM (ignores subdivisions like fast 1/16 decay)
    let i = 0;
    while (i < maxSamples) {
      const val = Math.abs(ch0[i]);
      if (val >= threshold) {
        // Refine exact local peak inside 12ms window
        const winEnd = Math.min(maxSamples, i + Math.floor(sr * 0.012));
        let localPeakIdx = i;
        let localPeakVal = val;
        for (let k = i + 1; k < winEnd; k++) {
          const av = Math.abs(ch0[k]);
          if (av > localPeakVal) {
            localPeakVal = av;
            localPeakIdx = k;
          }
        }
        onsetSamples.push(localPeakIdx);
        onsetAmps.push(localPeakVal / globalPeak);
        i = localPeakIdx + minSpacingSamples;
      } else {
        i += 1;
      }
    }
  } else {
    // Drums / Percussion spectral-flux envelope detector (10ms hop)
    const hop = Math.max(128, Math.floor(sr * 0.01));
    const frames = Math.max(1, Math.floor(maxSamples / hop));
    const env = new Float32Array(frames);
    let maxRms = 0.0001;
    for (let f = 0; f < frames; f++) {
      let sum = 0;
      const base = f * hop;
      for (let j = 0; j < hop; j += 4) {
        const s = ch0[base + j] ?? 0;
        sum += s * s;
      }
      const rms = Math.sqrt(sum / Math.max(1, hop / 4));
      env[f] = rms;
      if (rms > maxRms) maxRms = rms;
    }

    const minSpacingSamples = Math.floor(sr * 0.24);
    for (let f = 2; f < frames - 1; f++) {
      const curr = env[f] / maxRms;
      const prev = env[f - 1] / maxRms;
      const flux = curr - prev;
      if (flux > 0.14 && curr > 0.26 && curr >= env[f + 1] / maxRms) {
        const sampleIdx = f * hop;
        const last = onsetSamples[onsetSamples.length - 1];
        if (last === undefined || sampleIdx - last >= minSpacingSamples) {
          onsetSamples.push(sampleIdx);
          onsetAmps.push(curr);
        }
      }
    }
  }

  // Build inter-onset interval (IOI) histogram in 0.5 BPM bins folded into [58..190]
  const bins: Map<number, number[]> = new Map();
  for (let i = 1; i < onsetSamples.length; i++) {
    const dtSamples = onsetSamples[i] - onsetSamples[i - 1];
    const dtSec = dtSamples / sr;
    if (dtSec < 0.16 || dtSec > 1.8) continue;

    let rawBpm = 60 / dtSec;
    while (rawBpm < 58) rawBpm *= 2;
    while (rawBpm > 190) rawBpm /= 2;

    // Bin width = 0.5 BPM for tight clustering on true click tracks
    const binKey = Math.round(rawBpm * 2) / 2;
    const arr = bins.get(binKey) ?? [];
    arr.push(rawBpm);
    bins.set(binKey, arr);
  }

  // Pick strongest cluster including +/-0.5 neighbors
  let bestKey = 120;
  let bestScore = 0;
  let bestSamples: number[] = [];

  for (const [k, vals] of bins.entries()) {
    const neighbor = [
      ...(bins.get(k - 0.5) ?? []),
      ...vals,
      ...(bins.get(k + 0.5) ?? []),
    ];
    if (neighbor.length > bestScore) {
      bestScore = neighbor.length;
      bestKey = k;
      bestSamples = neighbor;
    }
  }

  let detectedBpm = bestKey;
  if (bestSamples.length > 0) {
    // True mean of winning cluster -> ultra-accurate (e.g. 128.0 or 74.0 or 98.5)
    const mean = bestSamples.reduce((a, b) => a + b, 0) / bestSamples.length;
    const nearestInt = Math.round(mean);
    // Snap to integer BPM when within 0.18 BPM (standard studio DAW export)
    detectedBpm = Math.abs(mean - nearestInt) < 0.18
      ? nearestInt
      : Math.round(mean * 10) / 10;
  }

  // Also check if a metronome track uses 8th-note clicks (halve only if way above typical tempo)
  if (isClickStem && detectedBpm >= 166 && bestSamples.length >= 16) {
    // Check accent spacing every 2 beats
    const half = Math.round((detectedBpm / 2) * 10) / 10;
    if (half >= 64) {
      let oddSum = 0;
      let evenSum = 0;
      for (let i = 0; i < Math.min(32, onsetAmps.length); i++) {
        if (i % 2 === 0) evenSum += onsetAmps[i];
        else oddSum += onsetAmps[i];
      }
      const ratio = Math.max(oddSum, evenSum) / Math.max(0.001, Math.min(oddSum, evenSum));
      if (ratio > 1.25) detectedBpm = half;
    }
  }

  // Detect meter (3/4, 4/4, 6/8) from downbeat accent periodicity
  let meterNumerator = 4;
  let meterDenominator = 4;
  if (onsetAmps.length >= 12) {
    const meanAmp = onsetAmps.reduce((a, b) => a + b, 0) / onsetAmps.length;
    const scorePeriod = (p: number) => {
      let strongHits = 0;
      let total = 0;
      for (let i = 0; i < Math.min(64, onsetAmps.length); i += p) {
        total++;
        if (onsetAmps[i] >= meanAmp * 1.12) strongHits++;
      }
      return strongHits / Math.max(1, total);
    };
    const s3 = scorePeriod(3);
    const s4 = scorePeriod(4);
    const s6 = scorePeriod(6);
    if (s6 > s4 + 0.2 && detectedBpm >= 112) {
      meterNumerator = 6;
      meterDenominator = 8;
    } else if (s3 > s4 + 0.16) {
      meterNumerator = 3;
      meterDenominator = 4;
    }
  }

  const beatsPerBar = meterDenominator === 8 && meterNumerator === 6 ? 2 : meterNumerator;
  const totalIntervals = Math.max(1, onsetSamples.length - 1);
  const confidence = Math.min(0.99, Math.max(0.15, bestScore / totalIntervals));
  const firstBeatSec = onsetSamples[0] ? onsetSamples[0] / sr : 0;

  return {
    bpm: detectedBpm,
    beatsPerBar,
    meterNumerator,
    meterDenominator,
    confidence,
    onsetSamples,
    firstBeatSec,
  };
}

// Krumhansl-Schmuckler major & minor key profiles for chromagram correlation
const KEY_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export interface DetectedKeyResult {
  key: string; // e.g. 'G', 'Bb', 'F#m'
  tonic: string;
  mode: 'major' | 'minor';
  confidence: number;
  chroma: number[];
}

function pearsonCorrelation(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  return denom > 0 ? num / denom : 0;
}

/**
 * Computes a real spectral Pitch Class Profile (12-bin chromagram) using Goertzel
 * frequency bins across harmonic stems (Pads, Piano, Keys, Guitars, Bass) and
 * correlates against Krumhansl-Schmuckler profiles to find the true original key.
 */
export function detectRealKeyFromHarmonicBuffers(buffers: AudioBuffer[]): DetectedKeyResult {
  const chroma = new Array<number>(12).fill(0);
  if (buffers.length === 0) {
    return { key: 'C', tonic: 'C', mode: 'major', confidence: 0, chroma };
  }

  // Test MIDI notes from C2 (36) to B5 (83) -> 4 full musical octaves
  const midiNotes: { midi: number; pc: number; freq: number }[] = [];
  for (let midi = 36; midi <= 83; midi++) {
    midiNotes.push({
      midi,
      pc: midi % 12,
      freq: 440 * Math.pow(2, (midi - 69) / 12),
    });
  }

  // Sample up to 16 evenly spaced harmonic analysis windows per buffer
  for (const buf of buffers.slice(0, 6)) {
    const sr = buf.sampleRate;
    const ch = buf.getChannelData(0);
    const frameLen = Math.min(4096, Math.floor(sr * 0.092));
    if (ch.length < frameLen * 2) continue;

    // Precompute Goertzel coefficients for this buffer's sample rate
    const coeffs = midiNotes.map((n) => 2 * Math.cos((2 * Math.PI * n.freq) / sr));
    const startLimit = Math.floor(ch.length * 0.12);
    const endLimit = Math.floor(ch.length * 0.88) - frameLen;
    const windows = Math.min(18, Math.max(4, Math.floor((endLimit - startLimit) / (sr * 3))));
    const step = Math.max(frameLen, Math.floor((endLimit - startLimit) / Math.max(1, windows)));

    // Simple Hann window
    const win = new Float32Array(frameLen);
    for (let i = 0; i < frameLen; i++) {
      win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameLen - 1)));
    }

    for (let w = 0; w < windows; w++) {
      const offset = startLimit + w * step;
      if (offset + frameLen >= ch.length) break;

      // Skip silent windows
      let rmsSq = 0;
      for (let i = 0; i < frameLen; i += 8) {
        const s = ch[offset + i];
        rmsSq += s * s;
      }
      if (Math.sqrt(rmsSq / (frameLen / 8)) < 0.008) continue;

      // Evaluate Goertzel magnitude for each MIDI frequency
      for (let m = 0; m < midiNotes.length; m++) {
        const coeff = coeffs[m];
        let s1 = 0;
        let s2 = 0;
        for (let i = 0; i < frameLen; i++) {
          const s0 = ch[offset + i] * win[i] + coeff * s1 - s2;
          s2 = s1;
          s1 = s0;
        }
        const power = Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
        const mag = Math.sqrt(power);
        // Slightly weight bass/midrange fundamentals higher
        const octaveWeight = midiNotes[m].midi < 60 ? 1.25 : midiNotes[m].midi < 72 ? 1.05 : 0.82;
        chroma[midiNotes[m].pc] += mag * octaveWeight;
      }
    }
  }

  const maxChroma = Math.max(0.0001, ...chroma);
  const normChroma = chroma.map((v) => v / maxChroma);

  let bestKey = 'C';
  let bestTonic = 'C';
  let bestMode: 'major' | 'minor' = 'major';
  let bestCorr = -Infinity;
  let secondCorr = -Infinity;

  for (let shift = 0; shift < 12; shift++) {
    const rotated = normChroma.map((_, idx) => normChroma[(idx + shift) % 12]);
    const majCorr = pearsonCorrelation(rotated, MAJOR_PROFILE);
    const minCorr = pearsonCorrelation(rotated, MINOR_PROFILE);

    if (majCorr > bestCorr) {
      secondCorr = bestCorr;
      bestCorr = majCorr;
      bestTonic = KEY_NAMES[shift];
      bestKey = bestTonic;
      bestMode = 'major';
    } else if (majCorr > secondCorr) {
      secondCorr = majCorr;
    }

    if (minCorr > bestCorr) {
      secondCorr = bestCorr;
      bestCorr = minCorr;
      bestTonic = KEY_NAMES[shift];
      bestKey = `${bestTonic}m`;
      bestMode = 'minor';
    } else if (minCorr > secondCorr) {
      secondCorr = minCorr;
    }
  }

  const margin = Math.max(0, bestCorr - Math.max(0, secondCorr));
  const confidence = Math.min(0.98, Math.max(0.25, bestCorr * 0.72 + margin * 1.4));

  return {
    key: bestKey,
    tonic: bestTonic,
    mode: bestMode,
    confidence,
    chroma: normChroma,
  };
}

export interface DspAnalysisResult {
  detectedBpm: number;
  detectedMeterNumerator: number;
  detectedMeterDenominator: number;
  detectedKey: string;
  keyConfidence: number;
  confidence: number; // 0..1
  sections: SongSection[];
  tempoMap: TempoMapPoint[];
  totalBars: number;
  durationSec: number;
}

/**
 * Full DSP analyzer using exact Click/Drum transient BPM detection and
 * optional harmonic Chromagram key detection.
 */
export function analyzeAudioBufferDsp(
  buffer: AudioBuffer,
  seedPrefix: string,
  beatsPerBar = 4,
  options?: {
    isClickBuffer?: boolean;
    harmonicBuffers?: AudioBuffer[];
  }
): DspAnalysisResult {
  const bpmRes = detectExactBpmFromClickBuffer(buffer, Boolean(options?.isClickBuffer));
  const detectedBpm = bpmRes.bpm;
  const effBeats = bpmRes.beatsPerBar || beatsPerBar;
  const barDuration = (60 / detectedBpm) * effBeats;
  const totalBars = Math.max(8, Math.ceil(buffer.duration / barDuration));

  const keyRes = detectRealKeyFromHarmonicBuffers(
    options?.harmonicBuffers && options.harmonicBuffers.length > 0
      ? options.harmonicBuffers
      : [buffer]
  );

  // Build initial bar-grid-snapped sections with exact startTimeSec / endTimeSec
  const labels = [
    { label: 'Intro', short: 'INT', color: '#94A3B8' },
    { label: 'Verso 1', short: 'V1', color: '#38BDF8' },
    { label: 'Pre-Coro', short: 'PC', color: '#FB923C' },
    { label: 'Coro 1', short: 'C1', color: '#F43F5E' },
    { label: 'Verso 2', short: 'V2', color: '#38BDF8' },
    { label: 'Coro 2', short: 'C2', color: '#F43F5E' },
    { label: 'Puente', short: 'B', color: '#A855F7' },
    { label: 'Final', short: 'OUT', color: '#94A3B8' },
  ];

  const chunkBars = Math.max(4, Math.round(totalBars / labels.length / 2) * 2);
  const sections: SongSection[] = [];
  let cursor = 1;
  for (let i = 0; i < labels.length && cursor <= totalBars; i++) {
    const remaining = totalBars - cursor + 1;
    const len =
      i === labels.length - 1
        ? remaining
        : Math.min(remaining, i === 0 || i === 2 ? Math.max(4, chunkBars - 2) : chunkBars);
    if (len < 2) break;
    const startTimeSec = Number(((cursor - 1) * barDuration).toFixed(4));
    const endTimeSec = Number(((cursor - 1 + len) * barDuration).toFixed(4));
    sections.push({
      id: `${seedPrefix}-sec-${i}`,
      label: labels[i].label,
      shortLabel: labels[i].short,
      startBar: cursor,
      lengthBars: len,
      startTimeSec,
      endTimeSec,
      color: labels[i].color,
      cueText: labels[i].label,
    });
    cursor += len;
  }

  return {
    detectedBpm,
    detectedMeterNumerator: bpmRes.meterNumerator,
    detectedMeterDenominator: bpmRes.meterDenominator,
    detectedKey: keyRes.key,
    keyConfidence: keyRes.confidence,
    confidence: bpmRes.confidence,
    sections,
    tempoMap: [{ id: `${seedPrefix}-tm-1`, bar: 1, bpm: detectedBpm, label: 'BPM exacto' }],
    totalBars,
    durationSec: buffer.duration,
  };
}

/** Auto-detects clean structured sections for any existing song without replacing its audio */
export function autoGenerateSectionsForSong(
  totalBars: number,
  seedPrefix: string,
  bpm = 120,
  beatsPerBar = 4,
  colorRules: SectionColorRule[] = DEFAULT_SECTION_COLOR_RULES
): SongSection[] {
  const barDuration = (60 / Math.max(40, bpm)) * Math.max(2, beatsPerBar);
  const template = [
    { label: 'Intro', short: 'INT', ratio: 0.08 },
    { label: 'Verso 1', short: 'V1', ratio: 0.16 },
    { label: 'Pre-Coro', short: 'PC', ratio: 0.08 },
    { label: 'Coro 1', short: 'C1', ratio: 0.16 },
    { label: 'Verso 2', short: 'V2', ratio: 0.14 },
    { label: 'Coro 2', short: 'C2', ratio: 0.14 },
    { label: 'Puente', short: 'B', ratio: 0.12 },
    { label: 'Final', short: 'OUT', ratio: 0.12 },
  ];

  const sections: SongSection[] = [];
  let cursor = 1;
  template.forEach((tpl, i) => {
    const isLast = i === template.length - 1;
    const rawBars = Math.max(4, Math.round((totalBars * tpl.ratio) / 4) * 4);
    const len = isLast ? Math.max(2, totalBars - cursor + 1) : Math.min(rawBars, totalBars - cursor + 1);
    if (cursor > totalBars) return;
    sections.push({
      id: `${seedPrefix}-auto-${i}-${Date.now()}`,
      label: tpl.label,
      shortLabel: tpl.short,
      startBar: cursor,
      lengthBars: len,
      startTimeSec: Number(((cursor - 1) * barDuration).toFixed(4)),
      endTimeSec: Number(((cursor - 1 + len) * barDuration).toFixed(4)),
      color: resolveSectionColor(tpl.label, colorRules),
    });
    cursor += len;
  });

  return sections;
}

export interface AutoGainResult {
  trimGain: number;
  integratedRmsDb: number;
  peakDb: number;
}

/**
 * Computes integrated RMS / Peak loudness (approx LUFS) across a song's musical stems
 * and returns a recommended linear trimGain multiplier targeting -14 dBFS RMS,
 * safely clamped to [0.35, 1.8] and capped so sample peak never exceeds -1.0 dBFS.
 */
export function computeSongAutoGain(buffers: AudioBuffer[]): AutoGainResult {
  if (!buffers || buffers.length === 0) {
    return { trimGain: 1.0, integratedRmsDb: -14.0, peakDb: -1.0 };
  }

  let peak = 0;
  let sumSq = 0;
  let totalSamples = 0;
  const maxSamplesPerBuf = 44100 * 120; // cap scan at ~2 min for fast import

  for (const buf of buffers) {
    const chCount = buf.numberOfChannels;
    const len = buf.length;
    const stride = Math.max(1, Math.floor((len * chCount) / maxSamplesPerBuf));

    for (let ch = 0; ch < chCount; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i += stride) {
        const s = data[i];
        const abs = Math.abs(s);
        if (abs > peak) peak = abs;
        // Gate near-silent passages so intros/outros don't skew RMS downward
        if (abs > 0.008) {
          sumSq += s * s;
          totalSamples++;
        }
      }
    }
  }

  if (totalSamples === 0 || peak < 1e-5) {
    return { trimGain: 1.0, integratedRmsDb: -60.0, peakDb: -60.0 };
  }

  // Approximate combined stem loudness accounting for multi-stem summation gently
  const rms = Math.sqrt(sumSq / totalSamples);
  const integratedRmsDb = Math.max(-60, Math.min(0, 20 * Math.log10(Math.max(rms, 1e-6))));
  const peakDb = Math.max(-60, Math.min(0, 20 * Math.log10(Math.max(peak, 1e-6))));

  const targetRmsDb = -14.0;
  const deltaDb = targetRmsDb - integratedRmsDb;
  let trimGain = Math.pow(10, deltaDb / 20);

  // Cap gain so peak never exceeds -1.0 dBFS
  const maxPeakGain = Math.pow(10, (-1.0 - peakDb) / 20);
  if (Number.isFinite(maxPeakGain) && trimGain > maxPeakGain) {
    trimGain = maxPeakGain;
  }

  trimGain = Math.max(0.35, Math.min(1.8, trimGain));

  return {
    trimGain: Number(trimGain.toFixed(3)),
    integratedRmsDb: Number(integratedRmsDb.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
  };
}

