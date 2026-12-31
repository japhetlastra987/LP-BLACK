import { MidiDmxCue } from '../types/audio';

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
}

export interface IncomingMidiMessage {
  type: 'note' | 'cc' | 'pc';
  channel: number;
  data1: number;
  data2: number;
  rawHex: string;
  portName?: string;
  timestamp: number;
}

type MessageListener = (msg: IncomingMidiMessage) => void;

class WebMidiManager {
  private access: MIDIAccess | null = null;
  private listeners: Set<MessageListener> = new Set();
  public inputs: MidiDeviceInfo[] = [];
  public outputs: MidiDeviceInfo[] = [];
  public supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  public initialized = false;
  public errorMessage: string | null = null;

  public async connect(): Promise<{
    inputs: MidiDeviceInfo[];
    outputs: MidiDeviceInfo[];
    error: string | null;
  }> {
    if (!this.supported) {
      this.errorMessage =
        'Este navegador no habilita Web MIDI. Puedes operar con atajos de teclado o usar la app de escritorio (ASIO/CoreAudio + MIDI nativo).';
      return { inputs: [], outputs: [], error: this.errorMessage };
    }

    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.initialized = true;
      this.errorMessage = null;
      this.refreshDevices();
      this.access.onstatechange = () => this.refreshDevices();
      return { inputs: this.inputs, outputs: this.outputs, error: null };
    } catch {
      this.errorMessage =
        'No se otorgó permiso de acceso MIDI o el iframe actual restringe dispositivos USB/MIDI.';
      return { inputs: [], outputs: [], error: this.errorMessage };
    }
  }

  private refreshDevices() {
    if (!this.access) return;
    this.inputs = [];
    this.outputs = [];

    this.access.inputs.forEach((input) => {
      this.inputs.push({
        id: input.id,
        name: input.name ?? 'Entrada MIDI',
        manufacturer: input.manufacturer ?? 'Genérico',
        state: input.state,
      });
      input.onmidimessage = (evt) => this.handleMidiEvent(evt);
    });

    this.access.outputs.forEach((output) => {
      this.outputs.push({
        id: output.id,
        name: output.name ?? 'Salida MIDI',
        manufacturer: output.manufacturer ?? 'Genérico',
        state: output.state,
      });
    });
  }

  private handleMidiEvent(evt: MIDIMessageEvent) {
    const data = evt.data;
    if (!data || data.length < 2) return;
    const status = data[0];
    const cmd = status & 0xf0;
    const channel = (status & 0x0f) + 1;
    const data1 = data[1];
    const data2 = data[2] ?? 0;

    let type: 'note' | 'cc' | 'pc' | null = null;
    if (cmd === 0x90 && data2 > 0) type = 'note';
    else if (cmd === 0xb0) type = 'cc';
    else if (cmd === 0xc0) type = 'pc';

    if (!type) return;

    const rawHex = Array.from(data)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' ');

    const msg: IncomingMidiMessage = {
      type,
      channel,
      data1,
      data2,
      rawHex,
      timestamp: Date.now(),
    };

    this.listeners.forEach((fn) => fn(msg));
  }

  public subscribe(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Injects an incoming MIDI message received from native Rust (`midir`) into the unified listener pipeline. */
  public injectIncoming(msg: IncomingMidiMessage) {
    this.listeners.forEach((fn) => fn(msg));
  }

  public sendCue(cue: MidiDmxCue, selectedOutputId?: string | null): boolean {
    if (!this.access) return false;
    const outputs = Array.from(this.access.outputs.values());
    if (outputs.length === 0) return false;

    const target = selectedOutputId
      ? outputs.find((o) => o.id === selectedOutputId) ?? outputs[0]
      : outputs[0];

    const ch = Math.max(0, Math.min(15, cue.channel - 1));
    const p1 = Math.max(0, Math.min(127, cue.param1));
    const p2 = Math.max(0, Math.min(127, cue.param2));

    try {
      if (cue.type === 'MIDI PC') {
        target.send([0xc0 | ch, p1]);
      } else if (cue.type === 'MIDI CC') {
        target.send([0xb0 | ch, p1, p2]);
      } else if (cue.type === 'MIDI Note' || cue.type === 'DMX') {
        target.send([0x90 | ch, p1, p2]);
        window.setTimeout(() => {
          try {
            target.send([0x80 | ch, p1, 0]);
          } catch {
            // ignore disconnect
          }
        }, 120);
      }
      return true;
    } catch {
      return false;
    }
  }
  /**
   * Sends standard ProPresenter MIDI cue messages:
   * - Note 6 (F#-1), vel 1..127 -> Select Playlist Item / Song
   * - Note 7 (G-1),  vel 1..127 -> Trigger Slide Index
   * - Note 0 (C-1),  vel 127    -> Next Slide
   * - Note 1 (C#-1), vel 127    -> Clear Slide Layer
   */
  public sendProPresenterMidi(
    kind: 'playlist' | 'slide' | 'next' | 'clear',
    value = 1,
    selectedOutputId?: string | null
  ): boolean {
    if (!this.access) return false;
    const outputs = Array.from(this.access.outputs.values());
    if (outputs.length === 0) return false;
    const target = selectedOutputId
      ? outputs.find((o) => o.id === selectedOutputId) ?? outputs[0]
      : outputs[0];

    const note =
      kind === 'playlist' ? 6 : kind === 'slide' ? 7 : kind === 'clear' ? 1 : 0;
    const vel = Math.max(1, Math.min(127, Math.round(value)));
    try {
      target.send([0x90, note, vel]);
      window.setTimeout(() => {
        try {
          target.send([0x80, note, 0]);
        } catch {
          // ignore disconnect
        }
      }, 90);
      return true;
    } catch {
      return false;
    }
  }
}

export const PROPRESENTER_MIDI_STANDARD = {
  name: 'ProPresenter MIDI Standard',
  channel: 1,
  playlistSelectNote: 6, // F#-1
  slideSelectNote: 7, // G-1
  nextSlideNote: 0, // C-1
  clearSlideNote: 1, // C#-1
} as const;

export const midiManager = new WebMidiManager();
