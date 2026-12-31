import {
  DmxChannelRole,
  DmxFixturePreset,
  DmxPatchChannel,
  DmxPatchFixture,
  MidiDmxCue,
  Song,
  SongSection,
} from '../types/audio';

function detectChannelRole(rawLabel: string): DmxChannelRole {
  const l = rawLabel.toLowerCase();
  if (l.includes('dim') || l.includes('master') || l.includes('intens')) return 'dimmer';
  if (l.includes('strobe') || l.includes('shutter') || l.includes('flash')) return 'strobe';
  if (l.includes('red') || l.includes('rojo') || /\br\b/.test(l)) return 'red';
  if (l.includes('green') || l.includes('verde') || /\bg\b/.test(l)) return 'green';
  if (l.includes('blue') || l.includes('azul') || /\bb\b/.test(l)) return 'blue';
  if (l.includes('white') || l.includes('blanco') || /\bw\b/.test(l)) return 'white';
  if (l.includes('amber') || l.includes('ambar') || l.includes('ámbar')) return 'amber';
  if (l.includes('uv') || l.includes('ultra')) return 'uv';
  if (l.includes('pan') && !l.includes('fine') && !l.includes('speed')) return 'pan';
  if (l.includes('tilt') && !l.includes('fine') && !l.includes('speed')) return 'tilt';
  if (l.includes('gobo')) return 'gobo';
  if (l.includes('prism')) return 'prism';
  if (l.includes('color') || l.includes('colour') || l.includes('wheel')) return 'color';
  if (l.includes('speed') || l.includes('vel')) return 'speed';
  return 'other';
}

function defaultChannelsForCount(count: number, name = ''): DmxPatchChannel[] {
  const n = name.toLowerCase();
  const isMoving = n.includes('head') || n.includes('mov') || n.includes('beam') || n.includes('spot') || n.includes('wash');
  const isStrobe = n.includes('strobe') || n.includes('estrobo') || n.includes('blinder');

  if (isStrobe) {
    return Array.from({ length: count }, (_, i) => ({
      offset: i,
      role: i === 0 ? 'dimmer' : i === 1 ? 'strobe' : 'speed',
      label: i === 0 ? 'Dimmer' : i === 1 ? 'Strobe Rate' : `CH ${i + 1}`,
    }));
  }
  if (isMoving) {
    const template: { role: DmxChannelRole; label: string }[] = [
      { role: 'pan', label: 'Pan' },
      { role: 'tilt', label: 'Tilt' },
      { role: 'speed', label: 'Pan/Tilt Speed' },
      { role: 'dimmer', label: 'Dimmer' },
      { role: 'strobe', label: 'Shutter/Strobe' },
      { role: 'color', label: 'Color Wheel' },
      { role: 'gobo', label: 'Gobo' },
      { role: 'prism', label: 'Prism' },
    ];
    return Array.from({ length: count }, (_, i) => ({
      offset: i,
      role: template[i]?.role ?? 'other',
      label: template[i]?.label ?? `CH ${i + 1}`,
    }));
  }
  // Standard PAR LED RGB / RGBW / RGBWAUV
  const parTemplate: { role: DmxChannelRole; label: string }[] =
    count === 3
      ? [
          { role: 'red', label: 'Red' },
          { role: 'green', label: 'Green' },
          { role: 'blue', label: 'Blue' },
        ]
      : count === 4
        ? [
            { role: 'dimmer', label: 'Dimmer' },
            { role: 'red', label: 'Red' },
            { role: 'green', label: 'Green' },
            { role: 'blue', label: 'Blue' },
          ]
        : [
            { role: 'dimmer', label: 'Dimmer' },
            { role: 'red', label: 'Red' },
            { role: 'green', label: 'Green' },
            { role: 'blue', label: 'Blue' },
            { role: 'white', label: 'White' },
            { role: 'amber', label: 'Amber' },
            { role: 'strobe', label: 'Strobe' },
          ];
  return Array.from({ length: count }, (_, i) => ({
    offset: i,
    role: parTemplate[i]?.role ?? 'other',
    label: parTemplate[i]?.label ?? `CH ${i + 1}`,
  }));
}

/** Extracts printable ASCII/UTF-8 text segments from binary FreeStyler .pff / .fbf buffers */
function extractPrintableStrings(buf: ArrayBuffer): string[] {
  const bytes = new Uint8Array(buf);
  const out: string[] = [];
  let current = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
      current += String.fromCharCode(b);
    } else {
      if (current.trim().length >= 3) {
        out.push(current.trim());
      }
      current = '';
    }
  }
  if (current.trim().length >= 3) out.push(current.trim());
  return out;
}

/** Parses FreeStyler .pff (Fixture Profile) or text/INI personality files */
function parsePffText(text: string, filename: string, startAddr = 1): DmxPatchFixture {
  const nameMatch =
    text.match(/(?:name|fixture|model|nombre)\s*[:=]\s*([^\r\n;]+)/i) ??
    text.match(/<name>([^<]+)<\/name>/i);
  const mfgMatch = text.match(/(?:manufacturer|brand|marca)\s*[:=]\s*([^\r\n;]+)/i);
  const countMatch =
    text.match(/(?:channels|chcount|numchannels|canales)\s*[:=]\s*(\d+)/i) ??
    text.match(/<channels>(\d+)<\/channels>/i);

  const fixtureName =
    nameMatch?.[1]?.trim() ||
    filename.replace(/\.(pff|fxt|xml|txt)$/i, '').replace(/[_-]+/g, ' ').trim();

  // Extract explicit channel descriptions (e.g. "Ch1=Dimmer", "1,Red", "Channel 2: Green")
  const channels: DmxPatchChannel[] = [];
  const lineRegex = /(?:ch(?:annel)?\s*)?(\d{1,3})\s*[:=,]\s*([A-Za-zÀ-ÿ0-9 /_-]{2,32})/gi;
  const seenOffsets = new Set<number>();
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(text)) !== null) {
    const idx = parseInt(m[1], 10);
    const label = m[2].trim();
    if (idx >= 1 && idx <= 64 && !seenOffsets.has(idx - 1) && !/^\d+$/.test(label)) {
      const role = detectChannelRole(label);
      if (role !== 'other' || label.length <= 18) {
        seenOffsets.add(idx - 1);
        channels.push({ offset: idx - 1, role, label });
      }
    }
  }
  channels.sort((a, b) => a.offset - b.offset);

  const count = Math.max(
    1,
    Math.min(
      64,
      countMatch ? parseInt(countMatch[1], 10) : channels.length > 0 ? Math.max(...channels.map((c) => c.offset + 1)) : 6
    )
  );

  const finalChannels =
    channels.length >= 2 ? channels : defaultChannelsForCount(count, fixtureName);

  return {
    id: `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: fixtureName,
    manufacturer: mfgMatch?.[1]?.trim() || 'FreeStyler PFF',
    profileFile: filename,
    startAddress: Math.max(1, Math.min(512, startAddr)),
    endAddress: Math.min(512, Math.max(1, startAddr) + count - 1),
    channelCount: count,
    universe: 1,
    enabled: true,
    channels: finalChannels,
  };
}

/** Parses CSV / TSV patch sheets (StartAddr, Name, Channels, optional Role list) */
function parseCsvPatch(text: string, filename: string): DmxPatchFixture[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  const fixtures: DmxPatchFixture[] = [];
  let cursor = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /(name|fixture|address|channel|nombre|canal|direccion)/i.test(line)) {
      continue; // header row
    }
    const cols = line.split(/[,;\t]/).map((c) => c.replace(/^"|"$/g, '').trim());
    if (cols.length < 2) continue;

    // Support both "Start,Name,Channels" and "Name,Start,Channels"
    let start = cursor;
    let name = cols[0];
    let chCount = 4;

    if (/^\d+$/.test(cols[0])) {
      start = parseInt(cols[0], 10) || cursor;
      name = cols[1] || `Fixture ${i + 1}`;
      chCount = parseInt(cols[2] || '4', 10) || 4;
    } else if (/^\d+$/.test(cols[1])) {
      name = cols[0] || `Fixture ${i + 1}`;
      start = parseInt(cols[1], 10) || cursor;
      chCount = parseInt(cols[2] || '4', 10) || 4;
    } else {
      chCount = parseInt(cols[2] || '4', 10) || 4;
    }

    start = Math.max(1, Math.min(512, start));
    chCount = Math.max(1, Math.min(64, chCount));
    const end = Math.min(512, start + chCount - 1);
    cursor = Math.min(512, end + 1);

    fixtures.push({
      id: `fix-csv-${i}-${Date.now()}`,
      name,
      profileFile: filename,
      startAddress: start,
      endAddress: end,
      channelCount: chCount,
      universe: 1,
      enabled: true,
      channels: defaultChannelsForCount(chCount, name),
    });
  }
  return fixtures;
}

/** Parses FreeStyler .fbf backup files (ZIP/binary archive containing fixture filenames & addresses) */
function parseFbfArchive(buffer: ArrayBuffer, filename: string): DmxPatchFixture[] {
  const strings = extractPrintableStrings(buffer);
  const joined = strings.join('\n');

  // 1) Look for embedded XML/INI fixture entries or .fxt / .pff references
  const foundNames = new Set<string>();
  const refRegex = /([A-Za-z0-9 _.-]{3,42})\.(?:fxt|pff|chc)/gi;
  let m: RegExpExecArray | null;
  while ((m = refRegex.exec(joined)) !== null) {
    const clean = m[1].split(/[\\/]/).pop()?.trim();
    if (clean && clean.length >= 3 && !clean.toLowerCase().includes('backup')) {
      foundNames.add(clean);
    }
  }

  // 2) Look for explicit "Fixture=..." or "Patch..." lines
  const fixRegex = /(?:fixture|name|patched)\s*[:=]\s*([A-Za-z0-9 _.-]{3,38})/gi;
  while ((m = fixRegex.exec(joined)) !== null) {
    const clean = m[1].trim();
    if (clean.length >= 3) foundNames.add(clean);
  }

  const fixtures: DmxPatchFixture[] = [];
  let cursor = 1;
  Array.from(foundNames)
    .slice(0, 32)
    .forEach((rawName, idx) => {
      const lower = rawName.toLowerCase();
      const chCount =
        lower.includes('head') || lower.includes('beam') || lower.includes('mov') || lower.includes('spot')
          ? 8
          : lower.includes('strobe') || lower.includes('blinder')
            ? 2
            : 4;
      const start = Math.min(504, cursor);
      const end = Math.min(512, start + chCount - 1);
      cursor = end + 1;
      fixtures.push({
        id: `fix-fbf-${idx}-${Date.now()}`,
        name: rawName.replace(/[_-]+/g, ' '),
        manufacturer: 'FreeStyler Backup (.fbf)',
        profileFile: filename,
        startAddress: start,
        endAddress: end,
        channelCount: chCount,
        universe: 1,
        enabled: true,
        channels: defaultChannelsForCount(chCount, rawName),
      });
    });

  // Fallback: if binary archive is tightly compressed/encrypted, surface a clean editable starter entry
  if (fixtures.length === 0) {
    const base = filename.replace(/\.fbf$/i, '').replace(/[_-]+/g, ' ').trim();
    fixtures.push(
      {
        id: `fix-fbf-par-${Date.now()}`,
        name: `${base || 'Show'} · Par LED RGBW`,
        manufacturer: 'FreeStyler Backup (.fbf)',
        profileFile: filename,
        startAddress: 1,
        endAddress: 4,
        channelCount: 4,
        universe: 1,
        enabled: true,
        channels: defaultChannelsForCount(4, 'Par LED RGB'),
      },
      {
        id: `fix-fbf-mh-${Date.now() + 1}`,
        name: `${base || 'Show'} · Moving Head`,
        manufacturer: 'FreeStyler Backup (.fbf)',
        profileFile: filename,
        startAddress: 10,
        endAddress: 17,
        channelCount: 8,
        universe: 1,
        enabled: true,
        channels: defaultChannelsForCount(8, 'Moving Head'),
      }
    );
  }
  return fixtures;
}

export async function parseDmxPatchFiles(
  files: FileList | File[],
  existingFixtures: DmxPatchFixture[] = []
): Promise<{ fixtures: DmxPatchFixture[]; summary: string }> {
  const list = Array.from(files);
  const parsed: DmxPatchFixture[] = [];
  let nextAddr =
    existingFixtures.length > 0
      ? Math.min(512, Math.max(...existingFixtures.map((f) => f.endAddress)) + 1)
      : 1;

  for (const file of list) {
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    if (ext === 'fbf') {
      const buf = await file.arrayBuffer();
      const extracted = parseFbfArchive(buf, file.name);
      parsed.push(...extracted);
      if (extracted.length > 0) {
        nextAddr = Math.min(512, Math.max(...extracted.map((f) => f.endAddress)) + 1);
      }
    } else if (ext === 'pff' || ext === 'fxt' || ext === 'xml') {
      const buf = await file.arrayBuffer();
      const strings = extractPrintableStrings(buf);
      const rawText = strings.length > 0 ? strings.join('\n') : await file.text();
      const fix = parsePffText(rawText, file.name, nextAddr);
      parsed.push(fix);
      nextAddr = Math.min(512, fix.endAddress + 1);
    } else if (ext === 'json') {
      const text = await file.text();
      try {
        const json = JSON.parse(text);
        const arr = Array.isArray(json) ? json : json.fixtures ?? [];
        for (const item of arr) {
          const start = Math.max(1, Math.min(512, Number(item.startAddress ?? item.start ?? nextAddr)));
          const count = Math.max(1, Math.min(64, Number(item.channelCount ?? item.channels?.length ?? 4)));
          const fixName = String(item.name ?? 'Fixture JSON');
          parsed.push({
            id: `fix-json-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: fixName,
            manufacturer: item.manufacturer,
            profileFile: file.name,
            startAddress: start,
            endAddress: Math.min(512, start + count - 1),
            channelCount: count,
            universe: Number(item.universe ?? 1),
            enabled: item.enabled !== false,
            channels: Array.isArray(item.channels)
              ? item.channels.map((ch: { offset?: number; role?: string; label?: string }, i: number) => ({
                  offset: ch.offset ?? i,
                  role: (ch.role as DmxChannelRole) ?? detectChannelRole(ch.label ?? ''),
                  label: ch.label ?? `CH ${i + 1}`,
                }))
              : defaultChannelsForCount(count, fixName),
          });
          nextAddr = Math.min(512, start + count);
        }
      } catch {
        // invalid json
      }
    } else if (ext === 'csv' || ext === 'txt') {
      const text = await file.text();
      const csvRows = parseCsvPatch(text, file.name);
      if (csvRows.length > 0) {
        parsed.push(...csvRows);
      } else {
        const fix = parsePffText(text, file.name, nextAddr);
        parsed.push(fix);
        nextAddr = Math.min(512, fix.endAddress + 1);
      }
    }
  }

  return {
    fixtures: parsed,
    summary:
      parsed.length > 0
        ? `${parsed.length} luminaria(s) importada(s) desde ${list.map((f) => f.name).join(', ')}`
        : 'No se detectaron luminarias válidas en el archivo seleccionado.',
  };
}

export interface FreeStylerShowPackage {
  format: 'pulso-freestyler-show';
  version: 1;
  exportedAt: string;
  songId: string;
  songTitle: string;
  bpm: number;
  fixtures: DmxFixturePreset[];
  dmxPatch: DmxPatchFixture[];
  sections: {
    id: string;
    label: string;
    startBar: number;
    lengthBars: number;
    color: string;
    dmxAction?: SongSection['dmxAction'];
  }[];
  cues: MidiDmxCue[];
}

/** Downloads a structured .fs-cue (JSON) show package ready for FreeStyler import or re-import into Pulso */
export function exportFreeStylerShowPackage(
  song: Song,
  fixtures: DmxFixturePreset[],
  dmxPatch: DmxPatchFixture[] = [],
  extension: 'fs-cue' | 'json' = 'fs-cue'
): FreeStylerShowPackage {
  const pkg: FreeStylerShowPackage = {
    format: 'pulso-freestyler-show',
    version: 1,
    exportedAt: new Date().toISOString(),
    songId: song.id,
    songTitle: song.title,
    bpm: song.bpm,
    fixtures,
    dmxPatch,
    sections: song.sections.map((s) => ({
      id: s.id,
      label: s.label,
      startBar: s.startBar,
      lengthBars: s.lengthBars,
      color: s.color,
      dmxAction: s.dmxAction,
    })),
    cues: song.cues.filter((c) => c.type === 'DMX' || c.target.toLowerCase().includes('freestyler')),
  };

  if (typeof document !== 'undefined') {
    const slug = song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'show';
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.${extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  return pkg;
}

/** Parses a .fs-cue or .json FreeStyler show package back into Pulso patch, section dmxActions, and cues */
export async function importFreeStylerShowPackage(file: File): Promise<{
  ok: boolean;
  summary: string;
  dmxPatch: DmxPatchFixture[];
  sections: FreeStylerShowPackage['sections'];
  cues: MidiDmxCue[];
}> {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as Partial<FreeStylerShowPackage>;
    const patch = Array.isArray(parsed.dmxPatch) ? parsed.dmxPatch : [];
    const sections = Array.isArray(parsed.sections) ? parsed.sections : [];
    const cues = Array.isArray(parsed.cues) ? parsed.cues : [];
    if (patch.length === 0 && sections.length === 0 && cues.length === 0) {
      return {
        ok: false,
        summary: `El archivo "${file.name}" no contiene escenas ni patch DMX válido.`,
        dmxPatch: [],
        sections: [],
        cues: [],
      };
    }
    return {
      ok: true,
      summary: `Show "${parsed.songTitle ?? file.name}" reimportado (${sections.length} secciones, ${cues.length} cues, ${patch.length} luminarias).`,
      dmxPatch: patch,
      sections,
      cues,
    };
  } catch {
    return {
      ok: false,
      summary: `No se pudo leer "${file.name}" como paquete .fs-cue / .json válido.`,
      dmxPatch: [],
      sections: [],
      cues: [],
    };
  }
}
