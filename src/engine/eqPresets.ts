import { EqBandConfig, SixBandEqConfig } from '../types/audio';

export const DEFAULT_EQ_BANDS: EqBandConfig[] = [
  { id: 'hpf', label: 'HPF', type: 'highpass', freq: 65, gain: 0, q: 0.71, enabled: true, color: '#3B82F6' },
  { id: 'b1', label: '1', type: 'peaking', freq: 210, gain: 0, q: 1.0, enabled: true, color: '#22C55E' },
  { id: 'b2', label: '2', type: 'peaking', freq: 670, gain: 0, q: 1.1, enabled: true, color: '#EF4444' },
  { id: 'b3', label: '3', type: 'peaking', freq: 2400, gain: 0, q: 1.0, enabled: true, color: '#A855F7' },
  { id: 'b4', label: '4', type: 'peaking', freq: 7200, gain: 0, q: 1.2, enabled: true, color: '#EAB308' },
  { id: 'lpf', label: 'LPF', type: 'lowpass', freq: 18500, gain: 0, q: 0.71, enabled: true, color: '#F59E0B' },
];

export function createDefaultEq(): SixBandEqConfig {
  return {
    bands: DEFAULT_EQ_BANDS.map((b) => ({ ...b })),
    bypass: false,
    phaseInvert: false,
    deEsser: false,
    presetName: 'Init (Plano)',
  };
}

export interface EqPreset {
  name: string;
  bands: Partial<Record<EqBandConfig['id'], { freq: number; gain: number; q: number; enabled?: boolean }>>;
}

export const EQ_PRESETS: EqPreset[] = [
  {
    name: 'Init (Plano)',
    bands: {
      hpf: { freq: 24, gain: 0, q: 0.71, enabled: true },
      b1: { freq: 120, gain: 0, q: 1.0 },
      b2: { freq: 450, gain: 0, q: 1.0 },
      b3: { freq: 2400, gain: 0, q: 1.0 },
      b4: { freq: 8500, gain: 0, q: 0.9 },
      lpf: { freq: 20000, gain: 0, q: 0.71, enabled: true },
    },
  },
  {
    name: 'Voz Guía',
    bands: {
      hpf: { freq: 140, gain: 0, q: 0.75, enabled: true },
      b1: { freq: 240, gain: -3.0, q: 1.3 },
      b2: { freq: 620, gain: -2.0, q: 1.6 },
      b3: { freq: 3100, gain: 4.0, q: 1.2 },
      b4: { freq: 8500, gain: 2.5, q: 0.9 },
      lpf: { freq: 12500, gain: 0, q: 0.75, enabled: true },
    },
  },
  {
    name: 'Click Definido',
    bands: {
      hpf: { freq: 280, gain: 0, q: 0.75, enabled: true },
      b1: { freq: 420, gain: -4.0, q: 1.4 },
      b2: { freq: 1200, gain: 2.5, q: 1.5 },
      b3: { freq: 3200, gain: 4.5, q: 1.6 },
      b4: { freq: 6800, gain: 2.0, q: 1.2 },
      lpf: { freq: 11000, gain: 0, q: 0.8, enabled: true },
    },
  },
  {
    name: 'Bombo/Bajo',
    bands: {
      hpf: { freq: 34, gain: 0, q: 0.75, enabled: true },
      b1: { freq: 72, gain: 4.2, q: 1.1 },
      b2: { freq: 280, gain: -3.5, q: 1.6 },
      b3: { freq: 1100, gain: 2.2, q: 1.3 },
      b4: { freq: 3400, gain: -1.8, q: 1.0 },
      lpf: { freq: 7800, gain: 0, q: 0.75, enabled: true },
    },
  },
  {
    name: 'Acústica',
    bands: {
      hpf: { freq: 105, gain: 0, q: 0.71, enabled: true },
      b1: { freq: 210, gain: -2.4, q: 1.3 },
      b2: { freq: 720, gain: -1.6, q: 1.5 },
      b3: { freq: 3200, gain: 2.8, q: 1.1 },
      b4: { freq: 9800, gain: 3.6, q: 0.85 },
      lpf: { freq: 16500, gain: 0, q: 0.71, enabled: true },
    },
  },
  {
    name: 'Master Limpio',
    bands: {
      hpf: { freq: 30, gain: 0, q: 0.71, enabled: true },
      b1: { freq: 95, gain: 1.6, q: 0.85 },
      b2: { freq: 380, gain: -1.8, q: 1.4 },
      b3: { freq: 2800, gain: 1.5, q: 1.1 },
      b4: { freq: 10500, gain: 2.4, q: 0.8 },
      lpf: { freq: 19500, gain: 0, q: 0.71, enabled: true },
    },
  },
  {
    name: 'Pad Celestial',
    bands: {
      hpf: { freq: 135, gain: 0, q: 0.65, enabled: true },
      b1: { freq: 260, gain: 1.8, q: 0.9 },
      b2: { freq: 580, gain: -3.5, q: 1.5 },
      b3: { freq: 2200, gain: -1.2, q: 1.0 },
      b4: { freq: 8200, gain: 4.2, q: 0.85 },
      lpf: { freq: 15500, gain: 0, q: 0.71, enabled: true },
    },
  },
];

export function applyEqPreset(preset: EqPreset, current?: SixBandEqConfig): SixBandEqConfig {
  const base = current ? current.bands.map((b) => ({ ...b })) : DEFAULT_EQ_BANDS.map((b) => ({ ...b }));
  return {
    bands: base.map((b) => {
      const patch = preset.bands[b.id];
      return patch ? { ...b, ...patch, enabled: patch.enabled ?? true } : b;
    }),
    bypass: false,
    phaseInvert: current?.phaseInvert ?? false,
    deEsser: current?.deEsser ?? false,
    presetName: preset.name,
  };
}

/**
 * Exact Audio EQ Cookbook magnitude response in dB at frequency `f` (sampleRate 48kHz)
 * for drawing the crisp white combined EQ curve and per-band translucent curves.
 */
export function evaluateBandMagnitudeDb(
  band: EqBandConfig,
  freq: number,
  sampleRate = 48000
): number {
  if (!band.enabled) return 0;
  const f0 = Math.max(20, Math.min(sampleRate * 0.48, band.freq));
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const q = Math.max(0.3, Math.min(15, band.q));
  const alpha = sinw0 / (2 * q);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

  if (band.type === 'highpass') {
    b0 = (1 + cosw0) / 2;
    b1 = -(1 + cosw0);
    b2 = (1 + cosw0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosw0;
    a2 = 1 - alpha;
  } else if (band.type === 'lowpass') {
    b0 = (1 - cosw0) / 2;
    b1 = 1 - cosw0;
    b2 = (1 - cosw0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosw0;
    a2 = 1 - alpha;
  } else {
    if (Math.abs(band.gain) < 0.01) return 0;
    const A = Math.pow(10, band.gain / 40);
    b0 = 1 + alpha * A;
    b1 = -2 * cosw0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw0;
    a2 = 1 - alpha / A;
  }

  const w = (2 * Math.PI * Math.max(20, Math.min(sampleRate * 0.49, freq))) / sampleRate;
  const cw1 = Math.cos(-w);
  const sw1 = Math.sin(-w);
  const cw2 = Math.cos(-2 * w);
  const sw2 = Math.sin(-2 * w);

  const numRe = b0 + b1 * cw1 + b2 * cw2;
  const numIm = b1 * sw1 + b2 * sw2;
  const denRe = a0 + a1 * cw1 + a2 * cw2;
  const denIm = a1 * sw1 + a2 * sw2;

  const mag = Math.sqrt((numRe * numRe + numIm * numIm) / Math.max(1e-12, denRe * denRe + denIm * denIm));
  const db = 20 * Math.log10(Math.max(1e-5, mag));
  return Math.max(-24, Math.min(24, db));
}
