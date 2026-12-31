import {
  BandProfileId,
  CustomBandCue,
  LyricsLine,
  PadStyle,
  Song,
  StemRole,
} from '../types/audio';

export interface PadTexturePreset {
  id: string;
  name: string;
  style: PadStyle;
  brightness: number;
  crossfadeSec: number;
  description: string;
}

export const PAD_TEXTURE_PRESETS: PadTexturePreset[] = [
  {
    id: 'warm-celestial',
    name: 'Warm Celestial Drone',
    style: 'warm',
    brightness: 0.42,
    crossfadeSec: 2.5,
    description: 'Colchón cálido y envolvente',
  },
  {
    id: 'regal-mood',
    name: 'Tonic Pad: Regal Mood',
    style: 'shimmer',
    brightness: 0.62,
    crossfadeSec: 3.0,
    description: 'Textura majestuosa con armónicos altos',
  },
  {
    id: 'organic-tape',
    name: 'Organic Analog Tape',
    style: 'organic',
    brightness: 0.35,
    crossfadeSec: 2.0,
    description: 'Textura orgánica y íntima para versos',
  },
  {
    id: 'worship-horizon',
    name: 'Shimmer Worship Horizon',
    style: 'shimmer',
    brightness: 0.78,
    crossfadeSec: 3.5,
    description: 'Brillo abierto ideal para coros y puentes',
  },
];

export interface BandMemberProfile {
  id: BandProfileId;
  label: string;
  shortLabel: string;
  description: string;
  roleMultipliers: Partial<Record<StemRole, number>>;
}

export const BAND_MEMBER_PROFILES: BandMemberProfile[] = [
  {
    id: 'normal',
    label: 'Banda Completa (Normal)',
    shortLabel: 'Normal',
    description: 'Balance original de todas las pistas',
    roleMultipliers: {},
  },
  {
    id: 'missing_bass',
    label: 'Falta Bajista',
    shortLabel: 'Sin Bajo',
    description: 'Sube Bajo y bombo para sostener graves',
    roleMultipliers: { bass: 1.22, drums: 1.05, keys: 1.06 },
  },
  {
    id: 'missing_guitar',
    label: 'Falta Guitarra Eléctrica',
    shortLabel: 'Sin Guitarra',
    description: 'Refuerza Guitarras, Synth y energía media',
    roleMultipliers: { guitar: 1.22, synth: 1.08, keys: 1.06 },
  },
  {
    id: 'missing_keys',
    label: 'Falta Tecladista',
    shortLabel: 'Sin Teclados',
    description: 'Sube Keys, Pads y Synth para llenar atmósfera',
    roleMultipliers: { keys: 1.2, pads: 1.18, synth: 1.12 },
  },
  {
    id: 'drums_vocals',
    label: 'Solo Batería y Voz',
    shortLabel: 'Batería + Voz',
    description: 'Mantiene base rítmica, pads y voz principal',
    roleMultipliers: { drums: 0.3, vocals: 0.25, bass: 1.12, guitar: 1.1, keys: 1.15, pads: 1.12 },
  },
  {
    id: 'acoustic_rehearsal',
    label: 'Ensayo Acústico',
    shortLabel: 'Acústico',
    description: 'Suaviza batería/synth y destaca pads, piano y guías',
    roleMultipliers: { drums: 0.25, synth: 0.2, bass: 0.72, keys: 1.12, pads: 1.15, guide: 1.08 },
  },
];

export interface CustomCuePreset {
  id: string;
  label: string;
  spokenText: string;
  spokenTextEn: string;
  category: CustomBandCue['category'];
}

export const CUSTOM_CUE_LIBRARY: CustomCuePreset[] = [
  { id: 'piano-in', label: 'Piano In', spokenText: 'Entra piano', spokenTextEn: 'Piano in', category: 'instrument' },
  { id: 'drums-in', label: 'Drums In', spokenText: 'Entra batería', spokenTextEn: 'Drums in', category: 'instrument' },
  { id: 'bass-in', label: 'Bass In', spokenText: 'Entra bajo', spokenTextEn: 'Bass in', category: 'instrument' },
  { id: 'guitar-in', label: 'Guitar In', spokenText: 'Entra guitarra', spokenTextEn: 'Guitar in', category: 'instrument' },
  { id: 'vocals-in', label: 'Vocals In', spokenText: 'Entran voces', spokenTextEn: 'Vocals in', category: 'vocal' },
  { id: 'vocals-out', label: 'Vocals Out', spokenText: 'Fuera voces', spokenTextEn: 'Vocals out', category: 'vocal' },
  { id: 'build-up', label: 'Subir Intensidad', spokenText: 'Sube intensidad', spokenTextEn: 'Build it up', category: 'dynamic' },
  { id: 'break-down', label: 'Bajar Dinámica', spokenText: 'Baja dinámica, solo pads', spokenTextEn: 'Break it down', category: 'dynamic' },
  { id: 'repeat-chorus', label: 'Coro 2 Veces', spokenText: 'Coro dos veces', spokenTextEn: 'Chorus two times', category: 'dynamic' },
  { id: 'band-all-in', label: 'Toda la Banda', spokenText: 'Entra toda la banda', spokenTextEn: 'All in', category: 'instrument' },
  { id: 'piano-only', label: 'Solo Piano y Voz', spokenText: 'Solo piano y voz', spokenTextEn: 'Keys and vocals only', category: 'dynamic' },
  { id: 'tag-ending', label: 'Tag Final', spokenText: 'Vamos al final suave', spokenTextEn: 'Tag and soften', category: 'dynamic' },
];

export interface DmxPalettePreset {
  id: string;
  name: string;
  description: string;
  scenes: Record<string, { label: string; dmxScene: number; dimmer: number }>;
}

export const DMX_SECTION_PALETTES: DmxPalettePreset[] = [
  {
    id: 'live-concert',
    name: 'Concierto Vivo',
    description: 'Intro azul profundo, Verso cálido, Coro blanco/ámbar intenso, Puente morado',
    scenes: {
      intro: { label: 'Azul profundo · Atmósfera', dmxScene: 1, dimmer: 72 },
      verso: { label: 'Azul suave · Baño escenario', dmxScene: 2, dimmer: 90 },
      pre: { label: 'Ámbar creciente · Subida', dmxScene: 3, dimmer: 108 },
      coro: { label: 'Blanco / Ámbar intenso', dmxScene: 4, dimmer: 127 },
      puente: { label: 'Morado atmosférico', dmxScene: 5, dimmer: 96 },
      final: { label: 'Verde/Azul suave · Fade', dmxScene: 6, dimmer: 58 },
    },
  },
  {
    id: 'atmospheric',
    name: 'Atmosférico',
    description: 'Transiciones suaves en tonos fríos, violetas y lavanda',
    scenes: {
      intro: { label: 'Índigo tenue', dmxScene: 11, dimmer: 60 },
      verso: { label: 'Cian suave', dmxScene: 12, dimmer: 75 },
      pre: { label: 'Violeta cálido', dmxScene: 13, dimmer: 95 },
      coro: { label: 'Blanco frío + Haz', dmxScene: 14, dimmer: 118 },
      puente: { label: 'Magenta profundo', dmxScene: 15, dimmer: 88 },
      final: { label: 'Oscurecer suave', dmxScene: 16, dimmer: 40 },
    },
  },
  {
    id: 'high-energy',
    name: 'Alta Energía',
    description: 'Contraste fuerte y acentos dinámicos con estrobo ligero en coros',
    scenes: {
      intro: { label: 'Barrido ámbar + pulso', dmxScene: 21, dimmer: 95 },
      verso: { label: 'Blanco cálido lateral', dmxScene: 22, dimmer: 102 },
      pre: { label: 'Strobe lento + subida', dmxScene: 23, dimmer: 118 },
      coro: { label: 'Full Blinder + Estrobo ligero', dmxScene: 24, dimmer: 127 },
      puente: { label: 'Rojo/Azul cruzado', dmxScene: 25, dimmer: 112 },
      final: { label: 'Cierre blanco seco', dmxScene: 26, dimmer: 80 },
    },
  },
];

export function buildDefaultLyricsForSong(song: Song): LyricsLine[] {
  const lines: LyricsLine[] = [];
  const chords = song.chordProgression.length > 0
    ? song.chordProgression
    : [{ rootMidi: 48, intervals: [0, 4, 7], symbol: song.originalKey }];

  song.sections.forEach((sec, idx) => {
    const c1 = chords[idx % chords.length]?.symbol ?? song.originalKey;
    const c2 = chords[(idx + 1) % chords.length]?.symbol ?? c1;
    const lower = sec.label.toLowerCase();
    const isIntro = lower.includes('intro');
    const isVerse = lower.includes('verso') || lower.includes('verse');
    const isPre = lower.includes('pre');
    const isChorus = lower.includes('coro') || lower.includes('chorus');
    const isBridge = lower.includes('puente') || lower.includes('bridge');

    const tag = isIntro ? 'I' : isPre ? 'PC' : isVerse ? 'V1' : isChorus ? 'C' : isBridge ? 'B' : 'O';
    const text = isIntro
      ? '(Instrumental · Pad + Piano suave)'
      : isVerse
        ? 'Tu presencia llena este lugar, cada nota eleva nuestra voz'
        : isPre
          ? 'Se enciende el cielo aquí, listos para responder'
          : isChorus
            ? 'No hay otro como Tú, eres luz en medio del clamor'
            : isBridge
              ? 'Por siempre reinarás, toda gloria sea a Ti'
              : '(Cierre suave · Mantener Pad en tónica)';

    lines.push({
      id: `${song.id}-lyr-${idx}`,
      sectionId: sec.id,
      sectionTag: tag,
      bar: sec.startBar,
      chords: `${c1}        ${c2}`,
      text,
      noteSinger: isChorus ? 'Entrada fuerte · Proyección abierta' : isVerse ? 'Tono cercano e íntimo' : 'Respirar en tiempo 4',
      noteGuitar: isChorus ? 'Activar Overdrive + Delay 1/8' : isPre ? 'Crescendo con swells' : 'Clean suave / Arpegio',
      noteKeys: isBridge ? 'Subir filtro del Pad + octavas' : isIntro ? 'Piano cálido + Pad base' : 'Acordes abiertos',
      noteDrums: isIntro ? 'Solo mazas / Hi-hat cerrado' : isChorus ? 'Bombo a negras + crash en c.1' : isPre ? 'Crescendo en toms (4c)' : 'Groove constante',
    });
  });

  return lines;
}

export function buildDefaultCustomCuesForSong(song: Song): CustomBandCue[] {
  const cues: CustomBandCue[] = [];
  const verse = song.sections.find((s) => s.label.toLowerCase().includes('verso') || s.label.toLowerCase().includes('verse'));
  const chorus = song.sections.find((s) => s.label.toLowerCase().includes('coro') || s.label.toLowerCase().includes('chorus'));
  if (verse) {
    cues.push({
      id: `${song.id}-cc-1`,
      label: 'Piano In',
      spokenText: 'Entra piano suave',
      spokenTextEn: 'Piano in soft',
      bar: verse.startBar,
      language: 'es',
      voiceGender: 'female',
      triggerOffsetBars: -1,
      category: 'instrument',
    });
  }
  if (chorus) {
    cues.push({
      id: `${song.id}-cc-2`,
      label: 'Toda la Banda',
      spokenText: 'Todos adentro, coro fuerte',
      spokenTextEn: 'Full band in, big chorus',
      bar: chorus.startBar,
      language: 'es',
      voiceGender: 'female',
      triggerOffsetBars: -1,
      category: 'dynamic',
    });
  }
  return cues;
}
