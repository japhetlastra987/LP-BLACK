import { MeterReading, MeterVisualStyle } from '../types/audio';

interface VuMeterProps {
  reading?: MeterReading;
  orientation?: 'vertical' | 'horizontal';
  styleMode?: MeterVisualStyle;
  className?: string;
  heightClass?: string;
  showClipLabel?: boolean;
  showScale?: boolean;
  showDbValue?: boolean;
  dualChannel?: boolean;
  onResetClip?: () => void;
}

const DB_FLOOR = -60;
const DB_TICKS = [0, -6, -12, -24, -48];
const DB_SCALE_ALL = [0, -3, -6, -12, -18, -24, -36, -48, -60];

const DEFAULT_METER: MeterReading = {
  rms: 0,
  peak: 0,
  peakHold: 0,
  rmsDb: DB_FLOOR,
  peakDb: DB_FLOOR,
  peakHoldDb: DB_FLOOR,
  clipped: false,
};

function normToDb(norm: number): number {
  const clamped = Math.max(0, Math.min(1, norm));
  return DB_FLOOR + clamped * -DB_FLOOR;
}

function dbToPct(db: number): number {
  return Math.max(0, Math.min(100, ((Math.max(DB_FLOOR, Math.min(0, db)) - DB_FLOOR) / -DB_FLOOR) * 100));
}

function resolveDbReadings(reading: MeterReading) {
  const rmsNorm = Math.max(0, Math.min(1, reading.rms));
  const peakNorm = Math.max(0, Math.min(1, reading.peak));
  const holdNorm = Math.max(0, Math.min(1, reading.peakHold));
  const rmsDb = typeof reading.rmsDb === 'number' ? reading.rmsDb : normToDb(rmsNorm);
  const peakDb = typeof reading.peakDb === 'number' ? reading.peakDb : normToDb(peakNorm);
  const holdDb = typeof reading.peakHoldDb === 'number' ? reading.peakHoldDb : normToDb(holdNorm);
  return {
    rmsPct: dbToPct(rmsDb),
    peakPct: dbToPct(peakDb),
    holdPct: dbToPct(holdDb),
    rmsDb,
    peakDb,
    holdDb,
  };
}

function formatDbShort(db: number): string {
  if (db <= -59.5) return '-∞';
  return `${db > 0 ? '+' : ''}${db.toFixed(db <= -10 ? 0 : 1)}`;
}

/**
 * Square digital console dBFS Peak Meter (0 to -60 dB).
 * Zero rounded corners (`rounded-none`) for authentic broadcast/FOH mixer legibility.
 * Supports 4 visual modes including dual-column L/R gradient matching studio reference.
 */
export function VuMeter({
  reading = DEFAULT_METER,
  orientation = 'vertical',
  styleMode = 'led-segmented',
  className = '',
  heightClass = '',
  showClipLabel = false,
  showScale = false,
  showDbValue = false,
  dualChannel = false,
  onResetClip,
}: VuMeterProps) {
  const { rmsPct, peakPct, holdPct, peakDb, holdDb } = resolveDbReadings(reading);

  if (orientation === 'horizontal') {
    const gradientBg =
      styleMode === 'high-contrast'
        ? 'linear-gradient(90deg, #06B6D4 0%, #06B6D4 80%, #FACC15 90%, #EF4444 95%)'
        : 'linear-gradient(90deg, #10B981 0%, #22C55E 80%, #F59E0B 90%, #EF4444 95%)';

    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <div
          className={`relative flex-1 overflow-hidden rounded-none bg-[#07090C] border border-white/[0.14] ${heightClass || 'h-2.5'}`}
          title={`Peak: ${formatDbShort(peakDb)} dBFS · Hold: ${formatDbShort(holdDb)} dBFS`}
        >
          {styleMode === 'dual-rms-peak' ? (
            <>
              <div
                className="absolute inset-y-0 left-0 origin-left opacity-45 transition-transform duration-75"
                style={{
                  width: '100%',
                  transform: `scaleX(${rmsPct / 100})`,
                  background: '#10B981',
                }}
              />
              <div
                className="absolute top-[25%] bottom-[25%] left-0 origin-left transition-transform duration-75 rounded-none"
                style={{
                  width: '100%',
                  transform: `scaleX(${peakPct / 100})`,
                  background: gradientBg,
                }}
              />
            </>
          ) : (
            <div
              className="h-full origin-left transition-transform duration-75"
              style={{
                width: '100%',
                transform: `scaleX(${Math.max(rmsPct, peakPct) / 100})`,
                background: gradientBg,
              }}
            />
          )}

          {/* Permanent dBFS background calibration marks */}
          {DB_TICKS.map((tick) => {
            const pct = dbToPct(tick);
            return (
              <div
                key={`htick-${tick}`}
                className={`absolute top-0 bottom-0 w-px pointer-events-none ${
                  tick === 0 ? 'bg-red-500/45' : 'bg-white/[0.16]'
                }`}
                style={{ left: `${pct}%` }}
              />
            );
          })}
          {holdPct > 1 && (
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-white"
              style={{ left: `calc(${Math.min(99, holdPct)}% - 2px)` }}
            />
          )}
        </div>

        {showDbValue && (
          <span className="w-11 text-right text-[10px] font-mono tabular-nums text-[#9CA3AF]">
            {formatDbShort(holdDb)}
          </span>
        )}

        {showClipLabel && (
          <button
            type="button"
            onClick={onResetClip}
            title="Restablecer alerta de saturación (+0.0 dBFS)"
            className={`px-1.5 py-0.5 text-[9.5px] font-mono font-bold uppercase tracking-wider rounded-none border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              reading.clipped
                ? 'bg-red-600 border-red-400 text-white shadow-[0_0_8px_rgba(239,68,68,0.85)]'
                : 'bg-[#12151B] text-[#6B7280] border-white/[0.12] hover:text-white'
            }`}
          >
            CLIP
          </button>
        )}
      </div>
    );
  }

  // Calibrated vertical column renderer (0 to -60 dBFS)
  // Green: -60 to -12 dB (0%..80%) | Amber: -12 to -3 dB (80%..95%) | Red: -3 to 0 dB (95%..100%)
  const renderContinuousColumn = (levelPct: number, colHoldPct: number, key?: string) => (
    <div
      key={key}
      className="relative flex-1 min-h-[56px] h-full rounded-none overflow-hidden bg-[#06080B] border border-white/[0.12]"
    >
      <div
        className="absolute inset-x-0 bottom-0 origin-bottom transition-transform duration-75 rounded-none"
        style={{
          height: '100%',
          transform: `scaleY(${Math.min(1, Math.max(0, levelPct / 100))})`,
          background:
            styleMode === 'high-contrast'
              ? 'linear-gradient(0deg, #06B6D4 0%, #22D3EE 78%, #FACC15 80%, #FACC15 94%, #EF4444 95%, #EF4444 100%)'
              : 'linear-gradient(0deg, #059669 0%, #10B981 45%, #84CC16 74%, #F59E0B 82%, #FBBF24 93%, #EF4444 96%, #DC2626 100%)',
        }}
      />
      {/* Permanent calibrated dBFS hairlines (0, -6, -12, -24, -48) visible even when stopped */}
      {DB_TICKS.map((tick) => (
        <div
          key={`vtick-${tick}`}
          className={`absolute inset-x-0 h-[1px] pointer-events-none ${
            tick === 0 ? 'bg-red-500/50' : tick === -12 ? 'bg-amber-300/25' : 'bg-white/[0.14]'
          }`}
          style={{ bottom: `${dbToPct(tick)}%` }}
        />
      ))}
      {/* White horizontal Peak Hold line (1.5s default hold) */}
      {colHoldPct > 1 && (
        <div
          className={`absolute inset-x-0 h-[2px] rounded-none ${
            reading.clipped ? 'bg-red-400 shadow-[0_0_6px_#EF4444]' : 'bg-white'
          }`}
          style={{ bottom: `calc(${Math.min(99, colHoldPct)}% - 1px)` }}
        />
      )}
    </div>
  );

  const renderVerticalBar = () => {
    // 1) Continuous Gradient Bar (dual L/R slim columns matching attached console screenshot!)
    if (styleMode === 'continuous-gradient') {
      const levelL = Math.max(rmsPct * 0.96, peakPct);
      const levelR = Math.max(0, levelL * 0.97);
      if (dualChannel) {
        return (
          <div className="flex gap-[2px] flex-1 h-full min-h-[56px]">
            {renderContinuousColumn(levelL, holdPct, 'L')}
            {renderContinuousColumn(levelR, holdPct * 0.985, 'R')}
          </div>
        );
      }
      return renderContinuousColumn(levelL, holdPct);
    }

    // 2) Dual RMS + Peak Bar (rectangular square frame)
    if (styleMode === 'dual-rms-peak') {
      return (
        <div className="relative flex-1 min-h-[56px] w-full rounded-none overflow-hidden bg-[#06080B] border border-white/[0.14]">
          <div
            className="absolute inset-x-0 bottom-0 origin-bottom transition-transform duration-100 rounded-none"
            style={{
              height: '100%',
              transform: `scaleY(${Math.min(1, rmsPct / 100)})`,
              background:
                'linear-gradient(0deg, rgba(16,185,129,0.34) 0%, rgba(16,185,129,0.58) 79%, rgba(245,158,11,0.58) 81%, rgba(239,68,68,0.72) 96%)',
            }}
          />
          <div
            className="absolute left-[22%] right-[22%] bottom-0 origin-bottom transition-transform duration-50 rounded-none"
            style={{
              height: '100%',
              transform: `scaleY(${Math.min(1, peakPct / 100)})`,
              background:
                'linear-gradient(0deg, #10B981 0%, #22C55E 79%, #F59E0B 81%, #F59E0B 94%, #EF4444 95%, #EF4444 100%)',
            }}
          />
          {holdPct > 1 && (
            <div
              className="absolute inset-x-0 h-[2px] bg-white rounded-none"
              style={{ bottom: `calc(${Math.min(99, holdPct)}% - 1px)` }}
            />
          )}
        </div>
      );
    }

    // 3) High-Contrast Minimalist Stage Meter (square blocks)
    if (styleMode === 'high-contrast') {
      const levelPct = Math.max(rmsPct, peakPct);
      const fillCol =
        reading.clipped || levelPct >= 95
          ? '#EF4444'
          : levelPct >= 80
            ? '#FACC15'
            : '#22D3EE';
      return (
        <div className="relative flex-1 min-h-[56px] w-full rounded-none overflow-hidden bg-black border border-white/25">
          <div
            className="absolute inset-x-0 bottom-0 origin-bottom transition-transform duration-75 rounded-none"
            style={{
              height: '100%',
              transform: `scaleY(${Math.min(1, levelPct / 100)})`,
              backgroundColor: fillCol,
            }}
          />
          {holdPct > 1 && (
            <div
              className="absolute inset-x-0 h-[2px] bg-white rounded-none"
              style={{ bottom: `calc(${Math.min(99, holdPct)}% - 1px)` }}
            />
          )}
        </div>
      );
    }

    // 4) Default: Classic Discrete Rectangular LED Segments (calibrated dBFS 0 to -60 dB)
    // Green: -60 to -12 dB | Amber: -12 to -3 dB | Red: -3 to 0 dB
    const segments = 28;
    const activeCount = Math.round((Math.max(rmsPct * 0.96, peakPct) / 100) * segments);
    const holdIndex = Math.min(segments - 1, Math.floor((holdPct / 100) * segments));

    const renderSegColumn = (colKey: string, countOffset = 0) => (
      <div
        key={colKey}
        className="flex flex-col-reverse gap-[1px] flex-1 h-full min-h-[56px] p-[1px] bg-[#06080B] border border-white/[0.14] rounded-none"
      >
        {Array.from({ length: segments }).map((_, i) => {
          const isLit = i < Math.max(0, activeCount + countOffset);
          const isHold = holdPct > 1.5 && i === holdIndex;
          // Map LED segment position to exact dBFS threshold (-60..0)
          const segDb = DB_FLOOR + ((i + 1) / segments) * -DB_FLOOR;
          const color =
            segDb >= -3
              ? isLit
                ? 'bg-red-500'
                : 'bg-red-950/35'
              : segDb >= -12
                ? isLit
                  ? 'bg-amber-400'
                  : 'bg-amber-950/35'
                : isLit
                  ? 'bg-emerald-500'
                  : 'bg-emerald-950/30';

          return (
            <div
              key={i}
              className={`relative flex-1 w-full rounded-none ${color}`}
            >
              {isHold && (
                <div className="absolute inset-x-0 top-0 h-[1.5px] bg-white rounded-none" />
              )}
            </div>
          );
        })}
        {/* Permanent reference tick overlay (0, -6, -12, -24, -48) */}
        <div className="sr-only">Escala dBFS: 0, -6, -12, -24, -48</div>
      </div>
    );

    if (dualChannel) {
      return (
        <div className="flex gap-[2px] flex-1 h-full min-h-[56px]">
          {renderSegColumn('L', 0)}
          {renderSegColumn('R', activeCount > 2 ? -1 : 0)}
        </div>
      );
    }

    return renderSegColumn('M', 0);
  };

  return (
    <div
      className={`flex flex-col items-stretch gap-1 min-w-[7px] ${heightClass} ${className}`}
      title={`Peak: ${formatDbShort(peakDb)} dBFS · Hold: ${formatDbShort(holdDb)} dBFS`}
    >
      {showClipLabel && (
        <button
          type="button"
          onClick={onResetClip}
          title="CLIP (+0.0 dBFS) — Clic para restablecer"
          className={`w-full py-0.5 px-0.5 text-[8px] font-mono font-extrabold tracking-wider rounded-none border text-center transition-colors cursor-pointer ${
            reading.clipped
              ? 'bg-red-600 border-red-400 text-white shadow-[0_0_8px_rgba(239,68,68,0.85)]'
              : 'bg-[#111419] text-[#6B7280] border-white/[0.12] hover:text-white'
          }`}
        >
          CLIP
        </button>
      )}

      <div className="flex items-stretch gap-1 w-full flex-1 min-h-0">
        {showScale ? (
          <div className="w-5 shrink-0 flex flex-col justify-between text-[7.5px] font-mono tabular-nums text-[#8B95A7] leading-none py-[1px] select-none text-right">
            {DB_SCALE_ALL.map((tick) => {
              const isMajor = DB_TICKS.includes(tick);
              return (
                <span
                  key={tick}
                  className={
                    tick === 0
                      ? 'text-red-400 font-bold'
                      : isMajor
                        ? 'text-[#B3BCCB] font-semibold'
                        : 'text-[#6A7385]'
                  }
                >
                  {tick === 0 ? '0' : `${Math.abs(tick)}`}
                </span>
              );
            })}
          </div>
        ) : null}
        <div className="relative flex-1 h-full min-h-[56px] flex items-stretch">
          {renderVerticalBar()}
          {!showScale && (
            <div className="absolute inset-0 pointer-events-none select-none flex flex-col justify-between py-[1px]">
              {DB_TICKS.map((tick) => (
                <div
                  key={`bg-${tick}`}
                  className="w-full flex items-center justify-end pr-[1px]"
                >
                  <span
                    className={`w-full border-t ${
                      tick === 0 ? 'border-red-500/45' : 'border-white/[0.16]'
                    }`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showDbValue && (
        <span
          className={`text-[8.5px] text-center font-mono tabular-nums leading-none ${
            reading.clipped
              ? 'text-red-400 font-bold'
              : holdDb > -3
                ? 'text-red-300'
                : holdDb > -12
                  ? 'text-amber-300'
                  : 'text-[#8B93A4]'
          }`}
        >
          {formatDbShort(holdDb)}
        </span>
      )}
    </div>
  );
}
