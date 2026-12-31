import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Power, RotateCcw, Sliders } from 'lucide-react';
import { ambientPadsEngine } from '../engine/ambientPadsEngine';
import { audioEngine, EngineTickSnapshot } from '../engine/audioEngine';
import {
  applyEqPreset,
  createDefaultEq,
  EQ_PRESETS,
  evaluateBandMagnitudeDb,
} from '../engine/eqPresets';
import { gainToDbString } from '../engine/storage';
import {
  AmbientPadState,
  EqBandConfig,
  EqBandId,
  SixBandEqConfig,
  Song,
  StemTrack,
} from '../types/audio';
import { VuMeter } from './VuMeter';

export type EqTargetId = 'master' | 'pad' | string;

interface ParametricEqViewProps {
  song: Song | null;
  masterEq: SixBandEqConfig;
  masterVolume: number;
  padState: AmbientPadState;
  snapshot: EngineTickSnapshot;
  initialTarget?: EqTargetId;
  onUpdateMasterEq: (eq: SixBandEqConfig) => void;
  onUpdateMasterVolume: (vol: number) => void;
  onUpdatePad: (patch: Partial<AmbientPadState>) => void;
  onUpdateStem: (stemId: string, patch: Partial<StemTrack>) => void;
  onResetClips: () => void;
}

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const DB_RANGE = 12;
const FREQ_TICKS = [30, 60, 100, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_TICKS = [12, 6, 0, -6, -12];

const BAND_NAMES: Record<EqBandId, string> = {
  hpf: 'HPF',
  b1: 'Low',
  b2: 'Low-Mid',
  b3: 'High-Mid',
  b4: 'High',
  lpf: 'LPF',
};

const QUICK_PRESET_NAMES = [
  'Voz Guía',
  'Click Definido',
  'Bombo/Bajo',
  'Acústica',
  'Master Limpio',
];

function freqToNorm(freq: number): number {
  const clamped = Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq));
  return Math.log10(clamped / MIN_FREQ) / Math.log10(MAX_FREQ / MIN_FREQ);
}

function normToFreq(norm: number): number {
  const clamped = Math.max(0, Math.min(1, norm));
  return Math.round(MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, clamped));
}

function formatFreq(freq: number): string {
  if (freq >= 1000) return `${(freq / 1000).toFixed(freq >= 10000 ? 1 : 2)} kHz`;
  return `${Math.round(freq)} Hz`;
}

function formatFreqShort(freq: number): string {
  if (freq >= 1000) return `${(freq / 1000).toFixed(freq >= 10000 ? 0 : 1)}k`;
  return `${Math.round(freq)}`;
}

interface RotaryKnobProps {
  label: string;
  valueLabel: string;
  norm: number; // 0..1
  color: string;
  disabled?: boolean;
  bipolar?: boolean;
  onChangeNorm: (nextNorm: number) => void;
  onReset: () => void;
}

/** Tactile SSL/FabFilter-style SVG rotary hardware knob */
function RotaryKnob({
  label,
  valueLabel,
  norm,
  color,
  disabled = false,
  bipolar = false,
  onChangeNorm,
  onReset,
}: RotaryKnobProps) {
  const dragStateRef = useRef<{ startY: number; startNorm: number } | null>(null);
  const clamped = Math.max(0, Math.min(1, norm));

  const startAngleDeg = -135;
  const endAngleDeg = 135;
  const angleDeg = startAngleDeg + clamped * (endAngleDeg - startAngleDeg);

  const cx = 32;
  const cy = 32;
  const r = 24;

  const polar = (deg: number, radius = r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };

  const arcPath = (a1: number, a2: number) => {
    const p1 = polar(a1);
    const p2 = polar(a2);
    const large = Math.abs(a2 - a1) > 180 ? 1 : 0;
    const sweep = a2 >= a1 ? 1 : 0;
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  };

  const activeStart = bipolar ? 0 : startAngleDeg;
  const activeEnd = angleDeg;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = { startY: e.clientY, startNorm: clamped };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current || disabled) return;
    const dy = dragStateRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 450 : 170;
    const next = Math.max(0, Math.min(1, dragStateRef.current.startNorm + dy / sensitivity));
    onChangeNorm(next);
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.01 : 0.035;
    onChangeNorm(Math.max(0, Math.min(1, clamped + (e.deltaY < 0 ? step : -step))));
  };

  const indicatorInner = polar(angleDeg, 8);
  const indicatorOuter = polar(angleDeg, 18);

  return (
    <div
      className={`flex flex-col items-center select-none ${
        disabled ? 'opacity-40 pointer-events-none' : ''
      }`}
    >
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={onReset}
        title={`${label}: arrastrar arriba/abajo o rueda · doble clic para reiniciar`}
        className="relative w-16 h-16 cursor-ns-resize touch-none"
      >
        <svg viewBox="0 0 64 64" className="w-full h-full overflow-visible">
          {/* Background track arc */}
          <path
            d={arcPath(startAngleDeg, endAngleDeg)}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={3.5}
            strokeLinecap="round"
          />
          {/* Value arc */}
          {Math.abs(activeEnd - activeStart) > 0.5 && (
            <path
              d={arcPath(activeStart, activeEnd)}
              fill="none"
              stroke={color}
              strokeWidth={3.5}
              strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 5px ${color}99)` }}
            />
          )}
          {/* Machined console cap */}
          <circle
            cx={cx}
            cy={cy}
            r={18.5}
            fill="url(#pulsoKnobGrad)"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth={1}
          />
          <circle
            cx={cx}
            cy={cy}
            r={15}
            fill="none"
            stroke="rgba(0,0,0,0.45)"
            strokeWidth={1}
          />
          {/* Needle indicator */}
          <line
            x1={indicatorInner.x}
            y1={indicatorInner.y}
            x2={indicatorOuter.x}
            y2={indicatorOuter.y}
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <defs>
            <radialGradient id="pulsoKnobGrad" cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#353B49" />
              <stop offset="65%" stopColor="#1A1E27" />
              <stop offset="100%" stopColor="#0E1117" />
            </radialGradient>
          </defs>
        </svg>
      </div>
      <span className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#8B93A4] leading-none mt-0.5">
        {label}
      </span>
      <span className="text-[11px] font-mono font-bold tabular-nums text-white leading-tight mt-0.5">
        {valueLabel}
      </span>
    </div>
  );
}

export function ParametricEqView({
  song,
  masterEq,
  masterVolume,
  padState,
  snapshot,
  initialTarget = 'master',
  onUpdateMasterEq,
  onUpdateMasterVolume,
  onUpdatePad,
  onUpdateStem,
  onResetClips,
}: ParametricEqViewProps) {
  const [targetId, setTargetId] = useState<EqTargetId>(initialTarget);
  const [selectedBandId, setSelectedBandId] = useState<EqBandId>('b2');
  const [hoveredBandId, setHoveredBandId] = useState<EqBandId | null>(null);
  const [rtaEnabled, setRtaEnabled] = useState(true);
  const [holdRta, setHoldRta] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingBandRef = useRef<EqBandId | null>(null);
  const rtaDataRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(128)));
  const rtaHoldRef = useRef<Float32Array>(new Float32Array(128));

  useEffect(() => {
    setTargetId(initialTarget);
  }, [initialTarget]);

  const stems = song?.stems ?? [];
  const selectedStem = useMemo(
    () =>
      targetId !== 'master' && targetId !== 'pad'
        ? stems.find((s) => s.id === targetId) ?? null
        : null,
    [stems, targetId]
  );

  useEffect(() => {
    if (targetId !== 'master' && targetId !== 'pad' && !selectedStem) {
      setTargetId('master');
    }
  }, [targetId, selectedStem]);

  const activeEq: SixBandEqConfig = useMemo(() => {
    if (targetId === 'master') return masterEq;
    if (targetId === 'pad') return padState.eq ?? createDefaultEq();
    return selectedStem?.eq ?? createDefaultEq();
  }, [targetId, masterEq, padState.eq, selectedStem]);

  const selectedBand: EqBandConfig = useMemo(
    () => activeEq.bands.find((b) => b.id === selectedBandId) ?? activeEq.bands[2],
    [activeEq, selectedBandId]
  );

  const commitEq = useCallback(
    (next: SixBandEqConfig) => {
      if (targetId === 'master') {
        onUpdateMasterEq(next);
        audioEngine.setMasterEq(next);
      } else if (targetId === 'pad') {
        onUpdatePad({ eq: next });
        ambientPadsEngine.setEq(next);
      } else if (selectedStem) {
        onUpdateStem(selectedStem.id, { eq: next });
        audioEngine.setStemEq(selectedStem.id, next);
      }
    },
    [targetId, selectedStem, onUpdateMasterEq, onUpdatePad, onUpdateStem]
  );

  const updateBand = useCallback(
    (bandId: EqBandId, patch: Partial<EqBandConfig>) => {
      const next: SixBandEqConfig = {
        ...activeEq,
        presetName: 'Personalizado',
        bands: activeEq.bands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)),
      };
      commitEq(next);
    },
    [activeEq, commitEq]
  );

  const activeLabel =
    targetId === 'master'
      ? 'MASTER MIX'
      : targetId === 'pad'
        ? `PAD (${padState.key})`
        : selectedStem?.name ?? 'CANAL';

  const activeColor =
    targetId === 'master'
      ? '#F59E0B'
      : targetId === 'pad'
        ? '#10B981'
        : selectedStem?.customColor ?? selectedStem?.color ?? '#38BDF8';

  const activeVolume =
    targetId === 'master'
      ? Number.isFinite(masterVolume)
        ? masterVolume
        : 1.0
      : targetId === 'pad'
        ? padState.volume
        : selectedStem?.volume ?? 0.85;

  const activeMuted =
    targetId === 'master'
      ? false
      : targetId === 'pad'
        ? Boolean(padState.muted)
        : Boolean(selectedStem?.muted);

  const activeSolo =
    targetId === 'master'
      ? false
      : targetId === 'pad'
        ? Boolean(padState.solo)
        : Boolean(selectedStem?.solo);

  const activeMeter =
    targetId === 'master'
      ? snapshot.masterMeter
      : targetId === 'pad'
        ? {
            rms: padState.enabled ? padState.volume * 0.45 : 0,
            peak: padState.enabled ? padState.volume * 0.65 : 0,
            peakHold: padState.enabled ? padState.volume * 0.7 : 0,
            clipped: false,
          }
        : selectedStem
          ? snapshot.meters[selectedStem.id] ?? { rms: 0, peak: 0, peakHold: 0, clipped: false }
          : snapshot.masterMeter;

  // Render FabFilter Pro-Q / SSL-style EQ plot + live FFT filled spectrum + glowing master curve
  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(240, Math.floor(rect.height));
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      const padL = 42;
      const padR = 16;
      const padT = 18;
      const padB = 26;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const midY = padT + plotH / 2;

      const xOf = (f: number) => padL + freqToNorm(f) * plotW;
      const yOf = (db: number) =>
        midY - (Math.max(-DB_RANGE, Math.min(DB_RANGE, db)) / DB_RANGE) * (plotH / 2);

      // Deep matte studio canvas background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#090C11');
      bgGrad.addColorStop(0.5, '#0C1016');
      bgGrad.addColorStop(1, '#080A0E');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Fine subtle horizontal sub-grid (±3, ±9 dB)
      ctx.strokeStyle = 'rgba(255,255,255,0.025)';
      ctx.lineWidth = 1;
      for (const db of [9, 3, -3, -9]) {
        const y = yOf(db);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      }

      // Logarithmic vertical frequency grid: 30, 60, 100, 250, 500, 1k, 2k, 4k, 8k, 16k
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const f of FREQ_TICKS) {
        const x = xOf(f);
        ctx.strokeStyle = 'rgba(255,255,255,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();

        ctx.fillStyle = '#7E8799';
        ctx.fillText(formatFreqShort(f), x, padT + plotH + 7);
      }

      // Major horizontal dB grid: +12, +6, 0, -6, -12
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const db of DB_TICKS) {
        const y = yOf(db);
        ctx.strokeStyle = db === 0 ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.07)';
        ctx.lineWidth = db === 0 ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = db === 0 ? '#E5E7EB' : '#7E8799';
        ctx.fillText(db > 0 ? `+${db}` : String(db), padL - 7, y);
      }

      // Clip inside plot area for FFT spectrum & curves
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      // 1. Live FFT Spectrum Analyzer (smooth translucent filled curve behind EQ curves)
      if (rtaEnabled) {
        const buf = rtaDataRef.current;
        let hasLive = false;
        if (targetId === 'master') {
          hasLive = audioEngine.getRtaData('master', buf);
        } else if (targetId === 'pad') {
          hasLive = false;
        } else {
          hasLive = audioEngine.getRtaData(targetId, buf);
        }

        // Smooth ambient fallback floor when idle so analyzer looks alive when playing
        const liveEnergy = hasLive
          ? buf.reduce((acc, v) => acc + v, 0) / Math.max(1, buf.length)
          : 0;
        const ptsCount = 96;
        const specPoints: { x: number; y: number }[] = [];
        const holdPoints: { x: number; y: number }[] = [];
        const nowSec = performance.now() / 1000;

        for (let i = 0; i <= ptsCount; i++) {
          const norm = i / ptsCount;
          const freq = normToFreq(norm);
          const x = padL + norm * plotW;

          let mag = 0;
          if (hasLive && liveEnergy > 1) {
            const bin = Math.min(buf.length - 1, Math.max(1, Math.floor(Math.pow(norm, 1.55) * buf.length)));
            mag = (buf[bin] ?? 0) / 255;
          } else if (snapshot.isPlaying || (targetId === 'pad' && padState.enabled)) {
            // Musical pink-tilt spectrum estimate tied to live meter level
            const meterRef = Math.max(0.05, activeMeter.peak || 0.25);
            const tilt = Math.max(0.15, 1.0 - norm * 0.65);
            const ripple =
              0.72 +
              0.18 * Math.sin(nowSec * 6.5 + norm * 14) +
              0.1 * Math.cos(nowSec * 11 + Math.log10(freq) * 5);
            mag = Math.min(0.95, meterRef * tilt * ripple);
          } else {
            mag = 0.02;
          }

          if (mag > rtaHoldRef.current[i]) {
            rtaHoldRef.current[i] = mag;
          } else if (!holdRta) {
            rtaHoldRef.current[i] *= 0.965;
          }

          const y = padT + plotH - mag * plotH * 0.88;
          const yHold = padT + plotH - rtaHoldRef.current[i] * plotH * 0.88;
          specPoints.push({ x, y });
          holdPoints.push({ x, y: yHold });
        }

        const specGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        specGrad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
        specGrad.addColorStop(0.55, 'rgba(14, 165, 233, 0.14)');
        specGrad.addColorStop(1, 'rgba(14, 165, 233, 0.02)');

        ctx.beginPath();
        ctx.moveTo(padL, padT + plotH);
        for (const p of specPoints) ctx.lineTo(p.x, p.y);
        ctx.lineTo(padL + plotW, padT + plotH);
        ctx.closePath();
        ctx.fillStyle = specGrad;
        ctx.fill();

        // Crisp spectrum crest line
        ctx.beginPath();
        specPoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Optional Peak-Hold trace
        if (holdRta) {
          ctx.beginPath();
          holdPoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // 2. Individual color-coded per-band curves (all active bands)
      const samples = 240;
      if (!activeEq.bypass) {
        for (const band of activeEq.bands) {
          if (!band.enabled) continue;
          const isSel = band.id === selectedBandId;
          const isHov = band.id === hoveredBandId;
          const pts: { x: number; y: number }[] = [];
          let hasDeviation = false;

          for (let i = 0; i <= samples; i++) {
            const norm = i / samples;
            const f = normToFreq(norm);
            const db = evaluateBandMagnitudeDb(band, f);
            if (Math.abs(db) > 0.1) hasDeviation = true;
            pts.push({ x: padL + norm * plotW, y: yOf(db) });
          }

          if (!hasDeviation && !isSel) continue;

          // Subtle translucent fill from 0 dB line
          ctx.beginPath();
          ctx.moveTo(pts[0].x, midY);
          for (const p of pts) ctx.lineTo(p.x, p.y);
          ctx.lineTo(pts[pts.length - 1].x, midY);
          ctx.closePath();
          ctx.fillStyle = `${band.color}${isSel ? '2E' : isHov ? '22' : '12'}`;
          ctx.fill();

          // Individual band contour stroke
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.strokeStyle = `${band.color}${isSel ? 'EE' : isHov ? 'CC' : '77'}`;
          ctx.lineWidth = isSel ? 1.8 : 1.1;
          ctx.stroke();
        }
      }

      // 3. Combined glowing Master EQ Response Curve
      const combinedPts: { x: number; y: number }[] = [];
      for (let i = 0; i <= samples; i++) {
        const norm = i / samples;
        const f = normToFreq(norm);
        const totalDb = activeEq.bypass
          ? 0
          : activeEq.bands.reduce((acc, b) => acc + evaluateBandMagnitudeDb(b, f), 0);
        combinedPts.push({ x: padL + norm * plotW, y: yOf(totalDb) });
      }

      // Translucent fill beneath combined curve relative to 0 dB
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      for (const p of combinedPts) ctx.lineTo(p.x, p.y);
      ctx.lineTo(padL + plotW, midY);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      fillGrad.addColorStop(0, activeEq.bypass ? 'rgba(148,163,184,0.08)' : 'rgba(248, 250, 252, 0.16)');
      fillGrad.addColorStop(0.5, 'rgba(248, 250, 252, 0.03)');
      fillGrad.addColorStop(1, activeEq.bypass ? 'rgba(148,163,184,0.08)' : 'rgba(248, 250, 252, 0.16)');
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // Soft outer glow + crisp center white stroke
      ctx.save();
      if (!activeEq.bypass) {
        ctx.shadowColor = 'rgba(255, 255, 255, 0.65)';
        ctx.shadowBlur = 10;
      }
      ctx.beginPath();
      combinedPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = activeEq.bypass ? 'rgba(148, 163, 184, 0.45)' : '#FFFFFF';
      ctx.lineWidth = activeEq.bypass ? 1.5 : 2.3;
      ctx.stroke();
      ctx.restore();

      ctx.restore(); // end plot clip

      // 4. Crisp border around plot area
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, padT, plotW, plotH);

      // 5. Draggable color-coded control nodes (X = Freq, Y = Gain, Wheel = Q)
      for (const band of activeEq.bands) {
        const isSel = band.id === selectedBandId;
        const isHov = band.id === hoveredBandId;
        const nx = xOf(band.freq);
        const ny = band.type === 'peaking' ? yOf(band.gain) : midY;
        const nodeR = isSel ? 13 : isHov ? 12 : 10.5;

        // Halo
        ctx.beginPath();
        ctx.arc(nx, ny, nodeR + (isSel ? 5 : 3), 0, Math.PI * 2);
        ctx.fillStyle = band.enabled && !activeEq.bypass ? `${band.color}${isSel ? '44' : '24'}` : 'rgba(100,116,139,0.16)';
        ctx.fill();

        // Main node circle
        ctx.beginPath();
        ctx.arc(nx, ny, nodeR, 0, Math.PI * 2);
        ctx.fillStyle = band.enabled && !activeEq.bypass ? band.color : '#334155';
        ctx.fill();
        ctx.lineWidth = isSel ? 2.2 : 1.4;
        ctx.strokeStyle = isSel ? '#FFFFFF' : 'rgba(9,12,17,0.85)';
        ctx.stroke();

        // Node label
        ctx.font = 'bold 9px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#090A0D';
        ctx.fillText(band.id === 'hpf' ? 'H' : band.id === 'lpf' ? 'L' : band.label, nx, ny + 0.5);

        // Floating tooltip pill for selected or hovered node
        if (isSel || isHov) {
          const tip =
            band.type === 'peaking'
              ? `${BAND_NAMES[band.id]} · ${formatFreq(band.freq)} · ${band.gain >= 0 ? '+' : ''}${band.gain.toFixed(1)} dB · Q ${band.q.toFixed(2)}`
              : `${BAND_NAMES[band.id]} · ${formatFreq(band.freq)} · Q ${band.q.toFixed(2)}`;
          ctx.font = 'bold 10px JetBrains Mono, monospace';
          const tw = ctx.measureText(tip).width + 14;
          const tx = Math.max(padL + 4, Math.min(padL + plotW - tw - 4, nx - tw / 2));
          const ty = ny > padT + 46 ? ny - nodeR - 26 : ny + nodeR + 8;

          ctx.fillStyle = 'rgba(10, 14, 20, 0.92)';
          ctx.strokeStyle = `${band.color}AA`;
          ctx.lineWidth = 1;
          ctx.fillRect(tx, ty, tw, 19);
          ctx.strokeRect(tx, ty, tw, 19);

          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#F8FAFC';
          ctx.fillText(tip, tx + 7, ty + 9.5);
        }
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeEq, selectedBandId, hoveredBandId, rtaEnabled, holdRta, targetId, snapshot.isPlaying, padState.enabled, activeMeter.peak]);

  // Pointer hit-test & drag on canvas (X=Freq, Y=Gain, Wheel=Q)
  const hitTestBand = (clientX: number, clientY: number): EqBandId | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = rect.width - padL - padR;
    const plotH = rect.height - padT - padB;
    const midY = padT + plotH / 2;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    let closest: EqBandId | null = null;
    let bestDist = 20;
    for (const band of activeEq.bands) {
      const bx = padL + freqToNorm(band.freq) * plotW;
      const by = band.type === 'peaking' ? midY - (Math.max(-DB_RANGE, Math.min(DB_RANGE, band.gain)) / DB_RANGE) * (plotH / 2) : midY;
      const d = Math.hypot(x - bx, y - by);
      if (d < bestDist) {
        bestDist = d;
        closest = band.id;
      }
    }
    return closest;
  };

  const applyCanvasDrag = (bandId: EqBandId, clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = rect.width - padL - padR;
    const plotH = rect.height - padT - padB;
    const midY = padT + plotH / 2;

    const normX = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, plotW)));
    const nextFreq = normToFreq(normX);
    const band = activeEq.bands.find((b) => b.id === bandId);
    if (!band) return;

    if (band.type === 'peaking') {
      const rawDb = ((midY - (clientY - rect.top)) / Math.max(1, plotH / 2)) * DB_RANGE;
      const nextGain = Math.max(-DB_RANGE, Math.min(DB_RANGE, Math.round(rawDb * 10) / 10));
      updateBand(bandId, { freq: nextFreq, gain: nextGain, enabled: true });
    } else {
      updateBand(bandId, { freq: nextFreq, enabled: true });
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const hit = hitTestBand(e.clientX, e.clientY);
    if (!hit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedBandId(hit);
    draggingBandRef.current = hit;
    applyCanvasDrag(hit, e.clientX, e.clientY);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingBandRef.current) {
      applyCanvasDrag(draggingBandRef.current, e.clientX, e.clientY);
      return;
    }
    setHoveredBandId(hitTestBand(e.clientX, e.clientY));
  };

  const handleCanvasPointerUp = () => {
    draggingBandRef.current = null;
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = hitTestBand(e.clientX, e.clientY);
    if (!hit) return;
    const band = activeEq.bands.find((b) => b.id === hit);
    if (!band) return;
    if (band.type === 'peaking') {
      updateBand(hit, { gain: 0, q: 1.0 });
    } else {
      updateBand(hit, { freq: band.type === 'highpass' ? 24 : 20000 });
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const target = hitTestBand(e.clientX, e.clientY) ?? selectedBandId;
    const band = activeEq.bands.find((b) => b.id === target);
    if (!band) return;
    e.preventDefault();
    setSelectedBandId(target);
    const delta = e.deltaY < 0 ? 0.18 : -0.18;
    const nextQ = Math.max(0.3, Math.min(12, Number((band.q + delta).toFixed(2))));
    updateBand(target, { q: nextQ });
  };

  const handleResetEq = () => {
    commitEq(createDefaultEq());
  };

  const handleVolumeChange = (val: number) => {
    const safe = Number.isFinite(val) ? Math.max(0, Math.min(1.25, val)) : 1.0;
    if (targetId === 'master') onUpdateMasterVolume(safe);
    else if (targetId === 'pad') onUpdatePad({ volume: Math.min(1, safe) });
    else if (selectedStem) onUpdateStem(selectedStem.id, { volume: safe });
  };

  const handleToggleMute = () => {
    if (targetId === 'pad') onUpdatePad({ muted: !padState.muted });
    else if (selectedStem) onUpdateStem(selectedStem.id, { muted: !selectedStem.muted });
  };

  const handleToggleSolo = () => {
    if (targetId === 'pad') onUpdatePad({ solo: !padState.solo });
    else if (selectedStem) onUpdateStem(selectedStem.id, { solo: !selectedStem.solo });
  };

  return (
    <div className="h-full flex flex-col gap-2 min-h-0 bg-[#0A0D12] border border-white/[0.1] p-2.5 overflow-hidden">
      {/* 1. Top Console Header: Target Selector + Quick Presets + Global Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#090A0D]"
            style={{ backgroundColor: activeColor }}
          >
            <Sliders className="w-3 h-3" />
            {activeLabel}
          </span>

          {/* Channel Quick Selector Pills */}
          <div className="flex items-center gap-1 overflow-x-auto max-w-[360px]">
            <button
              type="button"
              onClick={() => setTargetId('master')}
              className={`px-2 py-1 text-[9.5px] font-bold uppercase border cursor-pointer shrink-0 transition-colors ${
                targetId === 'master'
                  ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                  : 'bg-[#12161E] border-white/[0.08] text-[#8B93A4] hover:text-white'
              }`}
            >
              Master
            </button>
            <button
              type="button"
              onClick={() => setTargetId('pad')}
              className={`px-2 py-1 text-[9.5px] font-bold uppercase border cursor-pointer shrink-0 transition-colors ${
                targetId === 'pad'
                  ? 'bg-emerald-400/20 border-emerald-400 text-emerald-200'
                  : 'bg-[#12161E] border-white/[0.08] text-[#8B93A4] hover:text-white'
              }`}
            >
              Pad
            </button>
            {stems.slice(0, 8).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setTargetId(st.id)}
                className={`px-2 py-1 text-[9.5px] font-bold uppercase border cursor-pointer shrink-0 transition-colors ${
                  targetId === st.id
                    ? 'bg-cyan-400/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#12161E] border-white/[0.08] text-[#8B93A4] hover:text-white'
                }`}
              >
                {st.name}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Presets + RTA / Hold / Bypass / Reset */}
        <div className="flex items-center gap-1 flex-wrap">
          {QUICK_PRESET_NAMES.map((presetName) => {
            const preset = EQ_PRESETS.find((p) => p.name === presetName);
            if (!preset) return null;
            const isActivePreset = activeEq.presetName === preset.name;
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => commitEq(applyEqPreset(preset, activeEq))}
                className={`px-2 py-1 text-[9.5px] font-bold border cursor-pointer transition-colors ${
                  isActivePreset
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                    : 'bg-[#11151C] border-white/[0.1] text-[#B0B7C6] hover:text-white hover:border-white/[0.25]'
                }`}
              >
                {preset.name}
              </button>
            );
          })}

          <div className="w-px h-5 bg-white/[0.1] mx-1" />

          <button
            type="button"
            onClick={() => setRtaEnabled((v) => !v)}
            className={`px-2 py-1 text-[9.5px] font-extrabold border cursor-pointer ${
              rtaEnabled
                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                : 'bg-[#11151C] border-white/[0.1] text-[#8B93A4]'
            }`}
          >
            RTA
          </button>
          <button
            type="button"
            onClick={() => {
              if (holdRta) rtaHoldRef.current.fill(0);
              setHoldRta((v) => !v);
            }}
            className={`px-2 py-1 text-[9.5px] font-extrabold border cursor-pointer ${
              holdRta
                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                : 'bg-[#11151C] border-white/[0.1] text-[#8B93A4]'
            }`}
          >
            HOLD
          </button>
          <button
            type="button"
            onClick={() => commitEq({ ...activeEq, bypass: !activeEq.bypass })}
            className={`px-2 py-1 text-[9.5px] font-extrabold border cursor-pointer ${
              activeEq.bypass
                ? 'bg-rose-500/30 border-rose-400 text-rose-100'
                : 'bg-[#11151C] border-white/[0.1] text-[#8B93A4] hover:text-white'
            }`}
          >
            BYPASS
          </button>
          <button
            type="button"
            onClick={handleResetEq}
            className="inline-flex items-center gap-1 px-2 py-1 text-[9.5px] font-bold bg-[#11151C] border border-white/[0.1] text-[#8B93A4] hover:text-white cursor-pointer"
            title="Reiniciar curvas a 0 dB"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 2. Main Spectrum Plot + Compact Side Channel Strip */}
      <div className="flex-1 min-h-0 flex gap-2">
        <div className="flex-1 min-w-0 min-h-[240px] relative border border-white/[0.1] bg-[#080A0E]">
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            onPointerLeave={() => {
              draggingBandRef.current = null;
              setHoveredBandId(null);
            }}
            onDoubleClick={handleCanvasDoubleClick}
            onWheel={handleCanvasWheel}
            className="block w-full h-full cursor-crosshair touch-none"
          />
          <div className="pointer-events-none absolute top-1.5 right-3 text-[9px] font-mono uppercase tracking-wider text-[#64748B]">
            Arrastra nodos · Rueda ajusta Q · Doble clic reinicia
          </div>
        </div>

        {/* Right Side Hardware Output Meter & Level Strip */}
        <div className="w-[82px] shrink-0 bg-[#10141B] border border-white/[0.08] p-2 flex flex-col items-center justify-between gap-2">
          <div className="text-[9px] font-extrabold uppercase tracking-wider text-[#8B93A4] truncate w-full text-center">
            {targetId === 'master' ? 'OUT' : 'CH'}
          </div>
          <div className="flex items-center justify-center gap-2 flex-1 min-h-0 w-full">
            <VuMeter
              orientation="vertical"
              styleMode="led-segmented"
              reading={activeMeter}
              dualChannel
              onResetClip={onResetClips}
              heightClass="h-full max-h-[220px]"
              className="w-5"
            />
            <div className="relative h-full max-h-[220px] w-5 flex items-center justify-center">
              <input
                type="range"
                min={0}
                max={1.25}
                step={0.01}
                value={Math.max(0, Math.min(1.25, activeVolume))}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                style={{
                  writingMode: 'vertical-lr',
                  direction: 'rtl',
                }}
                aria-label="Nivel de canal"
                className="h-full w-4 accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>
          <div className="text-[10px] font-mono font-bold tabular-nums text-white">
            {gainToDbString(activeMuted ? 0 : activeVolume)}
          </div>
          {targetId !== 'master' && (
            <div className="flex gap-1 w-full">
              <button
                type="button"
                onClick={handleToggleMute}
                className={`flex-1 py-1 text-[9px] font-extrabold border cursor-pointer ${
                  activeMuted
                    ? 'bg-rose-500 border-rose-400 text-white'
                    : 'bg-[#0A0D12] border-white/[0.1] text-[#8B93A4]'
                }`}
              >
                M
              </button>
              <button
                type="button"
                onClick={handleToggleSolo}
                className={`flex-1 py-1 text-[9px] font-extrabold border cursor-pointer ${
                  activeSolo
                    ? 'bg-amber-400 border-amber-300 text-[#090A0D]'
                    : 'bg-[#0A0D12] border-white/[0.1] text-[#8B93A4]'
                }`}
              >
                S
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3. Bottom Hardware Console Deck: Band Tabs + Rotary Knobs (FREQ, GAIN, Q) + TYPE + BYPASS */}
      <div className="shrink-0 bg-[#10141C] border border-white/[0.1] px-3 py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Band Selector Strip */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {activeEq.bands.map((band) => {
            const isSel = band.id === selectedBandId;
            return (
              <button
                key={band.id}
                type="button"
                onClick={() => setSelectedBandId(band.id)}
                className={`px-2.5 py-2 border flex flex-col items-start min-w-[72px] cursor-pointer transition-all ${
                  isSel
                    ? 'bg-[#191F2C] border-white/60 shadow-inner'
                    : 'bg-[#0B0E14] border-white/[0.08] hover:border-white/[0.22]'
                } ${!band.enabled ? 'opacity-45' : ''}`}
              >
                <div className="flex items-center gap-1.5 w-full justify-between">
                  <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-white">
                    {BAND_NAMES[band.id]}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: band.enabled ? band.color : '#475569' }}
                  />
                </div>
                <span className="text-[9.5px] font-mono text-[#9CA3AF] mt-0.5 tabular-nums">
                  {formatFreqShort(band.freq)} ·{' '}
                  {band.type === 'peaking'
                    ? `${band.gain >= 0 ? '+' : ''}${band.gain.toFixed(1)}`
                    : `Q${band.q.toFixed(1)}`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Center Hardware Rotary Knobs */}
        <div className="flex items-center gap-5 px-4 py-1 bg-[#090C11] border border-white/[0.08]">
          <RotaryKnob
            label="FREQ"
            valueLabel={formatFreq(selectedBand.freq)}
            norm={freqToNorm(selectedBand.freq)}
            color={selectedBand.color}
            onChangeNorm={(n) => updateBand(selectedBand.id, { freq: normToFreq(n), enabled: true })}
            onReset={() =>
              updateBand(selectedBand.id, {
                freq:
                  selectedBand.id === 'hpf'
                    ? 65
                    : selectedBand.id === 'lpf'
                      ? 18500
                      : 1000,
              })
            }
          />
          <RotaryKnob
            label="GAIN"
            valueLabel={
              selectedBand.type === 'peaking'
                ? `${selectedBand.gain >= 0 ? '+' : ''}${selectedBand.gain.toFixed(1)} dB`
                : '0.0 dB'
            }
            norm={(selectedBand.gain + DB_RANGE) / (DB_RANGE * 2)}
            color={selectedBand.color}
            bipolar
            disabled={selectedBand.type !== 'peaking'}
            onChangeNorm={(n) => {
              const db = Math.round((n * DB_RANGE * 2 - DB_RANGE) * 10) / 10;
              updateBand(selectedBand.id, { gain: db, enabled: true });
            }}
            onReset={() => updateBand(selectedBand.id, { gain: 0 })}
          />
          <RotaryKnob
            label="Q"
            valueLabel={selectedBand.q.toFixed(2)}
            norm={(selectedBand.q - 0.3) / (12 - 0.3)}
            color={selectedBand.color}
            onChangeNorm={(n) => {
              const q = Number((0.3 + n * (12 - 0.3)).toFixed(2));
              updateBand(selectedBand.id, { q, enabled: true });
            }}
            onReset={() =>
              updateBand(selectedBand.id, {
                q: selectedBand.type === 'peaking' ? 1.0 : 0.71,
              })
            }
          />
        </div>

        {/* Right: Band Type Selector + Per-Band Bypass */}
        <div className="flex items-center gap-2.5">
          <div className="flex flex-col gap-1">
            <span className="text-[8.5px] font-extrabold uppercase tracking-[0.14em] text-[#8B93A4]">
              TYPE
            </span>
            <select
              value={selectedBand.type}
              onChange={(e) => {
                const nextType = e.target.value as EqBandConfig['type'];
                updateBand(selectedBand.id, {
                  type: nextType,
                  gain: nextType === 'peaking' ? selectedBand.gain : 0,
                  q: nextType === 'peaking' ? 1.0 : 0.71,
                });
              }}
              className="h-8 px-2.5 bg-[#090C11] border border-white/[0.14] text-[10.5px] font-bold uppercase text-white focus:outline-none focus:border-cyan-400 cursor-pointer"
            >
              <option value="highpass" className="bg-[#0E1219]">HPF (Pasa-altos)</option>
              <option value="peaking" className="bg-[#0E1219]">Bell (Paramétrico)</option>
              <option value="lowpass" className="bg-[#0E1219]">LPF (Pasa-bajos)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => updateBand(selectedBand.id, { enabled: !selectedBand.enabled })}
            className={`mt-3.5 h-8 px-3 border inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase cursor-pointer transition-colors ${
              selectedBand.enabled
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#090C11] border-white/[0.12] text-[#8B93A4]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {selectedBand.enabled ? 'ON' : 'BYPASS'}
          </button>
        </div>
      </div>
    </div>
  );
}
