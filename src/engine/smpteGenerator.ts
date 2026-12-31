import { SmpteConfig } from '../types/audio';

export function formatSmpteTimecode(
  config: SmpteConfig,
  elapsedSeconds: number
): string {
  const nominalFps = config.fps === 29.97 ? 30 : config.fps;
  const baseSeconds =
    config.startHour * 3600 + config.startMinute * 60 + config.startSecond;
  const totalSec = Math.max(0, baseSeconds + elapsedSeconds);

  const hh = Math.floor(totalSec / 3600) % 24;
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = Math.floor(totalSec % 60);
  const ff = Math.floor((totalSec % 1) * nominalFps);

  const sep = config.fps === 29.97 ? ';' : ':';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}${sep}${String(ff).padStart(2, '0')}`;
}

/**
 * Generates real SMPTE Linear Timecode (LTC) audio waveform via Web Audio API
 * bi-phase mark encoding on an auxiliary buffer for lighting / ProPresenter sync.
 */
class SmpteLtcGenerator {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private running = false;

  private encodeLtcFrameBits(hh: number, mm: number, ss: number, ff: number): number[] {
    const bits = new Array<number>(80).fill(0);
    const writeBcd = (val: number, startIdx: number, len: number) => {
      for (let i = 0; i < len; i++) bits[startIdx + i] = (val >> i) & 1;
    };

    writeBcd(ff % 10, 0, 4);
    writeBcd(Math.floor(ff / 10), 8, 2);
    writeBcd(ss % 10, 16, 4);
    writeBcd(Math.floor(ss / 10), 24, 3);
    writeBcd(mm % 10, 32, 4);
    writeBcd(Math.floor(mm / 10), 40, 3);
    writeBcd(hh % 10, 48, 4);
    writeBcd(Math.floor(hh / 10), 56, 2);

    // Sync word (bits 64..79): 0011 1111 1111 1101
    const syncWord = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1];
    syncWord.forEach((b, i) => {
      bits[64 + i] = b;
    });
    return bits;
  }

  public start(config: SmpteConfig, elapsedSeconds: number) {
    if (!config.enabled) {
      this.stop();
      return;
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.stop();

    const sr = this.ctx.sampleRate;
    const nominalFps = config.fps === 29.97 ? 30 : config.fps;
    const secondsToBuild = 1; // seamless looping 1s LTC burst
    const totalSamples = Math.floor(sr * secondsToBuild);
    const buf = this.ctx.createBuffer(1, totalSamples, sr);
    const data = buf.getChannelData(0);

    const bitsPerSec = 80 * nominalFps;
    const samplesPerBit = sr / bitsPerSec;
    const baseSec =
      config.startHour * 3600 + config.startMinute * 60 + config.startSecond + elapsedSeconds;

    let phase = 1;
    let writeIdx = 0;

    for (let f = 0; f < nominalFps; f++) {
      const sec = Math.floor(baseSec + f / nominalFps);
      const hh = Math.floor(sec / 3600) % 24;
      const mm = Math.floor((sec % 3600) / 60);
      const ss = sec % 60;
      const bits = this.encodeLtcFrameBits(hh, mm, ss, f);

      for (const bit of bits) {
        const endIdx = Math.min(totalSamples, Math.floor(writeIdx + samplesPerBit));
        const midIdx = Math.floor(writeIdx + samplesPerBit / 2);
        phase = -phase; // always transition at bit start
        for (let s = Math.floor(writeIdx); s < endIdx; s++) {
          if (bit === 1 && s === midIdx) {
            phase = -phase; // mid-bit transition for '1'
          }
          data[s] = phase * 0.6;
        }
        writeIdx += samplesPerBit;
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.gain!);
    this.gain!.gain.setTargetAtTime(Math.min(0.6, config.volume * 0.25), this.ctx.currentTime, 0.05);
    src.start();
    this.source = src;
    this.running = true;
  }

  public setVolume(vol: number) {
    if (this.ctx && this.gain) {
      this.gain.gain.setTargetAtTime(Math.min(0.6, vol * 0.25), this.ctx.currentTime, 0.05);
    }
  }

  public stop() {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // already stopped
      }
      this.source = null;
    }
    this.running = false;
  }

  public isRunning(): boolean {
    return this.running;
  }
}

export const smpteGenerator = new SmpteLtcGenerator();
