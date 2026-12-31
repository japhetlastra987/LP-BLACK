import {
  AmbientPadState,
  AudioEngineConfig,
  AudioInterfaceProfile,
  BusGroupId,
  MidiMapping,
  MixerBusState,
  OutputBus,
  OutputBusId,
  OutputChannelCount,
  Song,
  StemCategory,
  StemRole,
  StemTrack,
} from '../types/audio';

export const BUS_GROUP_META: Record<
  BusGroupId,
  { label: string; shortLabel: string; color: string; bgClass: string; textClass: string; borderClass: string }
> = {
  guides: {
    label: 'Clic / Guías',
    shortLabel: 'Guías',
    color: '#F43F5E',
    bgClass: 'bg-rose-500/15',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/30',
  },
  drums: {
    label: 'Batería / Percusión',
    shortLabel: 'Batería',
    color: '#38BDF8',
    bgClass: 'bg-sky-500/15',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/30',
  },
  bass: {
    label: 'Bajos',
    shortLabel: 'Bajos',
    color: '#6366F1',
    bgClass: 'bg-indigo-500/15',
    textClass: 'text-indigo-300',
    borderClass: 'border-indigo-500/30',
  },
  guitars: {
    label: 'Guitarras',
    shortLabel: 'Guitarras',
    color: '#F59E0B',
    bgClass: 'bg-amber-500/15',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-500/30',
  },
  keys: {
    label: 'Teclados / Synths',
    shortLabel: 'Teclados',
    color: '#10B981',
    bgClass: 'bg-emerald-500/15',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/30',
  },
  vocals: {
    label: 'Voces / FX',
    shortLabel: 'Voces',
    color: '#A855F7',
    bgClass: 'bg-purple-500/15',
    textClass: 'text-purple-300',
    borderClass: 'border-purple-500/30',
  },
};

export const DEFAULT_MIXER_BUSES: MixerBusState[] = [
  { id: 'guides', label: 'Clic / Guías', color: '#F43F5E', volume: 1, muted: false, solo: false, expanded: false },
  { id: 'drums', label: 'Batería / Percusión', color: '#38BDF8', volume: 1, muted: false, solo: false, expanded: false },
  { id: 'bass', label: 'Bajos', color: '#6366F1', volume: 1, muted: false, solo: false, expanded: false },
  { id: 'guitars', label: 'Guitarras', color: '#F59E0B', volume: 1, muted: false, solo: false, expanded: false },
  { id: 'keys', label: 'Teclados / Synths', color: '#10B981', volume: 1, muted: false, solo: false, expanded: true },
  { id: 'vocals', label: 'Voces / FX', color: '#A855F7', volume: 1, muted: false, solo: false, expanded: false },
];

export const STEM_CATEGORY_META: Record<
  StemCategory,
  { label: string; color: string; bgClass: string; textClass: string; borderClass: string }
> = {
  guides: { label: 'Guías', color: '#F43F5E', bgClass: 'bg-rose-500/15', textClass: 'text-rose-300', borderClass: 'border-rose-500/30' },
  rhythm: { label: 'Ritmo', color: '#38BDF8', bgClass: 'bg-sky-500/15', textClass: 'text-sky-300', borderClass: 'border-sky-500/30' },
  music: { label: 'Música', color: '#10B981', bgClass: 'bg-emerald-500/15', textClass: 'text-emerald-300', borderClass: 'border-emerald-500/30' },
  vocals: { label: 'Voces/FX', color: '#A855F7', bgClass: 'bg-purple-500/15', textClass: 'text-purple-300', borderClass: 'border-purple-500/30' },
};

export const AUDIO_INTERFACES: AudioInterfaceProfile[] = [
  // 2 Outputs
  { id: 'iface-2ch', name: 'Salida Estéreo Integrada (2 ch)', brand: 'Sistema', driver: 'CoreAudio', channelCount: 2, sampleRates: [44100, 48000], connection: 'Audífonos / Estéreo (L Cue · R Música)' },
  { id: 'behringer-umc202hd', name: 'Behringer UMC202HD (2 ch)', brand: 'Behringer', driver: 'ASIO', channelCount: 2, sampleRates: [44100, 48000], connection: 'USB · 24-bit/192kHz MIDAS' },
  { id: 'focusrite-2i2', name: 'Focusrite Scarlett 2i2 (2 ch)', brand: 'Focusrite', driver: 'ASIO', channelCount: 2, sampleRates: [44100, 48000], connection: 'USB-C · ASIO / CoreAudio' },
  { id: 'maudio-mtrack-duo', name: 'M-Audio M-Track Duo / Air 192|4 (2 ch)', brand: 'M-Audio', driver: 'ASIO', channelCount: 2, sampleRates: [44100, 48000], connection: 'USB · Baja Latencia' },
  // 4 Outputs
  { id: 'behringer-umc404hd', name: 'Behringer UMC404HD (4 ch)', brand: 'Behringer', driver: 'ASIO', channelCount: 4, sampleRates: [44100, 48000], connection: 'USB · 4 Salidas Balanceadas TRS/XLR' },
  { id: 'iface-4ch', name: 'Focusrite Scarlett 4i4 (4 ch)', brand: 'Focusrite', driver: 'ASIO', channelCount: 4, sampleRates: [44100, 48000], connection: 'USB-C · 4 Salidas Línea' },
  { id: 'maudio-air-192-14', name: 'M-Audio Air 192|14 (4 ch Out)', brand: 'M-Audio', driver: 'ASIO', channelCount: 4, sampleRates: [44100, 48000], connection: 'USB-C · 4 Salidas TRS' },
  { id: 'presonus-audiobox-44', name: 'PreSonus AudioBox 44VSL / Studio 68c (4 ch)', brand: 'PreSonus', driver: 'ASIO', channelCount: 4, sampleRates: [44100, 48000], connection: 'USB · 4 Salidas Balanceadas' },
  // 6 Outputs
  { id: 'focusrite-18i8', name: 'Focusrite Scarlett 18i8 (6 ch Out)', brand: 'Focusrite', driver: 'ASIO', channelCount: 6, sampleRates: [44100, 48000], connection: 'USB-C · Monitores + 4 Aux' },
  // 8 Outputs
  { id: 'iface-8ch', name: 'MOTU UltraLite mk5 (8 ch)', brand: 'MOTU', driver: 'ASIO', channelCount: 8, sampleRates: [44100, 48000], connection: 'USB-C · 8 Salidas Balanceadas TRS' },
  { id: 'behringer-umc1820', name: 'Behringer UMC1820 (8 ch Out)', brand: 'Behringer', driver: 'ASIO', channelCount: 8, sampleRates: [44100, 48000], connection: 'USB · Rack 19" 8 Salidas Línea' },
  { id: 'presonus-1824c', name: 'PreSonus Studio 1824c (8 ch Out)', brand: 'PreSonus', driver: 'ASIO', channelCount: 8, sampleRates: [44100, 48000], connection: 'USB-C · 8 Salidas TRS' },
  { id: 'focusrite-18i20', name: 'Focusrite Scarlett 18i20 (10/12 ch)', brand: 'Focusrite', driver: 'ASIO', channelCount: 12, sampleRates: [44100, 48000], connection: 'USB-C · Rack 1U Pro' },
  // 12–18–32 Outputs (Digital Mixers & Redundant)
  { id: 'iface-12ch', name: 'iConnectivity PlayAUDIO12 (12 ch)', brand: 'iConnectivity', driver: 'CoreAudio', channelCount: 12, sampleRates: [44100, 48000], connection: 'USB Redundante A/B · 12 TRS' },
  { id: 'behringer-xr18', name: 'Behringer X Air XR18 (18 ch USB)', brand: 'Behringer', driver: 'ASIO', channelCount: 18, sampleRates: [44100, 48000], connection: 'USB · Consola Digital 18×18' },
  { id: 'behringer-x32', name: 'Behringer X32 / Midas M32 (32 ch)', brand: 'Behringer/Midas', driver: 'ASIO', channelCount: 32, sampleRates: [44100, 48000], connection: 'USB X-Live / Dante 32×32' },
  { id: 'dante-16ch', name: 'Dante Virtual Soundcard (16 ch)', brand: 'Audinate Dante', driver: 'CoreAudio', channelCount: 16, sampleRates: [44100, 48000], connection: 'Ethernet Gigabit · Red Audio' },
];

export function buildOutputBuses(
  channelCount: OutputChannelCount,
  customLabels?: Record<string, string>
): OutputBus[] {
  const buses: OutputBus[] = [];
  const defaultDestinations = [
    'Monitoreo In-Ear (Clic)',
    'Monitoreo In-Ear (Guía)',
    'Batería / Subgrupo L',
    'Batería / Subgrupo R',
    'Bajo DI / FOH',
    'Guitarra Eléctrica',
    'Teclados / Keys L',
    'Teclados / Keys R',
    'Pads Ambientales L',
    'Pads Ambientales R',
    'Synths / Secuencias L',
    'Synths / Secuencias R',
    'Voces / Coros L',
    'Voces / Coros R',
    'FX / Risers',
    'SMPTE LTC Timecode',
  ];

  for (let i = 1; i <= channelCount; i += 2) {
    if (i + 1 <= channelCount) {
      const id = `out-${i}-${i + 1}`;
      const pairLabel = `Out ${i}/${i + 1}`;
      const defaultDest =
        i === 1
          ? 'PA Estéreo Principal'
          : i === 3
            ? 'Batería / Ritmo'
            : i === 5
              ? 'Secuencias / Música'
              : i === 7
                ? 'Teclados / Pads'
                : i === 9
                  ? 'Voces / FX'
                  : `Aux Estéreo ${Math.ceil(i / 2)}`;
      const custom = customLabels?.[id]?.trim();
      buses.push({
        id,
        label: custom ? `${pairLabel} · ${custom}` : `${pairLabel} · Estéreo`,
        shortLabel: custom ? `${pairLabel} (${custom})` : pairLabel,
        channels: `${i}–${i + 1} (Estéreo)`,
        destination: custom || defaultDest,
        isStereo: true,
        channelIndices: [i - 1, i],
      });
    }
  }

  for (let i = 1; i <= channelCount; i++) {
    const id = `out-${i}`;
    const custom = customLabels?.[id]?.trim();
    buses.push({
      id,
      label: custom ? `Out ${i} · ${custom}` : `Out ${i} · Mono`,
      shortLabel: custom ? `Out ${i} (${custom})` : `Out ${i}`,
      channels: `${i} (Mono)`,
      destination: custom || defaultDestinations[i - 1] || `Salida Física / AUX ${i}`,
      isStereo: false,
      channelIndices: [i - 1],
    });
  }

  return buses;
}

export function resolveOutputBus(
  busId: string,
  channelCount: OutputChannelCount,
  customLabels?: Record<string, string>
): OutputBus {
  const buses = buildOutputBuses(channelCount, customLabels);
  const direct = buses.find((b) => b.id === busId);
  if (direct) return direct;
  if (channelCount === 2) {
    if (busId === 'out-1' || busId === 'out-2') {
      return buses.find((b) => b.id === 'out-1') ?? buses[0];
    }
    return buses.find((b) => b.id === 'out-2') ?? buses[0];
  }
  return buses[0];
}

/** SmartRouting™ auto-assignment map by stem role & hardware channel count */
export function computeSmartRoutingMap(channelCount: OutputChannelCount): Record<StemRole, OutputBusId> {
  if (channelCount === 2) {
    return {
      click: 'out-1',
      guide: 'out-1',
      drums: 'out-2',
      bass: 'out-2',
      guitar: 'out-2',
      keys: 'out-2',
      pads: 'out-2',
      synth: 'out-2',
      vocals: 'out-2',
      fx: 'out-2',
    };
  }
  if (channelCount === 4) {
    return {
      click: 'out-1',
      guide: 'out-2',
      drums: 'out-3-4',
      bass: 'out-3-4',
      guitar: 'out-3-4',
      keys: 'out-3-4',
      pads: 'out-3-4',
      synth: 'out-3-4',
      vocals: 'out-3-4',
      fx: 'out-3-4',
    };
  }
  if (channelCount === 6) {
    return {
      click: 'out-1',
      guide: 'out-2',
      drums: 'out-3-4',
      bass: 'out-3-4',
      guitar: 'out-5-6',
      keys: 'out-5-6',
      pads: 'out-5-6',
      synth: 'out-5-6',
      vocals: 'out-5-6',
      fx: 'out-5-6',
    };
  }
  if (channelCount === 8) {
    return {
      click: 'out-1',
      guide: 'out-2',
      drums: 'out-3-4',
      bass: 'out-3-4',
      guitar: 'out-5-6',
      keys: 'out-5-6',
      pads: 'out-5-6',
      synth: 'out-5-6',
      vocals: 'out-7-8',
      fx: 'out-7-8',
    };
  }
  if (channelCount === 12) {
    return {
      click: 'out-1',
      guide: 'out-2',
      drums: 'out-3-4',
      bass: 'out-5',
      guitar: 'out-6',
      keys: 'out-7-8',
      pads: 'out-7-8',
      synth: 'out-9-10',
      vocals: 'out-9-10',
      fx: 'out-11',
    };
  }
  // 16 / 18 / 32 discrete multi-bus
  return {
    click: 'out-1',
    guide: 'out-2',
    drums: 'out-3-4',
    bass: 'out-5',
    guitar: 'out-6',
    keys: 'out-7-8',
    pads: 'out-9-10',
    synth: 'out-11-12',
    vocals: 'out-13-14',
    fx: 'out-15-16',
  };
}

export const KEY_NOTES = [
  'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
] as const;

export function transposeKeyLabel(originalKey: string, semitones: number): string {
  const isMinor = originalKey.endsWith('m');
  const root = isMinor ? originalKey.slice(0, -1) : originalKey;
  const normalizedRoot =
    root === 'Db' ? 'C#' : root === 'Gb' ? 'F#' : root === 'D#' ? 'Eb' : root === 'G#' ? 'Ab' : root === 'A#' ? 'Bb' : root;
  const idx = KEY_NOTES.indexOf(normalizedRoot as (typeof KEY_NOTES)[number]);
  if (idx === -1) return originalKey;
  const nextIdx = (idx + semitones + 120) % 12;
  return `${KEY_NOTES[nextIdx]}${isMinor ? 'm' : ''}`;
}

export function createBaseStems(seed: string, sizeMultiplier = 1): StemTrack[] {
  return [
    {
      id: `${seed}-click`,
      name: 'Click',
      role: 'click',
      busGroupId: 'guides',
      category: 'guides',
      color: '#F43F5E',
      volume: 0.78,
      pan: -0.9,
      muted: false,
      solo: false,
      outputBusId: 'out-1',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((18.4 * sizeMultiplier).toFixed(1)),
      language: 'all',
    },
    {
      id: `${seed}-guide-es`,
      name: 'Guía (ES)',
      role: 'guide',
      busGroupId: 'guides',
      category: 'guides',
      color: '#FB7185',
      volume: 0.85,
      pan: -0.9,
      muted: false,
      solo: false,
      outputBusId: 'out-2',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · ES',
      fileSizeMb: Number((16.2 * sizeMultiplier).toFixed(1)),
      language: 'es',
    },
    {
      id: `${seed}-guide-en`,
      name: 'Guide (EN)',
      role: 'guide',
      busGroupId: 'guides',
      category: 'guides',
      color: '#FDA4AF',
      volume: 0.85,
      pan: -0.9,
      muted: false,
      solo: false,
      outputBusId: 'out-2',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · EN',
      fileSizeMb: Number((15.8 * sizeMultiplier).toFixed(1)),
      language: 'en',
    },
    {
      id: `${seed}-drums`,
      name: 'Batería',
      role: 'drums',
      busGroupId: 'drums',
      category: 'rhythm',
      color: '#38BDF8',
      volume: 0.82,
      pan: 0,
      muted: false,
      solo: false,
      outputBusId: 'out-3-4',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((42.6 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-bass`,
      name: 'Bajo',
      role: 'bass',
      busGroupId: 'bass',
      category: 'rhythm',
      color: '#6366F1',
      volume: 0.86,
      pan: 0,
      muted: false,
      solo: false,
      outputBusId: 'out-3-4',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((28.1 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-guitar`,
      name: 'Guitarras',
      role: 'guitar',
      busGroupId: 'guitars',
      category: 'music',
      color: '#F59E0B',
      volume: 0.72,
      pan: -0.25,
      muted: false,
      solo: false,
      outputBusId: 'out-5-6',
      memoryMode: 'streaming',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((47.2 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-keys`,
      name: 'Teclados',
      role: 'keys',
      busGroupId: 'keys',
      category: 'music',
      color: '#10B981',
      volume: 0.78,
      pan: 0.15,
      muted: false,
      solo: false,
      outputBusId: 'out-5-6',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((39.5 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-pads`,
      name: 'Pads',
      role: 'pads',
      busGroupId: 'keys',
      category: 'music',
      color: '#34D399',
      volume: 0.74,
      pan: 0,
      muted: false,
      solo: false,
      outputBusId: 'out-5-6',
      memoryMode: 'streaming',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((54.8 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-synth`,
      name: 'Synths / Arp',
      role: 'synth',
      busGroupId: 'keys',
      category: 'music',
      color: '#2DD4BF',
      volume: 0.7,
      pan: 0.25,
      muted: false,
      solo: false,
      outputBusId: 'out-5-6',
      memoryMode: 'streaming',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((44.0 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-vocals`,
      name: 'Coros / BGV',
      role: 'vocals',
      busGroupId: 'vocals',
      category: 'vocals',
      color: '#A855F7',
      volume: 0.75,
      pan: 0.08,
      muted: false,
      solo: false,
      outputBusId: 'out-7-8',
      memoryMode: 'ram',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((34.2 * sizeMultiplier).toFixed(1)),
    },
    {
      id: `${seed}-fx`,
      name: 'FX / Risers',
      role: 'fx',
      busGroupId: 'vocals',
      category: 'vocals',
      color: '#C084FC',
      volume: 0.68,
      pan: 0.2,
      muted: false,
      solo: false,
      outputBusId: 'out-7-8',
      memoryMode: 'streaming',
      formatLabel: 'WAV 24-bit · 48 kHz',
      fileSizeMb: Number((26.9 * sizeMultiplier).toFixed(1)),
    },
  ];
}

export const DEFAULT_SONGS: Song[] = [
  {
    id: 'song-horizonte',
    title: 'Horizonte Abierto',
    artist: 'Estudio Central',
    originalBpm: 122,
    bpm: 122,
    timeSignatureNumerator: 4,
    timeSignatureDenominator: 4,
    originalKey: 'C',
    transposeSemitones: 0,
    transitionMode: 'crossfade',
    autoNextDelayBars: 1,
    fadeInSeconds: 0,
    fadeOutSeconds: 3,
    trimStartBar: 1,
    trimEndBar: 56,
    totalBars: 56,
    notes: 'Entrada con pad en C y click directo. Doblar último coro si la sala responde.',
    tempoMap: [
      { id: 'tm-h-1', bar: 1, bpm: 122, label: 'Base' },
      { id: 'tm-h-2', bar: 41, bpm: 124, label: 'Subida Puente' },
    ],
    automations: [
      { id: 'aut-h-1', bar: 1, durationBars: 0, targetType: 'pad_enabled', valueBoolean: true, label: 'Encender Pad C' },
      { id: 'aut-h-2', bar: 17, durationBars: 2, targetType: 'stem_volume', stemId: 'horizonte-pads', valueNumber: 0.92, label: 'Subir Pads en Coro' },
      { id: 'aut-h-3', bar: 49, durationBars: 4, targetType: 'stem_volume', stemId: 'horizonte-drums', valueNumber: 0.15, label: 'Bajar Batería Final' },
    ],
    stems: createBaseStems('horizonte', 1.0),
    sections: [
      { id: 'h-intro', label: 'Intro', shortLabel: 'INT', startBar: 1, lengthBars: 4, color: '#64748B', cueText: 'Intro, cuatro compases', cueTextEn: 'Intro, four bars' },
      { id: 'h-v1', label: 'Verso 1', shortLabel: 'V1', startBar: 5, lengthBars: 8, color: '#38BDF8', cueText: 'Verso uno', cueTextEn: 'Verse one' },
      { id: 'h-pc1', label: 'Pre-Coro', shortLabel: 'PC', startBar: 13, lengthBars: 4, color: '#2DD4BF', cueText: 'Pre-coro', cueTextEn: 'Pre-chorus' },
      { id: 'h-c1', label: 'Coro 1', shortLabel: 'C1', startBar: 17, lengthBars: 8, color: '#F43F5E', cueText: 'Coro, banda completa', cueTextEn: 'Chorus, full band' },
      { id: 'h-v2', label: 'Verso 2', shortLabel: 'V2', startBar: 25, lengthBars: 8, color: '#38BDF8', cueText: 'Verso dos', cueTextEn: 'Verse two' },
      { id: 'h-c2', label: 'Coro 2', shortLabel: 'C2', startBar: 33, lengthBars: 8, color: '#F43F5E', cueText: 'Coro fuerte', cueTextEn: 'Big chorus' },
      { id: 'h-br', label: 'Puente', shortLabel: 'PTE', startBar: 41, lengthBars: 8, color: '#A855F7', cueText: 'Puente', cueTextEn: 'Bridge' },
      { id: 'h-out', label: 'Final', shortLabel: 'FIN', startBar: 49, lengthBars: 8, color: '#10B981', cueText: 'Final', cueTextEn: 'Outro' },
    ],
    chordProgression: [
      { rootMidi: 48, intervals: [0, 4, 7, 11], symbol: 'Cmaj7' },
      { rootMidi: 43, intervals: [0, 4, 7], symbol: 'G' },
      { rootMidi: 45, intervals: [0, 3, 7, 10], symbol: 'Am7' },
      { rootMidi: 41, intervals: [0, 4, 7, 11], symbol: 'Fmaj7' },
    ],
    cues: [
      { id: 'hc-1', bar: 1, beat: 1, type: 'DMX', channel: 1, param1: 1, param2: 127, label: 'Escena Azul Frío', target: 'Consola DMX Sala' },
      { id: 'hc-2', bar: 5, beat: 1, type: 'MIDI PC', channel: 1, param1: 12, param2: 0, label: 'Preset Clean Ambience', target: 'Pedalera Guitarra' },
      { id: 'hc-3', bar: 17, beat: 1, type: 'DMX', channel: 1, param1: 4, param2: 127, label: 'Escena Ámbar Full', target: 'Consola DMX Sala' },
      { id: 'hc-4', bar: 17, beat: 1, type: 'MIDI PC', channel: 1, param1: 14, param2: 0, label: 'Preset Overdrive Lead', target: 'Pedalera Guitarra' },
      { id: 'hc-5', bar: 41, beat: 1, type: 'MIDI CC', channel: 2, param1: 64, param2: 127, label: 'Abrir Filtro Pad', target: 'Sintetizador Principal' },
      { id: 'hc-6', bar: 49, beat: 1, type: 'DMX', channel: 1, param1: 8, param2: 90, label: 'Fade Out Cálido', target: 'Consola DMX Sala' },
    ],
  },
  {
    id: 'song-frecuencia',
    title: 'Frecuencia Nocturna',
    artist: 'Colectivo Norte',
    originalBpm: 98,
    bpm: 98,
    timeSignatureNumerator: 4,
    timeSignatureDenominator: 4,
    originalKey: 'Am',
    transposeSemitones: 0,
    transitionMode: 'auto',
    autoNextDelayBars: 1,
    fadeInSeconds: 1.5,
    fadeOutSeconds: 3,
    trimStartBar: 1,
    trimEndBar: 48,
    totalBars: 48,
    notes: 'Transición encadenada con crossfade desde Horizonte Abierto.',
    tempoMap: [{ id: 'tm-f-1', bar: 1, bpm: 98, label: 'Tempo constante' }],
    automations: [
      { id: 'aut-f-1', bar: 1, durationBars: 0, targetType: 'pad_key', valueKey: 'A', label: 'Cambiar Pad a A' },
    ],
    stems: createBaseStems('frecuencia', 1.15),
    sections: [
      { id: 'f-intro', label: 'Intro', shortLabel: 'INT', startBar: 1, lengthBars: 4, color: '#64748B', cueText: 'Intro atmosférica', cueTextEn: 'Atmospheric intro' },
      { id: 'f-v1', label: 'Verso 1', shortLabel: 'V1', startBar: 5, lengthBars: 8, color: '#38BDF8', cueText: 'Verso uno', cueTextEn: 'Verse one' },
      { id: 'f-c1', label: 'Coro 1', shortLabel: 'C1', startBar: 13, lengthBars: 8, color: '#F43F5E', cueText: 'Coro abierto', cueTextEn: 'Open chorus' },
      { id: 'f-inst', label: 'Solo', shortLabel: 'SOL', startBar: 21, lengthBars: 8, color: '#F59E0B', cueText: 'Solo de guitarra', cueTextEn: 'Guitar solo' },
      { id: 'f-br', label: 'Puente', shortLabel: 'PTE', startBar: 29, lengthBars: 8, color: '#A855F7', cueText: 'Puente', cueTextEn: 'Bridge' },
      { id: 'f-c2', label: 'Coro Final', shortLabel: 'CF', startBar: 37, lengthBars: 8, color: '#F43F5E', cueText: 'Último coro', cueTextEn: 'Final chorus' },
      { id: 'f-out', label: 'Final', shortLabel: 'FIN', startBar: 45, lengthBars: 4, color: '#10B981', cueText: 'Cierre en seco', cueTextEn: 'Hard ending' },
    ],
    chordProgression: [
      { rootMidi: 45, intervals: [0, 3, 7], symbol: 'Am' },
      { rootMidi: 41, intervals: [0, 4, 7], symbol: 'F' },
      { rootMidi: 48, intervals: [0, 4, 7], symbol: 'C' },
      { rootMidi: 43, intervals: [0, 4, 7], symbol: 'G' },
    ],
    cues: [
      { id: 'fc-1', bar: 1, beat: 1, type: 'DMX', channel: 1, param1: 10, param2: 120, label: 'Wash Violeta', target: 'Consola DMX Sala' },
      { id: 'fc-2', bar: 13, beat: 1, type: 'MIDI PC', channel: 1, param1: 21, param2: 0, label: 'Delay Dotted 8th', target: 'Pedalera Guitarra' },
      { id: 'fc-3', bar: 21, beat: 1, type: 'DMX', channel: 1, param1: 15, param2: 127, label: 'Strobe Suave Centro', target: 'Consola DMX Sala' },
      { id: 'fc-4', bar: 45, beat: 1, type: 'MIDI Note', channel: 10, param1: 36, param2: 100, label: 'Disparo Blackout', target: 'Control Luces' },
    ],
  },
  {
    id: 'song-pulso',
    title: 'Eco en el Estadio',
    artist: 'Sesión En Vivo',
    originalBpm: 134,
    bpm: 134,
    timeSignatureNumerator: 4,
    timeSignatureDenominator: 4,
    originalKey: 'G',
    transposeSemitones: 0,
    transitionMode: 'stop',
    autoNextDelayBars: 1,
    fadeInSeconds: 0,
    fadeOutSeconds: 4,
    trimStartBar: 1,
    trimEndBar: 56,
    totalBars: 56,
    notes: 'Tema de cierre enérgico. Recomendado loop en Puente para interacción con público.',
    tempoMap: [{ id: 'tm-p-1', bar: 1, bpm: 134, label: 'Tempo enérgico' }],
    automations: [],
    stems: createBaseStems('estadio', 0.92),
    sections: [
      { id: 'e-intro', label: 'Intro', shortLabel: 'INT', startBar: 1, lengthBars: 8, color: '#64748B', cueText: 'Intro, bombos en negras', cueTextEn: 'Intro, four on the floor' },
      { id: 'e-v1', label: 'Verso 1', shortLabel: 'V1', startBar: 9, lengthBars: 8, color: '#38BDF8', cueText: 'Verso uno', cueTextEn: 'Verse one' },
      { id: 'e-c1', label: 'Coro 1', shortLabel: 'C1', startBar: 17, lengthBars: 8, color: '#F43F5E', cueText: 'Coro explosivo', cueTextEn: 'Big chorus' },
      { id: 'e-v2', label: 'Verso 2', shortLabel: 'V2', startBar: 25, lengthBars: 8, color: '#38BDF8', cueText: 'Verso dos', cueTextEn: 'Verse two' },
      { id: 'e-c2', label: 'Coro 2', shortLabel: 'C2', startBar: 33, lengthBars: 8, color: '#F43F5E', cueText: 'Coro dos', cueTextEn: 'Chorus two' },
      { id: 'e-br', label: 'Puente', shortLabel: 'PTE', startBar: 41, lengthBars: 8, color: '#A855F7', cueText: 'Puente', cueTextEn: 'Bridge' },
      { id: 'e-out', label: 'Final', shortLabel: 'FIN', startBar: 49, lengthBars: 8, color: '#10B981', cueText: 'Final', cueTextEn: 'Ending' },
    ],
    chordProgression: [
      { rootMidi: 43, intervals: [0, 4, 7], symbol: 'G' },
      { rootMidi: 38, intervals: [0, 4, 7], symbol: 'D' },
      { rootMidi: 40, intervals: [0, 3, 7], symbol: 'Em' },
      { rootMidi: 48, intervals: [0, 4, 7], symbol: 'C' },
    ],
    cues: [
      { id: 'ec-1', bar: 1, beat: 1, type: 'DMX', channel: 1, param1: 20, param2: 127, label: 'Blinders Intro', target: 'Consola DMX Sala' },
      { id: 'ec-2', bar: 17, beat: 1, type: 'DMX', channel: 1, param1: 22, param2: 127, label: 'Escena Energía Máxima', target: 'Consola DMX Sala' },
      { id: 'ec-3', bar: 41, beat: 1, type: 'MIDI CC', channel: 3, param1: 74, param2: 40, label: 'Corte Bajo Filtro', target: 'Teclados Escenario' },
      { id: 'ec-4', bar: 49, beat: 1, type: 'DMX', channel: 1, param1: 25, param2: 127, label: 'Cierre Blanco Total', target: 'Consola DMX Sala' },
    ],
  },
];

export const DEFAULT_ENGINE_CONFIG: AudioEngineConfig = {
  interfaceId: 'iface-8ch',
  outputChannelCount: 8,
  driver: 'ASIO',
  sampleRate: 48000,
  bufferSize: 128,
  quantizeMode: 'end-section',
  autoPanEnabled: true,
  globalRoutingEnabled: true,
  globalRoutingMap: computeSmartRoutingMap(8),
  guideLanguage: 'es',
  cueVoiceName: 'Felipe (Español)',
  clickSoundStyle: 'rim',
  appTheme: 'dark',
  transitionDurationSec: 5,
  padFollowsTrackKey: true,
  clickSubdivision: '1/4',
  clickAccentEnabled: true,
  clickSub18Volume: 0,
  clickSub16Volume: 0,
  fadeOutSeconds: 5,
  countInEnabled: false,
  preRollClickOnSkip: true,
  masterVolume: 1.0,
  autoFoldDownMonitor: true,
  syncRole: 'standalone',
  syncWsUrl: '',
  onboardingCompleted: false,
  smpte: {
    enabled: false,
    fps: 29.97,
    startHour: 1,
    startMinute: 0,
    startSecond: 0,
    outputBusId: 'out-8',
    volume: 0.45,
  },
  obs: {
    enabled: false,
    host: '127.0.0.1',
    port: 4455,
    password: '',
    autoConnect: false,
    availableScenes: [],
  },
};

export const DEFAULT_AMBIENT_PAD_STATE: AmbientPadState = {
  enabled: false,
  key: 'C',
  volume: 0.58,
  muted: false,
  solo: false,
  presetLocked: false,
  presetName: 'Warm Celestial Drone',
  brightness: 0.45,
  crossfadeSec: 3.5,
  style: 'warm',
  shimmer: 0.35,
  warmth: 0.55,
  detune: 7,
  pan: 0,
  reverbMix: 0.52,
  resonance: 1.2,
  lfoRate: 0.08,
};

export const DEFAULT_MIDI_MAPPINGS: MidiMapping[] = [
  { action: 'play_stop', label: 'Reproducir / Pausar', description: 'Inicia o detiene el reloj principal', type: 'note', channel: 1, data1: 36, keyboardShortcut: 'Espacio' },
  { action: 'stop', label: 'Detener y Volver', description: 'Detiene y regresa al inicio recortado', type: 'note', channel: 1, data1: 37, keyboardShortcut: 'Esc' },
  { action: 'fade_out', label: 'Fade Out Global', description: 'Bajada suave orgánica al final', type: 'note', channel: 1, data1: 48, keyboardShortcut: 'F' },
  { action: 'toggle_pads', label: 'Pads Ambientales', description: 'Activa o apaga el colchón ambiental', type: 'note', channel: 1, data1: 49, keyboardShortcut: 'P' },
  { action: 'toggle_md', label: 'MD Talkback', description: 'Micrófono del Director Musical a In-Ears', type: 'note', channel: 1, data1: 50, keyboardShortcut: 'M' },
  { action: 'toggle_vamp', label: 'Modo Vamp / Espontáneo', description: 'Reduce batería/metales manteniendo Pads y Keys', type: 'note', channel: 1, data1: 51, keyboardShortcut: 'V' },
  { action: 'toggle_autopan', label: 'Auto Pan (L/R)', description: 'Modo 2 salidas: Clic/Guía L, Música R', type: 'cc', channel: 1, data1: 25, keyboardShortcut: 'A' },
  { action: 'prev_song', label: 'Canción Anterior', description: 'Carga el tema previo del setlist', type: 'cc', channel: 1, data1: 20, keyboardShortcut: '←' },
  { action: 'next_song', label: 'Siguiente Canción', description: 'Carga el siguiente tema del setlist', type: 'cc', channel: 1, data1: 21, keyboardShortcut: '→' },
  { action: 'toggle_loop', label: 'Ciclar Loop', description: 'Off → Loop 1× → Loop ∞ en sección', type: 'note', channel: 1, data1: 38, keyboardShortcut: 'L' },
  { action: 'toggle_click_mute', label: 'Silenciar Click', description: 'Mute rápido sin clics en canal Click', type: 'note', channel: 1, data1: 39, keyboardShortcut: 'C' },
  { action: 'tap_tempo', label: 'Tap Tempo', description: 'Ajusta el BPM en tiempo real por pulsación', type: 'cc', channel: 1, data1: 24, keyboardShortcut: 'T' },
  { action: 'jump_section_1', label: 'Saltar Sección 1', description: 'Salto cuantizado a la sección 1', type: 'note', channel: 1, data1: 40, keyboardShortcut: '1' },
  { action: 'jump_section_2', label: 'Saltar Sección 2', description: 'Salto cuantizado a la sección 2', type: 'note', channel: 1, data1: 41, keyboardShortcut: '2' },
  { action: 'jump_section_3', label: 'Saltar Sección 3', description: 'Salto cuantizado a la sección 3', type: 'note', channel: 1, data1: 42, keyboardShortcut: '3' },
  { action: 'jump_section_4', label: 'Saltar Sección 4', description: 'Salto cuantizado a la sección 4', type: 'note', channel: 1, data1: 43, keyboardShortcut: '4' },
  { action: 'jump_section_5', label: 'Saltar Sección 5', description: 'Salto cuantizado a la sección 5', type: 'note', channel: 1, data1: 44, keyboardShortcut: '5' },
  { action: 'jump_section_6', label: 'Saltar Sección 6', description: 'Salto cuantizado a la sección 6', type: 'note', channel: 1, data1: 45, keyboardShortcut: '6' },
  { action: 'jump_section_7', label: 'Saltar Sección 7', description: 'Salto cuantizado a la sección 7', type: 'note', channel: 1, data1: 46, keyboardShortcut: '7' },
  { action: 'jump_section_8', label: 'Saltar Sección 8', description: 'Salto cuantizado a la sección 8', type: 'note', channel: 1, data1: 47, keyboardShortcut: '8' },
];

/** Preconfigured Looptimus 6-button foot controller MIDI mapping preset */
export const LOOPTIMUS_MIDI_MAPPINGS: MidiMapping[] = [
  { action: 'play_stop', label: 'Reproducir / Pausar', description: 'Looptimus Botón A (Nota C0)', type: 'note', channel: 1, data1: 24, keyboardShortcut: 'Espacio' },
  { action: 'stop', label: 'Detener y Volver', description: 'Looptimus Botón B (Nota C#0)', type: 'note', channel: 1, data1: 25, keyboardShortcut: 'Esc' },
  { action: 'fade_out', label: 'Fade Out Global', description: 'Looptimus Mantener B (CC 64)', type: 'cc', channel: 1, data1: 64, keyboardShortcut: 'F' },
  { action: 'toggle_loop', label: 'Ciclar Loop', description: 'Looptimus Botón C (Nota D0)', type: 'note', channel: 1, data1: 26, keyboardShortcut: 'L' },
  { action: 'prev_song', label: 'Canción Anterior', description: 'Looptimus Botón D (PC 0)', type: 'pc', channel: 1, data1: 0, keyboardShortcut: '←' },
  { action: 'next_song', label: 'Siguiente Canción', description: 'Looptimus Botón E (PC 1)', type: 'pc', channel: 1, data1: 1, keyboardShortcut: '→' },
  { action: 'toggle_pads', label: 'Pads Ambientales', description: 'Looptimus Botón F (Nota F0)', type: 'note', channel: 1, data1: 29, keyboardShortcut: 'P' },
  { action: 'toggle_autopan', label: 'Auto Pan (L/R)', description: 'Looptimus CC 25', type: 'cc', channel: 1, data1: 25, keyboardShortcut: 'A' },
  { action: 'tap_tempo', label: 'Tap Tempo', description: 'Looptimus Aux Pedal (CC 24)', type: 'cc', channel: 1, data1: 24, keyboardShortcut: 'T' },
  { action: 'toggle_click_mute', label: 'Silenciar Click', description: 'Looptimus CC 26', type: 'cc', channel: 1, data1: 26, keyboardShortcut: 'C' },
  { action: 'jump_section_1', label: 'Saltar Sección 1', description: 'Banco Sección 1', type: 'note', channel: 2, data1: 36, keyboardShortcut: '1' },
  { action: 'jump_section_2', label: 'Saltar Sección 2', description: 'Banco Sección 2', type: 'note', channel: 2, data1: 37, keyboardShortcut: '2' },
  { action: 'jump_section_3', label: 'Saltar Sección 3', description: 'Banco Sección 3', type: 'note', channel: 2, data1: 38, keyboardShortcut: '3' },
  { action: 'jump_section_4', label: 'Saltar Sección 4', description: 'Banco Sección 4', type: 'note', channel: 2, data1: 39, keyboardShortcut: '4' },
  { action: 'jump_section_5', label: 'Saltar Sección 5', description: 'Banco Sección 5', type: 'note', channel: 2, data1: 40, keyboardShortcut: '5' },
  { action: 'jump_section_6', label: 'Saltar Sección 6', description: 'Banco Sección 6', type: 'note', channel: 2, data1: 41, keyboardShortcut: '6' },
  { action: 'jump_section_7', label: 'Saltar Sección 7', description: 'Banco Sección 7', type: 'note', channel: 2, data1: 42, keyboardShortcut: '7' },
  { action: 'jump_section_8', label: 'Saltar Sección 8', description: 'Banco Sección 8', type: 'note', channel: 2, data1: 43, keyboardShortcut: '8' },
];
