import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Repeat, Repeat1, Zap } from 'lucide-react';
import { generateStemWaveformPeaks } from '../engine/audioEngine';
import {
  DEFAULT_SECTION_COLOR_RULES,
  getContrastTextColor,
  resolveSectionColor,
} from '../data/sectionColors';
import {
  AppMode,
  LoopMode,
  MidiActionId,
  MidiMapping,
  SectionColorRule,
  Song,
  WaveformMode,
  WaveformVisualStyle,
} from '../types/audio';

interface WaveformTimelineProps {
  song: Song;
  appMode: AppMode;
  currentBar: number;
  activeSectionId: string | null;
  pendingJumpSectionId: string | null;
  loopSectionId: string | null;
  loopMode: LoopMode;
  waveformMode: WaveformMode;
  visualStyle?: WaveformVisualStyle;
  colorBySection?: boolean;
  sectionColorRules?: SectionColorRule[];
  customPeaks: Record<string, number[]>;
  zoomLevel?: number;
  disabled?: boolean;
  onSeekBar: (bar: number) => void;
  onClickSection: (sectionId: string) => void;
  onCycleLoopSection: (sectionId: string) => void;
  onReorderSections: (fromIndex: number, toIndex: number) => void;
  onResizeSectionBoundary?: (sectionIndex: number, newStartBar: number) => void;
  onRenameSection?: (sectionId: string, newLabel: string, newShortLabel: string, newColor: string) => void;
  onChangeTrim: (startBar: number, endBar: number) => void;
  onChangeZoomLevel?: (nextZoom: number) => void;
  onOpenCustomCues?: () => void;
  onFireMasterCue?: (sectionId: string) => void;
  midiLearnMode?: boolean;
  learningAction?: MidiActionId | null;
  midiMappings?: MidiMapping[];
  onSelectMidiLearnAction?: (action: MidiActionId) => void;
  ecoMode?: boolean;
}

const QUICK_SECTION_LABELS: { label: string; shortLabel: string }[] = [
  { label: 'INTRO', shortLabel: 'INT' },
  { label: 'VERSO 1', shortLabel: 'V1' },
  { label: 'VERSO 2', shortLabel: 'V2' },
  { label: 'PRE-CORO', shortLabel: 'PC' },
  { label: 'CORO 1', shortLabel: 'C1' },
  { label: 'CORO 2', shortLabel: 'C2' },
  { label: 'PUENTE', shortLabel: 'PTE' },
  { label: 'INTERLUDIO', shortLabel: 'IL' },
  { label: 'INSTRUMENTAL', shortLabel: 'INS' },
  { label: 'SOLO', shortLabel: 'SOL' },
  { label: 'FINAL', shortLabel: 'FIN' },
];

export function WaveformTimeline({
  song,
  appMode,
  currentBar,
  activeSectionId,
  pendingJumpSectionId,
  loopSectionId,
  loopMode,
  waveformMode,
  visualStyle = 'daw-solid',
  colorBySection = true,
  sectionColorRules,
  customPeaks,
  zoomLevel,
  disabled = false,
  onSeekBar,
  onClickSection,
  onCycleLoopSection,
  onReorderSections,
  onResizeSectionBoundary,
  onRenameSection,
  onChangeTrim,
  onChangeZoomLevel,
  onOpenCustomCues,
  onFireMasterCue,
  midiLearnMode = false,
  learningAction = null,
  midiMappings,
  onSelectMidiLearnAction,
  ecoMode = false,
}: WaveformTimelineProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [trimDragging, setTrimDragging] = useState<'start' | 'end' | null>(null);
  const [dividerDragIdx, setDividerDragIdx] = useState<number | null>(null);
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [renameAnchorPct, setRenameAnchorPct] = useState<number>(50);
  const [customRenameValue, setCustomRenameValue] = useState<string>('');

  const applyMarkerRename = (sectionId: string, rawLabel: string, explicitShort?: string) => {
    const clean = rawLabel.trim().toUpperCase();
    if (!clean || !onRenameSection) return;
    const activeRules =
      sectionColorRules && sectionColorRules.length > 0
        ? sectionColorRules
        : DEFAULT_SECTION_COLOR_RULES;
    const matchedQuick = QUICK_SECTION_LABELS.find((q) => q.label === clean);
    const shortLabel =
      explicitShort ??
      matchedQuick?.shortLabel ??
      (clean.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'SEC');
    const color = resolveSectionColor(clean, activeRules, '#64748B');
    onRenameSection(sectionId, clean, shortLabel, color);
    setEditingMarkerId(null);
    setCustomRenameValue('');
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackWrapperRef = useRef<HTMLDivElement>(null);
  const currentBarRef = useRef(currentBar);
  currentBarRef.current = currentBar;

  const isEnsayo = appMode === 'ensayo' && !disabled;
  const zoom = zoomLevel ?? (waveformMode === 'zoomed' ? 2.2 : 1.0);

  // Single-axis symmetric composite waveform envelope
  const peaks = useMemo(() => {
    const samples = 640;
    const out = new Array<number>(samples).fill(0);
    const anySolo = song.stems.some((s) => s.solo);
    let count = 0;

    for (const stem of song.stems) {
      const audible = anySolo ? stem.solo : !stem.muted;
      if (!audible || stem.role === 'click' || stem.role === 'guide') continue;
      const p = customPeaks[stem.id] ?? generateStemWaveformPeaks(song, stem.role, samples);
      count++;
      const weight = Math.min(1.2, stem.volume);
      for (let i = 0; i < samples; i++) {
        const srcIdx = Math.min(p.length - 1, Math.floor((i / samples) * p.length));
        out[i] += (p[srcIdx] ?? 0) * weight;
      }
    }

    if (count === 0) return out;
    const norm = Math.max(1, count * 0.56);
    return out.map((v, i) => {
      const raw = Math.min(1, v / norm);
      const mod = 0.8 + 0.28 * Math.abs(Math.sin(i * 0.19) * Math.cos(i * 0.043));
      return Math.min(0.96, Math.max(0.08, raw * mod));
    });
  }, [song, customPeaks]);

  // Auto-follow playhead when zoomed in
  useEffect(() => {
    if (zoom <= 1.05 || !scrollRef.current || !trackWrapperRef.current) return;
    const totalW = trackWrapperRef.current.scrollWidth;
    const viewW = scrollRef.current.clientWidth;
    const targetX = ((currentBar - 1) / Math.max(1, song.totalBars)) * totalW;
    if (
      targetX < scrollRef.current.scrollLeft + 80 ||
      targetX > scrollRef.current.scrollLeft + viewW - 140
    ) {
      scrollRef.current.scrollLeft = Math.max(0, targetX - viewW * 0.35);
    }
  }, [currentBar, song.totalBars, zoom]);

  // Dragging section divider boundaries in ENSAYO mode
  useEffect(() => {
    if (dividerDragIdx === null || !isEnsayo) return;
    const onMove = (e: MouseEvent) => {
      const el = trackWrapperRef.current;
      if (!el || !onResizeSectionBoundary) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const targetBar = Math.round(1 + ratio * song.totalBars);
      onResizeSectionBoundary(dividerDragIdx, targetBar);
    };
    const onUp = () => setDividerDragIdx(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dividerDragIdx, isEnsayo, song.totalBars, onResizeSectionBoundary]);

  // Dragging trim handles
  useEffect(() => {
    if (!trimDragging || disabled) return;
    const onMove = (e: MouseEvent) => {
      const el = trackWrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const bar = Math.max(1, Math.min(song.totalBars, Math.round(1 + ratio * song.totalBars)));
      if (trimDragging === 'start') {
        onChangeTrim(
          Math.min(bar, (song.trimEndBar || song.totalBars) - 4),
          song.trimEndBar || song.totalBars
        );
      } else {
        onChangeTrim(song.trimStartBar || 1, Math.max(bar, (song.trimStartBar || 1) + 4));
      }
    };
    const onUp = () => setTrimDragging(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [trimDragging, disabled, song.totalBars, song.trimStartBar, song.trimEndBar, onChangeTrim]);

  // Render waveform in 4 selectable studio styles with optional automatic section coloring
  useEffect(() => {
    if (waveformMode === 'hidden') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const parentWidth = scrollRef.current?.clientWidth ?? 960;
      const width = Math.max(parentWidth, Math.floor(parentWidth * zoom));
      const height = 172;
      const dpr = window.devicePixelRatio || 1;

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      ctx.fillStyle = '#0C0F15';
      ctx.fillRect(0, 0, width, height);

      const barToX = (bar: number) => ((bar - 1) / Math.max(1, song.totalBars)) * width;
      const playheadX = barToX(currentBarRef.current);
      const midY = visualStyle === 'rectified' ? height * 0.84 : height * 0.52;
      const maxAmp = visualStyle === 'rectified' ? height * 0.62 : height * 0.36;

      // Subtle background bar grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.lineWidth = 1;
      const barStep = song.totalBars > 80 ? 8 : 4;
      for (let b = 1; b <= song.totalBars; b += barStep) {
        const bx = barToX(b);
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx, height);
        ctx.stroke();
      }

      const drawSectionWave = (
        secColor: string,
        x1: number,
        x2: number,
        w: number,
        usePlayedGradient: boolean
      ) => {
        const startBin = Math.max(0, Math.floor((x1 / width) * peaks.length));
        const endBin = Math.min(peaks.length - 1, Math.ceil((x2 / width) * peaks.length));
        const count = Math.max(1, endBin - startBin);
        const stepX = w / count;

        // Studio unified palette (violet-cyan console look) when section coloring is OFF
        const buildWaveGrad = (topY: number, botY: number, dimmed: boolean) => {
          const g = ctx.createLinearGradient(0, topY, 0, botY);
          if (!colorBySection) {
            if (dimmed) {
              g.addColorStop(0, 'rgba(148,163,184,0.38)');
              g.addColorStop(0.5, 'rgba(100,116,139,0.28)');
              g.addColorStop(1, 'rgba(71,85,105,0.22)');
            } else {
              g.addColorStop(0, '#38BDF8');
              g.addColorStop(0.45, '#818CF8');
              g.addColorStop(1, '#C084FC');
            }
          } else {
            if (dimmed) {
              g.addColorStop(0, `${secColor}66`);
              g.addColorStop(0.5, `${secColor}48`);
              g.addColorStop(1, `${secColor}2E`);
            } else {
              g.addColorStop(0, `${secColor}FF`);
              g.addColorStop(0.5, `${secColor}E8`);
              g.addColorStop(1, `${secColor}99`);
            }
          }
          return g;
        };

        // Render waveform helper for a given horizontal clip range
        const paintGeometry = (dimmed: boolean) => {
          const waveGrad = buildWaveGrad(
            visualStyle === 'rectified' ? midY - maxAmp : midY - maxAmp,
            visualStyle === 'rectified' ? midY : midY + maxAmp,
            dimmed
          );

          if (visualStyle === 'led-bars') {
            const barW = Math.max(2, Math.min(5, stepX * 0.65));
            const stride = Math.max(1, Math.round((barW + 2) / Math.max(0.5, stepX)));
            for (let i = startBin; i <= endBin; i += stride) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              const totalH = Math.max(3, amp * 1.9);
              const segH = 4;
              const gap = 1.5;
              const segs = Math.max(1, Math.floor(totalH / (segH + gap)));
              for (let s = 0; s < segs; s++) {
                const ratio = s / Math.max(1, segs);
                const yTop = midY - amp + (amp * 2 - totalH) * 0.5 + (segs - 1 - s) * (segH + gap);
                if (dimmed) {
                  ctx.fillStyle = colorBySection ? `${secColor}40` : 'rgba(148,163,184,0.22)';
                } else if (!colorBySection) {
                  ctx.fillStyle = ratio > 0.8 ? '#F472B6' : ratio > 0.45 ? '#818CF8' : '#22D3EE';
                } else {
                  ctx.fillStyle = ratio > 0.85 ? '#FFFFFFCC' : secColor;
                }
                ctx.beginPath();
                ctx.rect(px, yTop, barW, segH);
                ctx.fill();
              }
            }
            return;
          }

          if (visualStyle === 'rectified') {
            ctx.fillStyle = waveGrad;
            ctx.beginPath();
            ctx.moveTo(x1, midY);
            for (let i = startBin; i <= endBin; i++) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              ctx.lineTo(px, midY - amp);
            }
            ctx.lineTo(x2, midY);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = dimmed
              ? 'rgba(255,255,255,0.18)'
              : colorBySection
                ? `${secColor}FF`
                : '#7DD3FC';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            for (let i = startBin; i <= endBin; i++) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              if (i === startBin) ctx.moveTo(px, midY - amp);
              else ctx.lineTo(px, midY - amp);
            }
            ctx.stroke();
            return;
          }

          if (visualStyle === 'vector-outline') {
            // Soft translucent interior + crisp dual glowing vector strokes
            ctx.fillStyle = dimmed
              ? 'rgba(148,163,184,0.06)'
              : colorBySection
                ? `${secColor}22`
                : 'rgba(129,140,248,0.18)';
            ctx.beginPath();
            ctx.moveTo(x1, midY);
            for (let i = startBin; i <= endBin; i++) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              ctx.lineTo(px, midY - amp);
            }
            for (let i = endBin; i >= startBin; i--) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              ctx.lineTo(px, midY + amp);
            }
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = dimmed
              ? 'rgba(148,163,184,0.45)'
              : colorBySection
                ? secColor
                : '#38BDF8';
            ctx.lineWidth = dimmed ? 1.2 : 1.9;
            ctx.beginPath();
            for (let i = startBin; i <= endBin; i++) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              if (i === startBin) ctx.moveTo(px, midY - amp);
              else ctx.lineTo(px, midY - amp);
            }
            ctx.stroke();

            ctx.strokeStyle = dimmed
              ? 'rgba(148,163,184,0.35)'
              : colorBySection
                ? `${secColor}CC`
                : '#A855F7';
            ctx.lineWidth = dimmed ? 1.1 : 1.7;
            ctx.beginPath();
            for (let i = startBin; i <= endBin; i++) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.08) * maxAmp;
              if (i === startBin) ctx.moveTo(px, midY + amp);
              else ctx.lineTo(px, midY + amp);
            }
            ctx.stroke();
            return;
          }

          // Default: 'daw-solid' (continuous mirrored studio silhouette)
          ctx.fillStyle = waveGrad;
          ctx.beginPath();
          ctx.moveTo(x1, midY);
          for (let i = startBin; i <= endBin; i++) {
            const px = x1 + (i - startBin) * stepX;
            const amp = (peaks[i] ?? 0.1) * maxAmp;
            ctx.lineTo(px, midY - amp);
          }
          for (let i = endBin; i >= startBin; i--) {
            const px = x1 + (i - startBin) * stepX;
            const amp = (peaks[i] ?? 0.1) * maxAmp;
            ctx.lineTo(px, midY + amp);
          }
          ctx.closePath();
          ctx.fill();

          // Inner fine studio highlight ribs (skipped in Eco-Audio mode to cut CPU/GPU draw calls)
          if (!ecoMode) {
            ctx.strokeStyle = dimmed ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.22)';
            ctx.lineWidth = 0.7;
            for (let i = startBin; i <= endBin; i += 2) {
              const px = x1 + (i - startBin) * stepX;
              const amp = (peaks[i] ?? 0.1) * maxAmp * 0.5;
              ctx.beginPath();
              ctx.moveTo(px, midY - amp);
              ctx.lineTo(px, midY + amp);
              ctx.stroke();
            }
          }
        };

        if (usePlayedGradient && !colorBySection && !ecoMode) {
          // Played portion vibrant (left of playhead), unplayed subtly muted (right of playhead)
          ctx.save();
          ctx.beginPath();
          ctx.rect(x1, 0, Math.max(0, Math.min(w, playheadX - x1)), height);
          ctx.clip();
          paintGeometry(false);
          ctx.restore();

          ctx.save();
          const unplayedStart = Math.max(x1, playheadX);
          ctx.beginPath();
          ctx.rect(unplayedStart, 0, Math.max(0, x2 - unplayedStart), height);
          ctx.clip();
          paintGeometry(true);
          ctx.restore();
        } else {
          paintGeometry(false);
        }
      };

      for (const sec of song.sections) {
        const x1 = barToX(sec.startBar) + 1;
        const x2 = barToX(sec.startBar + sec.lengthBars) - 1;
        const w = Math.max(6, x2 - x1);
        const isActive = sec.id === activeSectionId;
        const isLoop = sec.id === loopSectionId && loopMode !== 'off';
        const isPending = sec.id === pendingJumpSectionId;

        const activeRules =
          sectionColorRules && sectionColorRules.length > 0
            ? sectionColorRules
            : DEFAULT_SECTION_COLOR_RULES;
        const secColor = colorBySection
          ? resolveSectionColor(sec.label || sec.shortLabel || '', activeRules, '#64748B')
          : '#818CF8';

        ctx.save();
        ctx.beginPath();
        ctx.rect(x1, 2, w, height - 4);

        if (colorBySection) {
          const bgGrad = ctx.createLinearGradient(0, 2, 0, height - 2);
          bgGrad.addColorStop(0, `${secColor}${isActive || isLoop ? '46' : '2E'}`);
          bgGrad.addColorStop(0.5, `${secColor}${isActive || isLoop ? '28' : '18'}`);
          bgGrad.addColorStop(1, `${secColor}${isActive || isLoop ? '3C' : '24'}`);
          ctx.fillStyle = bgGrad;
          ctx.fill();
          ctx.strokeStyle = isPending
            ? '#FBBF24'
            : isLoop
              ? '#34D399'
              : `${secColor}${isActive ? 'FF' : '9A'}`;
          ctx.lineWidth = isActive || isLoop || isPending ? 2 : 1.1;
          ctx.stroke();

          // Solid top accent stripe matching the marker bar directly above
          ctx.fillStyle = secColor;
          ctx.fillRect(x1, 2, w, 3);
        } else {
          ctx.fillStyle = isActive
            ? 'rgba(56,189,248,0.06)'
            : 'rgba(255,255,255,0.015)';
          ctx.fill();
          ctx.strokeStyle = isPending
            ? '#FBBF24'
            : isLoop
              ? '#34D399'
              : isActive
                ? 'rgba(129,140,248,0.55)'
                : 'rgba(255,255,255,0.06)';
          ctx.lineWidth = isActive || isLoop || isPending ? 1.4 : 0.8;
          ctx.stroke();
        }

        ctx.clip();

        // Subtle center baseline
        ctx.strokeStyle = colorBySection ? `${secColor}33` : 'rgba(129,140,248,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x1, midY);
        ctx.lineTo(x2, midY);
        ctx.stroke();

        drawSectionWave(secColor, x1, x2, w, true);
        ctx.restore();
      }

      // Shade trimmed-out start/end regions
      const trimStartX = barToX(song.trimStartBar || 1);
      const trimEndX = barToX((song.trimEndBar || song.totalBars) + 1);
      if (trimStartX > 1) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(0, 0, trimStartX, height);
      }
      if (trimEndX < width - 1) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(trimEndX, 0, width - trimEndX, height);
      }
    };

    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [
    song,
    peaks,
    zoom,
    waveformMode,
    visualStyle,
    colorBySection,
    sectionColorRules,
    ecoMode ? 0 : currentBar,
    ecoMode,
    activeSectionId,
    loopSectionId,
    loopMode,
    pendingJumpSectionId,
  ]);

  if (waveformMode === 'hidden') return null;

  const playheadPct = Math.max(
    0,
    Math.min(100, ((currentBar - 1) / Math.max(1, song.totalBars)) * 100)
  );
  const trimStartPct = Math.max(
    0,
    Math.min(100, (((song.trimStartBar || 1) - 1) / Math.max(1, song.totalBars)) * 100)
  );
  const trimEndPct = Math.max(
    0,
    Math.min(100, ((song.trimEndBar || song.totalBars) / Math.max(1, song.totalBars)) * 100)
  );

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekBar(1 + ratio * song.totalBars);
  };

  return (
    <div
      ref={scrollRef}
      onWheel={(e) => {
        if ((e.ctrlKey || e.metaKey) && onChangeZoomLevel) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.5 : -0.5;
          onChangeZoomLevel(Math.max(1, Math.min(6, Number((zoom + delta).toFixed(1)))));
        }
      }}
      className="relative overflow-x-auto overflow-y-hidden rounded-none bg-[var(--bg-primary)] border border-[var(--border-subtle)] transition-colors duration-200"
    >
      <div
        ref={trackWrapperRef}
        className="relative select-none"
        style={{ width: `${zoom * 100}%`, minWidth: '100%' }}
      >
        {/* Fixed Top Section Marker Bar (Multitracks / Playback style) */}
        <div className="relative h-7 bg-[#090C11] border-b border-white/[0.12] overflow-hidden">
          {song.sections.map((sec, idx) => {
            const leftPct = ((sec.startBar - 1) / Math.max(1, song.totalBars)) * 100;
            const widthPct = (sec.lengthBars / Math.max(1, song.totalBars)) * 100;
            const isActive = sec.id === activeSectionId;
            const isLoop = sec.id === loopSectionId && loopMode !== 'off';
            const isPending = sec.id === pendingJumpSectionId;
            const activeRules =
              sectionColorRules && sectionColorRules.length > 0
                ? sectionColorRules
                : DEFAULT_SECTION_COLOR_RULES;
            const resolvedColor = colorBySection
              ? resolveSectionColor(sec.label || sec.shortLabel || '', activeRules, '#64748B')
              : '#3B82F6';
            const textInk = getContrastTextColor(resolvedColor);
            const displayLabel = (sec.label || sec.shortLabel || `S${idx + 1}`).toUpperCase();

            const midiAction = idx < 8 ? (`jump_section_${idx + 1}` as MidiActionId) : null;
            const isMidiTarget = Boolean(midiLearnMode && midiAction);
            const isMidiLearning = Boolean(isMidiTarget && learningAction === midiAction);
            const mappedEntry =
              midiAction && midiMappings
                ? midiMappings.find((m) => m.action === midiAction)
                : undefined;
            const mappedBadge =
              mappedEntry && mappedEntry.type && mappedEntry.data1 !== null
                ? `${mappedEntry.type === 'note' ? 'N' : mappedEntry.type.toUpperCase()}${mappedEntry.data1}`
                : `S${idx + 1}`;

            return (
              <div
                key={`marker-${sec.id}`}
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                }}
                className="absolute inset-y-0 flex items-center px-[1px] z-10"
              >
                <div
                  className={`flex items-center justify-between gap-1 w-full h-[22px] px-1.5 rounded-[2px] border transition-all ${
                    isMidiLearning
                      ? 'ring-2 ring-amber-300 border-amber-200 animate-pulse shadow-[0_0_14px_rgba(251,191,36,0.7)]'
                      : isMidiTarget
                        ? 'ring-2 ring-cyan-400/90 border-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.45)]'
                        : isPending
                          ? 'ring-1 ring-amber-300 border-amber-200'
                          : isLoop
                            ? 'ring-1 ring-emerald-300 border-emerald-200'
                            : isActive
                              ? 'ring-1 ring-white/80 border-white/60 brightness-110'
                              : 'border-black/40 hover:brightness-110'
                  }`}
                  style={{
                    backgroundColor: resolvedColor,
                    color: textInk,
                  }}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isMidiTarget && midiAction && onSelectMidiLearnAction) {
                        onSelectMidiLearnAction(midiAction);
                        return;
                      }
                      if (e.shiftKey) {
                        onCycleLoopSection(sec.id);
                      } else {
                        onClickSection(sec.id);
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (!onRenameSection) return;
                      setRenameAnchorPct(Math.max(8, Math.min(82, leftPct + widthPct / 2)));
                      setCustomRenameValue(displayLabel);
                      setEditingMarkerId(sec.id);
                    }}
                    onContextMenu={(e) => {
                      if (!onRenameSection) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setRenameAnchorPct(Math.max(8, Math.min(82, leftPct + widthPct / 2)));
                      setCustomRenameValue(displayLabel);
                      setEditingMarkerId(sec.id);
                    }}
                    className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                    title={
                      isMidiTarget
                        ? `MIDI Learn Sección ${idx + 1}: clic y presiona un pedal/pad (${mappedBadge})`
                        : `${displayLabel} · Compás ${sec.startBar} (${sec.lengthBars} comp.) — Clic: saltar · Doble clic o Clic der.: renombrar`
                    }
                  >
                    <span className="text-[9.5px] font-extrabold tracking-wider truncate leading-none">
                      {isMidiTarget ? (isMidiLearning ? `ESCUCHANDO S${idx + 1}` : `[${mappedBadge}] ${displayLabel}`) : displayLabel}
                    </span>
                  </button>

                  {widthPct >= 7 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCycleLoopSection(sec.id);
                      }}
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-[2px] bg-black/30 hover:bg-black/50 text-[8px] font-mono font-bold text-white shrink-0 cursor-pointer leading-none"
                      title="Ciclar Loop: Off → 1x → ∞"
                    >
                      {isLoop && loopMode === 'once' ? (
                        <>
                          <Repeat1 className="w-2.5 h-2.5" />
                          1x
                        </>
                      ) : isLoop && loopMode === 'infinite' ? (
                        <>
                          <Repeat className="w-2.5 h-2.5" />
                          ∞
                        </>
                      ) : (
                        <span>1x/∞</span>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Playhead tick across top marker bar */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute inset-y-0 w-[2px] bg-white shadow-[0_0_8px_rgba(56,189,248,0.95)] pointer-events-none z-20"
          />
        </div>

        {/* Floating Quick-Rename Picker Popover (unclipped outside marker bar) */}
        {editingMarkerId && onRenameSection && (
          <div
            className="absolute top-8 z-50 w-[296px] p-2.5 bg-[#0E1219] border border-white/[0.18] shadow-[0_18px_42px_rgba(0,0,0,0.75)] rounded-[3px]"
            style={{
              left: `${renameAnchorPct}%`,
              transform: 'translateX(-50%)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#E5E7EB]">
                Renombrar sección
              </span>
              <button
                type="button"
                onClick={() => setEditingMarkerId(null)}
                className="text-[10px] font-bold text-[#8B93A4] hover:text-white px-1 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="flex flex-wrap gap-1 mb-2">
              {QUICK_SECTION_LABELS.map((opt) => {
                const rules =
                  sectionColorRules && sectionColorRules.length > 0
                    ? sectionColorRules
                    : DEFAULT_SECTION_COLOR_RULES;
                const swatch = resolveSectionColor(opt.label, rules, '#64748B');
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => applyMarkerRename(editingMarkerId, opt.label, opt.shortLabel)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[9.5px] font-bold rounded-[2px] bg-white/[0.05] hover:bg-white/[0.14] border border-white/[0.1] text-white cursor-pointer transition-colors"
                  >
                    <span
                      className="w-2 h-2 rounded-[1px] shrink-0"
                      style={{ backgroundColor: swatch }}
                    />
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                applyMarkerRename(editingMarkerId, customRenameValue);
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                autoFocus
                value={customRenameValue}
                onChange={(e) => setCustomRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingMarkerId(null);
                }}
                placeholder="Nombre personalizado..."
                className="flex-1 min-w-0 h-7 px-2 rounded-[2px] bg-[#07090D] border border-white/[0.16] text-[11px] font-bold text-white uppercase focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                className="h-7 px-2.5 rounded-[2px] bg-cyan-500 hover:bg-cyan-400 text-[#041016] text-[10px] font-extrabold uppercase cursor-pointer"
              >
                OK
              </button>
            </form>
          </div>
        )}

        {/* Main Waveform Canvas & Section Regions */}
        <div
          className={`relative h-[172px] ${disabled ? 'cursor-default' : 'cursor-crosshair'}`}
          onClick={handleCanvasClick}
        >
          <canvas ref={canvasRef} className="block w-full h-[172px]" />

          {/* Section Overlay (Drag-Reorder + Bottom Cue/MasterCue Badges) */}
          {song.sections.map((sec, idx) => {
            const leftPct = ((sec.startBar - 1) / Math.max(1, song.totalBars)) * 100;
            const widthPct = (sec.lengthBars / Math.max(1, song.totalBars)) * 100;
            const isDragTarget = dragOverIdx === idx && dragIdx !== null && dragIdx !== idx;
            const activeRules =
              sectionColorRules && sectionColorRules.length > 0
                ? sectionColorRules
                : DEFAULT_SECTION_COLOR_RULES;
            const resolvedColor = colorBySection
              ? resolveSectionColor(sec.label || sec.shortLabel || '', activeRules, '#64748B')
              : '#818CF8';
            const cuesInSec = (song.customCues ?? []).filter(
              (cc) => cc.bar >= sec.startBar && cc.bar < sec.startBar + sec.lengthBars
            );
            const secQlc = sec.qlcSceneAddress?.trim() || sec.oscAddress?.trim() || '';
            const hasMasterCue = Boolean(
              sec.dmxAction || sec.slideCue || sec.obsScene || secQlc
            );

            return (
              <React.Fragment key={sec.id}>
                <div
                  draggable={isEnsayo}
                  onDragStart={(e) => {
                    if (!isEnsayo) return;
                    setDragIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (!isEnsayo) return;
                    e.preventDefault();
                    setDragOverIdx(idx);
                  }}
                  onDragLeave={() => setDragOverIdx(null)}
                  onDrop={(e) => {
                    if (!isEnsayo) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragIdx !== null && dragIdx !== idx) {
                      onReorderSections(dragIdx, idx);
                    }
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  style={{
                    left: `calc(${leftPct}% + 4px)`,
                    width: `calc(${widthPct}% - 8px)`,
                  }}
                  className={`absolute top-2 bottom-2 pointer-events-none flex flex-col justify-end z-10 ${
                    isDragTarget ? 'ring-1 ring-amber-400 rounded-none bg-amber-500/15' : ''
                  }`}
                >

                  {/* Bottom Row: Cue Pills + MasterCue Fire Badge + ProPresenter + DMX */}
                  <div className="flex items-center gap-1 flex-wrap pointer-events-auto">
                    {hasMasterCue && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onFireMasterCue?.(sec.id);
                        }}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[2px] bg-violet-500/90 hover:bg-violet-400 border border-violet-200/40 text-[8.5px] font-mono font-extrabold text-white shadow cursor-pointer"
                        title="Disparar MasterCue simultáneo (FreeStyler + ProPresenter + OBS + LAN)"
                      >
                        <Zap className="w-2.5 h-2.5" />
                        MC
                      </button>
                    )}
                    {cuesInSec.slice(0, 2).map((cc) => (
                      <button
                        key={cc.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenCustomCues?.();
                        }}
                        className="px-2 py-0.5 rounded-[2px] text-[9.5px] font-bold text-[#090A0D] shadow-md hover:scale-105 transition-transform cursor-pointer truncate max-w-[100px]"
                        style={{
                          backgroundColor:
                            resolvedColor === '#F43F5E' || resolvedColor === '#FF0000'
                              ? '#FBBF24'
                              : '#FDA4AF',
                        }}
                        title={`Cue c.${cc.bar}: ${cc.label}`}
                      >
                        {cc.label}
                      </button>
                    ))}
                    {sec.slideCue && (
                      <span
                        className="px-1.5 py-0.5 rounded-[2px] bg-sky-500/85 border border-sky-200/50 text-[8.5px] font-mono font-bold text-[#04101B] shadow truncate max-w-[74px]"
                        title={`ProPresenter: ${sec.slideCue.label ?? sec.slideCue.action}`}
                      >
                        {sec.slideCue.label ??
                          (sec.slideCue.action === 'clear'
                            ? 'Clear'
                            : sec.slideCue.action === 'next'
                              ? 'Next'
                              : `Slide ${sec.slideCue.slideIndex}`)}
                      </span>
                    )}
                    {sec.dmxAction && (
                      <span
                        className="px-1.5 py-0.5 rounded-[2px] bg-amber-400/90 text-[8.5px] font-mono font-extrabold text-[#090A0D] shadow"
                        title={`FreeStyler DMX: ${sec.dmxAction.targetType} ${sec.dmxAction.index || ''}`}
                      >
                        {sec.dmxAction.targetType === 'blackout'
                          ? 'BLK'
                          : sec.dmxAction.targetType === 'release_all'
                            ? 'REL'
                            : sec.dmxAction.targetType === 'cue'
                              ? `C${sec.dmxAction.index}`
                              : `OV${sec.dmxAction.index}`}
                      </span>
                    )}
                    {sec.obsScene && (
                      <span
                        className="px-1.5 py-0.5 rounded-[2px] bg-cyan-400/90 text-[8.5px] font-mono font-extrabold text-[#04101B] shadow truncate max-w-[68px]"
                        title={`OBS Studio: ${sec.obsScene}`}
                      >
                        OBS
                      </span>
                    )}
                    {secQlc && (
                      <span
                        className="px-1.5 py-0.5 rounded-[2px] bg-fuchsia-400/90 text-[8.5px] font-mono font-extrabold text-[#090A0D] shadow truncate max-w-[68px]"
                        title={`QLC+ OSC: ${secQlc} (${sec.oscValue ?? 1})`}
                      >
                        OSC
                      </span>
                    )}
                  </div>
                </div>

                {/* Vertical "||" Drag Resize Dividers (ENSAYO mode only) */}
                {isEnsayo && idx > 0 && onResizeSectionBoundary && (
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDividerDragIdx(idx);
                    }}
                    style={{ left: `${leftPct}%` }}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-4 h-7 rounded-none bg-[#181C26]/95 border border-white/25 hover:border-amber-400 hover:bg-amber-500/25 flex items-center justify-center gap-[2px] cursor-ew-resize shadow-lg transition-colors"
                    title={`Ajustar corte de ${sec.label} (c.${sec.startBar})`}
                  >
                    <span className="w-[1.5px] h-3 rounded-none bg-white/75" />
                    <span className="w-[1.5px] h-3 rounded-none bg-white/75" />
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {/* Draggable Start / End Trim Handles */}
          {isEnsayo && (
            <>
              <div
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setTrimDragging('start');
                }}
                style={{ left: `${trimStartPct}%` }}
                className="absolute top-0 bottom-0 w-2 -ml-1 cursor-ew-resize z-20 group"
                title={`Inicio recortado: compás ${song.trimStartBar || 1}`}
              >
                <div className="absolute top-0 bottom-0 left-1/2 w-[2px] -ml-[1px] bg-white/30 group-hover:bg-amber-400 transition-colors" />
              </div>
              <div
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setTrimDragging('end');
                }}
                style={{ left: `${trimEndPct}%` }}
                className="absolute top-0 bottom-0 w-2 -ml-1 cursor-ew-resize z-20 group"
                title={`Final recortado: compás ${song.trimEndBar || song.totalBars}`}
              >
                <div className="absolute top-0 bottom-0 left-1/2 w-[2px] -ml-[1px] bg-white/30 group-hover:bg-amber-400 transition-colors" />
              </div>
            </>
          )}

          {/* Crisp Glowing Playhead Line + Top Marker Cap */}
          <div
            style={{
              left: `${playheadPct}%`,
              backgroundColor: '#F8FAFC',
              boxShadow: ecoMode ? 'none' : '0 0 12px rgba(56,189,248,0.85)',
            }}
            className="absolute top-0 bottom-0 w-[2px] pointer-events-none z-30"
          >
            <div
              className={`absolute -top-0.5 -ml-[4px] w-2.5 h-2 rounded-sm bg-cyan-300 ${
                ecoMode ? '' : 'shadow-[0_0_8px_rgba(34,211,238,0.9)]'
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
