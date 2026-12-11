import React from 'react';
import type { DigitAnalysis, DigitBarRole } from '../types/deriv';

interface DigitBarChartProps {
  analysis: DigitAnalysis;
  lastDigit: number | null;
  recentDigits: number[];
  formattedQuote: string;
  direction: 'up' | 'down' | 'flat';
  entryDigits?: number[];
  selectedBarrier?: number | null;
  referenceLinePct?: number | null;
  compact?: boolean;
}

const ROLE_BAR_CLASSES: Record<DigitBarRole, string> = {
  green: 'bg-[#00C853]',
  blue: 'bg-[#2563EB]',
  yellow: 'bg-[#EAB308]',
  red: 'bg-[#DC2626]',
  neutral: 'bg-[#2A352E]',
};

const ROLE_TEXT_CLASSES: Record<DigitBarRole, string> = {
  green: 'text-[#00C853]',
  blue: 'text-[#3B82F6]',
  yellow: 'text-[#FACC15]',
  red: 'text-[#EF4444]',
  neutral: 'text-zinc-400',
};

const ROLE_TAG: Record<DigitBarRole, string> = {
  green: '1ST',
  blue: '2ND',
  yellow: 'WEAK',
  red: 'LOW',
  neutral: '',
};

export const DigitBarChart: React.FC<DigitBarChartProps> = ({
  analysis,
  lastDigit,
  recentDigits,
  formattedQuote,
  direction,
  entryDigits = [],
  selectedBarrier = null,
  referenceLinePct = null,
  compact = false,
}) => {
  const maxPct = Math.max(
    16,
    referenceLinePct ? referenceLinePct + 6 : 16,
    ...analysis.stats.map((s) => s.pct)
  );

  const trackHeightClass = compact ? 'h-[104px] sm:h-[120px]' : 'h-[130px] sm:h-[174px]';
  const refLineBottomPct =
    referenceLinePct !== null ? Math.min(96, Math.max(4, (referenceLinePct / maxPct) * 100)) : null;

  const quotePrefix =
    formattedQuote && formattedQuote !== '—' ? formattedQuote.slice(0, -1) : '—';
  const quoteLast =
    formattedQuote && formattedQuote !== '—' ? formattedQuote.slice(-1) : '';

  const tail20 = recentDigits.slice(-20);

  return (
    <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3 sm:p-5">
      {/* Header row: Spot price & classic bar color legend */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pb-3.5 sm:pb-4 border-b border-[#1A241E]">
        <div className="flex items-baseline gap-2.5 sm:gap-3">
          <span className="text-[11px] sm:text-xs font-bold text-zinc-400">Live Spot</span>
          <span className="font-mono tabular-nums text-xl sm:text-3xl font-black tracking-tight text-white">
            {quotePrefix}
            {quoteLast && (
              <span
                className={
                  direction === 'up'
                    ? 'text-[#00C853]'
                    : direction === 'down'
                    ? 'text-[#EF4444]'
                    : 'text-[#FACC15]'
                }
              >
                {quoteLast}
              </span>
            )}
          </span>
          <span className="text-[11px] sm:text-xs font-mono tabular-nums text-zinc-500">
            {analysis.totalTicks} ticks
          </span>
        </div>

        {/* Clean unboxed legend */}
        <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 text-[11px] sm:text-xs font-bold text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-[#00C853] rounded-[2px] inline-block" />
            Most (#{analysis.mostDigit})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-[#2563EB] rounded-[2px] inline-block" />
            2nd (#{analysis.secondMostDigit})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-[#EAB308] rounded-[2px] inline-block" />
            Weak (#{analysis.weakDigit})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-[#DC2626] rounded-[2px] inline-block" />
            Least (#{analysis.leastDigit})
          </span>
        </div>
      </div>

      {/* Classic Old-Deriv Vertical Percentage Bars */}
      <div className="mt-4 sm:mt-5">
        {/* Top percentage readouts */}
        <div className="grid grid-cols-10 gap-1 sm:gap-2.5 mb-1.5">
          {analysis.stats.map((stat) => {
            const isCurrentTick = lastDigit === stat.digit;
            return (
              <div key={`pct-${stat.digit}`} className="text-center">
                <span
                  className={`font-mono tabular-nums text-[9px] sm:text-xs font-extrabold leading-none tracking-tighter sm:tracking-normal ${
                    isCurrentTick ? 'text-white' : ROLE_TEXT_CLASSES[stat.role]
                  }`}
                >
                  {stat.pct.toFixed(1)}
                  <span className="hidden sm:inline">%</span>
                </span>
              </div>
            );
          })}
        </div>

        {/* Bar track band with exact proportional threshold overlay */}
        <div className={`relative ${trackHeightClass}`}>
          {refLineBottomPct !== null && (
            <div
              className="pointer-events-none absolute left-0 right-0 z-10 border-t border-dashed border-[#FACC15]/80"
              style={{ bottom: `${refLineBottomPct}%` }}
            >
              <span className="absolute right-0 -top-3.5 text-[9px] sm:text-[10px] font-mono font-bold text-[#FACC15] bg-[#0B100D]/90 px-1">
                {referenceLinePct}%
              </span>
            </div>
          )}

          <div className="grid grid-cols-10 gap-1 sm:gap-2.5 h-full">
            {analysis.stats.map((stat) => {
              const isCurrentTick = lastDigit === stat.digit;
              const heightPct =
                analysis.totalTicks > 0
                  ? Math.max(5, Math.min(100, (stat.pct / maxPct) * 100))
                  : 5;

              return (
                <div
                  key={`bar-${stat.digit}`}
                  className="w-full h-full flex items-end justify-center bg-[#070A08] border border-[#17201A] rounded-t-sm overflow-hidden"
                >
                  <div
                    className={`w-full rounded-t-sm transition-all duration-150 ${ROLE_BAR_CLASSES[stat.role]} ${
                      isCurrentTick ? 'brightness-125' : 'opacity-90'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Digit boxes & role tags */}
        <div className="grid grid-cols-10 gap-1 sm:gap-2.5 mt-1.5 sm:mt-2">
          {analysis.stats.map((stat) => {
            const isCurrentTick = lastDigit === stat.digit;
            const isEntry = entryDigits.includes(stat.digit);
            const isBarrier = selectedBarrier === stat.digit;

            return (
              <div key={`box-${stat.digit}`} className="flex flex-col items-center">
                <div
                  className={`w-full py-1 sm:py-1.5 text-center rounded-sm border font-display font-black text-xs sm:text-base tabular-nums transition-colors duration-100 ${
                    isCurrentTick
                      ? 'bg-[#00C853] text-black border-[#00C853]'
                      : isEntry
                      ? 'bg-[#EAB308]/15 text-[#FACC15] border-[#EAB308]'
                      : isBarrier
                      ? 'bg-[#2563EB]/20 text-white border-[#3B82F6]'
                      : 'bg-[#0F1612] text-zinc-200 border-[#1E2A22]'
                  }`}
                >
                  {stat.digit}
                </div>
                <span
                  className={`mt-1 text-[8px] sm:text-[10px] font-black tracking-tighter sm:tracking-tight h-3.5 leading-none ${
                    isEntry
                      ? 'text-[#FACC15]'
                      : isBarrier
                      ? 'text-[#3B82F6]'
                      : ROLE_TEXT_CLASSES[stat.role]
                  }`}
                >
                  {isEntry ? 'ENTRY' : isBarrier ? 'BARR' : ROLE_TAG[stat.role]}
                </span>
              </div>
            );
          })}
        </div>

        {/* Smooth Live Moving Tick Cursor Track */}
        <div className="relative h-6 mt-1 border-t border-[#1A241E] overflow-hidden">
          {lastDigit !== null && (
            <div
              className="absolute top-0 left-0 w-[10%] flex flex-col items-center transition-transform duration-150 ease-out"
              style={{ transform: `translateX(${lastDigit * 100}%)` }}
              aria-label={`Tick cursor on digit ${lastDigit}`}
            >
              <div className="w-0 h-0 border-l-[6px] border-r-[6px] border-b-[7px] border-l-transparent border-r-transparent border-b-[#00C853] mt-0.5" />
              <span className="text-[9px] font-mono font-black text-[#00C853] leading-none mt-0.5">
                {lastDigit}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Even / Odd Split Bar & Last 20 Ticks Tape */}
      {!compact && (
        <div className="mt-4 pt-4 border-t border-[#1A241E] space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs font-black tabular-nums mb-1.5">
              <span className="text-[#00C853]">EVEN {analysis.evenPct.toFixed(1)}%</span>
              <span className="text-zinc-400 font-semibold">Parity Balance</span>
              <span className="text-[#EF4444]">ODD {analysis.oddPct.toFixed(1)}%</span>
            </div>
            <div className="w-full h-2.5 bg-[#DC2626]/80 rounded-sm overflow-hidden flex">
              <div
                className="h-full bg-[#00C853] transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, analysis.evenPct))}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="text-[11px] font-bold text-zinc-500 whitespace-nowrap shrink-0">
              Last {tail20.length}:
            </span>
            <div className="flex items-center gap-1">
              {tail20.map((d, idx) => {
                const isLatest = idx === tail20.length - 1;
                const isEven = d % 2 === 0;
                return (
                  <span
                    key={`${idx}-${d}`}
                    className={`w-6 h-6 flex items-center justify-center font-mono text-xs font-black rounded-sm tabular-nums shrink-0 ${
                      isLatest
                        ? 'bg-[#00C853] text-black'
                        : isEven
                        ? 'bg-[#0F1B14] text-[#4ADE80] border border-[#1E3326]'
                        : 'bg-[#1D1111] text-[#F87171] border border-[#331D1D]'
                    }`}
                  >
                    {d}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
