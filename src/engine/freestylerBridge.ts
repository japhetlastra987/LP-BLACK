import { nativeAudioBridge } from '../bridge/nativeAudioBridge';
import {
  DmxFixturePreset,
  DmxPatchFixture,
  FreeStylerConfig,
  MidiDmxCue,
  SectionDmxAction,
  Song,
  SongSection,
} from '../types/audio';

export const DEFAULT_FREESTYLER_CONFIG: FreeStylerConfig = {
  enabled: false,
  host: '127.0.0.1',
  port: 3332,
  sendTapTempo: true,
  autoConnect: true,
};

export const DEFAULT_DMX_FIXTURES: DmxFixturePreset[] = [
  { id: 'par_led_rgb', name: 'Par LED RGB (Dim/R/G/B)', startChannel: 1, channelCount: 4, enabled: true },
  { id: 'moving_head', name: 'Cabezas Móviles (Pan/Tilt/Col/Gobo)', startChannel: 10, channelCount: 6, enabled: true },
  { id: 'strobe', name: 'Estrobo (Dim/Rate)', startChannel: 20, channelCount: 2, enabled: false },
];

/** Exact FreeStyler FSOC codes */
export const FSOC_CODES = {
  BLACKOUT_TOGGLE: 2,
  CUE_BASE: 50, // 50 + (idx - 1), idx 1..20, arg 255
  TAP_TEMPO_SYNC: 109,
  OVERRIDE_BASE: 113, // 113 + (idx - 1), idx 1..32, arg 255 (on) or 0 (off)
  RELEASE_ALL_OVERRIDES: 145,
} as const;

/** Builds the exact 9-byte Big-Endian FSOC packet (useful for preview/diagnostics) */
export function buildFsocPacketBytes(code: number, arg: number): Uint8Array {
  return new Uint8Array([
    0x46, // 'F'
    0x53, // 'S'
    0x4f, // 'O'
    0x43, // 'C'
    (code >> 8) & 0xff,
    code & 0xff,
    (arg >> 8) & 0xff,
    arg & 0xff,
    0x00,
  ]);
}

export function resolveSectionDmxCommand(action: SectionDmxAction): {
  code: number;
  arg: number;
  summary: string;
} {
  switch (action.targetType) {
    case 'blackout':
      return { code: FSOC_CODES.BLACKOUT_TOGGLE, arg: 0, summary: 'Blackout Toggle' };
    case 'release_all':
      return { code: FSOC_CODES.RELEASE_ALL_OVERRIDES, arg: 0, summary: 'Release All Overrides' };
    case 'cue': {
      const idx = Math.max(1, Math.min(20, action.index || 1));
      return {
        code: FSOC_CODES.CUE_BASE + (idx - 1),
        arg: 255,
        summary: `Cue / Secuencia ${idx}`,
      };
    }
    case 'override':
    default: {
      const idx = Math.max(1, Math.min(32, action.index || 1));
      return {
        code: FSOC_CODES.OVERRIDE_BASE + (idx - 1),
        arg: 255,
        summary: `Override ${idx}`,
      };
    }
  }
}

export async function sendFreeStylerAction(
  config: FreeStylerConfig,
  action: SectionDmxAction
): Promise<{ ok: boolean; summary: string; message?: string }> {
  const cmd = resolveSectionDmxCommand(action);
  try {
    await nativeAudioBridge.sendFreeStylerPacket(config.host, config.port, cmd.code, cmd.arg);
    return { ok: true, summary: `${cmd.summary} (code ${cmd.code}, arg ${cmd.arg})` };
  } catch (err) {
    return {
      ok: false,
      summary: cmd.summary,
      message: err instanceof Error ? err.message : 'Error TCP FreeStyler',
    };
  }
}

/** Convenience facade used by Receiver 2-PC sync to trigger section DMX lighting scenes */
export const freestylerBridge = {
  triggerSectionScene: (config: FreeStylerConfig, action: SectionDmxAction) =>
    sendFreeStylerAction(config, action),
  sendTapBeat: (config: FreeStylerConfig) => sendFreeStylerTapBeat(config),
  testConnection: (host: string, port: number) => testFreeStylerLink(host, port),
};

export async function sendFreeStylerTapBeat(config: FreeStylerConfig): Promise<void> {
  if (!config.enabled || !config.sendTapTempo) return;
  try {
    await nativeAudioBridge.sendFreeStylerPacket(
      config.host,
      config.port,
      FSOC_CODES.TAP_TEMPO_SYNC,
      0
    );
  } catch {
    // Non-blocking fail-safe so audio thread never stalls if FreeStyler is closed
  }
}

export async function testFreeStylerLink(
  host: string,
  port: number
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await nativeAudioBridge.testFreeStylerConnection(host, port);
    if (res.connected) {
      return { ok: true, message: `Conectado a FreeStyler en ${host}:${port}` };
    }
    return {
      ok: false,
      message: res.message ?? `FreeStyler listo para app nativa (TCP ${host}:${port})`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : `Sin conexión TCP en ${host}:${port}`,
    };
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [255, 180, 90];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function formatMsTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function sectionEnergyProfile(label: string): {
  dimmer: number;
  pan: number;
  tilt: number;
  gobo: number;
  strobe: number;
  stepTimeSec: number;
} {
  const l = label.toLowerCase();
  if (l.includes('coro') || l.includes('chorus') || l.includes('drop') || l.includes('estribillo')) {
    return { dimmer: 255, pan: 190, tilt: 120, gobo: 48, strobe: 18, stepTimeSec: 0.4 };
  }
  if (l.includes('puente') || l.includes('bridge') || l.includes('rap')) {
    return { dimmer: 220, pan: 140, tilt: 95, gobo: 32, strobe: 0, stepTimeSec: 0.7 };
  }
  if (l.includes('pre')) {
    return { dimmer: 185, pan: 110, tilt: 145, gobo: 16, strobe: 0, stepTimeSec: 1.0 };
  }
  if (l.includes('verso') || l.includes('verse')) {
    return { dimmer: 135, pan: 80, tilt: 165, gobo: 0, strobe: 0, stepTimeSec: 1.6 };
  }
  if (l.includes('final') || l.includes('cierre') || l.includes('outro')) {
    return { dimmer: 80, pan: 64, tilt: 200, gobo: 0, strobe: 0, stepTimeSec: 2.5 };
  }
  return { dimmer: 120, pan: 128, tilt: 150, gobo: 0, strobe: 0, stepTimeSec: 1.2 };
}

/**
 * Generates coherent DMX scenes + FreeStyler Override/Cue assignments per section
 * using either the user's real imported DMX patch (.fbf/.pff/.csv) or default fixture presets.
 */
function buildPatchChannelValues(
  fixture: DmxPatchFixture,
  rgb: [number, number, number],
  prof: ReturnType<typeof sectionEnergyProfile>
): string[] {
  const [r, g, b] = rgb;
  const vals: string[] = [];
  for (const ch of fixture.channels) {
    const absCh = fixture.startAddress + ch.offset;
    let v = 0;
    switch (ch.role) {
      case 'dimmer':
        v = prof.dimmer;
        break;
      case 'red':
        v = r;
        break;
      case 'green':
        v = g;
        break;
      case 'blue':
        v = b;
        break;
      case 'white':
        v = Math.round(Math.min(r, g, b) * 0.5);
        break;
      case 'amber':
        v = r > 180 && g > 110 ? 120 : 0;
        break;
      case 'pan':
        v = prof.pan;
        break;
      case 'tilt':
        v = prof.tilt;
        break;
      case 'gobo':
        v = prof.gobo;
        break;
      case 'strobe':
        v = prof.strobe;
        break;
      case 'color':
        v = prof.dimmer > 200 ? 64 : 16;
        break;
      default:
        continue;
    }
    vals.push(`CH${absCh}=${v}`);
  }
  return vals;
}

export function generateAutoShowForSong(
  song: Song,
  fixtures: DmxFixturePreset[],
  importedPatch: DmxPatchFixture[] = []
): { updatedSections: SongSection[]; cues: MidiDmxCue[] } {
  const activePatch = importedPatch.filter((f) => f.enabled);
  const usePatch = activePatch.length > 0;
  const hasPar = fixtures.some((f) => f.id === 'par_led_rgb' && f.enabled);
  const hasMov = fixtures.some((f) => f.id === 'moving_head' && f.enabled);
  const hasStrobe = fixtures.some((f) => f.id === 'strobe' && f.enabled);

  const updatedSections = song.sections.map((sec, idx) => {
    const isEnd = sec.label.toLowerCase().includes('cierre') || sec.label.toLowerCase().includes('stop');
    const overrideIdx = (idx % 32) + 1;
    return {
      ...sec,
      dmxAction: isEnd
        ? ({ targetType: 'blackout', index: 0, label: 'Blackout Final' } as SectionDmxAction)
        : ({
            targetType: 'override',
            index: overrideIdx,
            label: `${sec.label} · Ov ${overrideIdx}`,
          } as SectionDmxAction),
    };
  });

  const cues: MidiDmxCue[] = updatedSections.map((sec, idx) => {
    const [r, g, b] = hexToRgb(sec.color);
    const prof = sectionEnergyProfile(sec.label);
    const parts: string[] = [];
    if (usePatch) {
      parts.push(`${activePatch.length} fixt`);
      parts.push(`RGB(${r},${g},${b})`);
      parts.push(`DIM(${prof.dimmer})`);
    } else {
      if (hasPar) parts.push(`RGB(${r},${g},${b})`);
      if (hasMov) parts.push(`PT(${prof.pan},${prof.tilt})`);
      if (hasStrobe && prof.strobe > 0) parts.push(`STB(${prof.strobe})`);
    }

    return {
      id: `${song.id}-fs-auto-${idx}-${Date.now()}`,
      bar: sec.startBar,
      beat: 1,
      type: 'DMX',
      channel: usePatch ? activePatch[0].startAddress : 1,
      param1: Math.min(127, Math.round(prof.dimmer / 2)),
      param2: Math.min(127, (idx % 32) + 1),
      label: `FS: ${sec.label} · ${parts.join(' ')}`,
      target: usePatch ? 'FreeStyler Patch Real' : 'FreeStyler DMX',
    };
  });

  return { updatedSections, cues };
}

function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Dual offline FreeStyler export:
 * 1) CSV Cue/Timecode script (MM:SS.ms, BPM, Sección, DMX channel values, Step Time)
 * 2) TXT Override/Cue (1-32) mapping guide numbered per section
 */
export function exportFreeStylerOfflineShow(
  songs: Song[],
  fixtures: DmxFixturePreset[],
  importedPatch: DmxPatchFixture[] = []
): void {
  const activePatch = importedPatch.filter((f) => f.enabled);
  const usePatch = activePatch.length > 0;
  const par = fixtures.find((f) => f.id === 'par_led_rgb' && f.enabled);
  const mov = fixtures.find((f) => f.id === 'moving_head' && f.enabled);
  const stb = fixtures.find((f) => f.id === 'strobe' && f.enabled);

  const csvRows: string[] = [
    'Cancion,Timecode,Compas,BPM,Seccion,ColorHex,AccionFSOC,Code,Arg,StepTimeSec,CanalesDMX',
  ];
  const guideLines: string[] = [
    '=== GUIA DE MAPEO FREESTYLER DMX (OVERRIDES 1-32 / CUES 1-20) ===',
    `Generado: ${new Date().toLocaleString('es-ES')}`,
    'Protocolo: FSOC TCP/IP (9 bytes Big-Endian, puerto 3332)',
    usePatch
      ? `Patch Real Importado: ${activePatch.map((f) => `${f.name} [${f.startAddress}-${f.endAddress}]`).join(' | ')}`
      : 'Modo Presets Estándar',
    '',
  ];

  songs.forEach((song, sIdx) => {
    const beatsPerBar =
      song.timeSignatureDenominator === 8 && song.timeSignatureNumerator === 6
        ? 2
        : song.timeSignatureNumerator || 4;
    const secPerBar = (60 / Math.max(40, song.bpm)) * beatsPerBar;
    guideLines.push(`--- ${sIdx + 1}. ${song.title} (${song.bpm} BPM | ${song.originalKey}) ---`);

    song.sections.forEach((sec, idx) => {
      const startSec =
        typeof sec.startTimeSec === 'number'
          ? sec.startTimeSec
          : (sec.startBar - 1) * secPerBar;
      const tc = formatMsTime(startSec);
      const rgb = hexToRgb(sec.color);
      const [r, g, b] = rgb;
      const prof = sectionEnergyProfile(sec.label);
      const action: SectionDmxAction = sec.dmxAction ?? {
        targetType: 'override',
        index: (idx % 32) + 1,
      };
      const cmd = resolveSectionDmxCommand(action);

      const dmxVals: string[] = [];
      if (usePatch) {
        activePatch.forEach((fix) => {
          dmxVals.push(...buildPatchChannelValues(fix, rgb, prof));
        });
      } else {
        if (par) {
          dmxVals.push(
            `CH${par.startChannel}=${prof.dimmer}`,
            `CH${par.startChannel + 1}=${r}`,
            `CH${par.startChannel + 2}=${g}`,
            `CH${par.startChannel + 3}=${b}`
          );
        }
        if (mov) {
          dmxVals.push(
            `CH${mov.startChannel}=${prof.pan}`,
            `CH${mov.startChannel + 1}=${prof.tilt}`,
            `CH${mov.startChannel + 2}=${prof.gobo}`
          );
        }
        if (stb) {
          dmxVals.push(`CH${stb.startChannel}=${prof.strobe}`);
        }
      }

      csvRows.push(
        `"${song.title}","${tc}",${sec.startBar},${song.bpm},"${sec.label}","${sec.color}","${cmd.summary}",${cmd.code},${cmd.arg},${prof.stepTimeSec},"${dmxVals.join(' ')}"`
      );
      guideLines.push(
        `  [${tc}] c.${sec.startBar}  ${sec.label.padEnd(18)} -> ${cmd.summary.padEnd(22)} (code=${cmd.code}, arg=${cmd.arg}) | ${sec.color} | ${dmxVals.join(' ')}`
      );
    });
    guideLines.push('');
  });

  const slug = songs.length === 1
    ? songs[0].title.toLowerCase().replace(/\s+/g, '-')
    : 'setlist-completo';

  downloadTextFile(`freestyler-cues-${slug}.csv`, csvRows.join('\n'), 'text/csv;charset=utf-8');
  window.setTimeout(() => {
    downloadTextFile(
      `freestyler-guia-overrides-${slug}.txt`,
      guideLines.join('\n'),
      'text/plain;charset=utf-8'
    );
  }, 220);
}
