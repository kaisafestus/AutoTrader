import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Play, Square, XCircle } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import {
  computeDigitAnalysis,
  evaluateOverUnderStrategy,
  scanOverUnderMarkets,
} from '../lib/strategies';
import { DERIV_MARKETS, getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';
import { DigitBarChart } from '../components/DigitBarChart';
import { MarketSelector } from '../components/MarketSelector';
import type { OverUnderMode } from '../types/deriv';

interface OverUnderPanelProps {
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  initialMode?: OverUnderMode;
}

const MODE_OPTIONS: Array<{ key: OverUnderMode; label: string; rule: string }> = [
  { key: 'over1', label: 'Over 1', rule: 'Digits 0 & 1 < 10% · Entry on 0 or 1' },
  { key: 'under8', label: 'Under 8', rule: 'Digits 8 & 9 < 10% · Entry on 8 or 9' },
  { key: 'over2', label: 'Over 2', rule: 'Digits 0, 1 & 2 < 10% · Entry on 1, 2, or 3' },
];

export const OverUnderPanel: React.FC<OverUnderPanelProps> = ({
  selectedSymbol,
  onSelectSymbol,
  initialMode = 'over1',
}) => {
  const { markets, subscribeLiveTick, settings, executeTrade, trades } = useDeriv();

  const [mode, setMode] = useState<OverUnderMode>(initialMode);
  const [autoPickMarket, setAutoPickMarket] = useState<boolean>(true);
  const [stake, setStake] = useState<number>(settings.defaultStake);
  const [duration, setDuration] = useState<number>(settings.defaultDuration);
  const [takeProfit, setTakeProfit] = useState<number>(settings.takeProfit);
  const [stopLoss, setStopLoss] = useState<number>(settings.stopLoss);
  const [martingale, setMartingale] = useState<number>(settings.martingaleMultiplier);
  const [autoRunning, setAutoRunning] = useState(false);
  const [botProfit, setBotProfit] = useState(0);
  const [botStatus, setBotStatus] = useState(
    'Select Over 1, Under 8, or Over 2 and click Load Auto Trader.'
  );
  const [lastError, setLastError] = useState<string | null>(null);

  const autoRunningRef = useRef(false);
  const inFlightRef = useRef(false);
  const botProfitRef = useRef(0);
  const currentStakeRef = useRef(stake);
  const lastHandledTickRef = useRef<number>(-1);
  const cooldownRef = useRef<number>(0);

  // Live synchronous mirror of all 17 markets' digit buffers so cross-market scanning never waits for React render
  const liveMarketCacheRef = useRef<Record<string, { digits: number[]; lastDigit: number | null; tickCount: number }>>({});
  for (const m of DERIV_MARKETS) {
    const st = markets[m.symbol];
    if (st && st.digits.length > 0) {
      const existing = liveMarketCacheRef.current[m.symbol];
      if (!existing || st.tickCount >= existing.tickCount) {
        liveMarketCacheRef.current[m.symbol] = {
          digits: st.digits,
          lastDigit: st.lastDigit,
          tickCount: st.tickCount,
        };
      }
    }
  }

  const configRef = useRef({
    selectedSymbol,
    mode,
    autoPickMarket,
    stake,
    duration,
    takeProfit,
    stopLoss,
    martingale,
    tickWindow: settings.tickWindow,
    cooldownTicks: settings.cooldownTicks,
    executeTrade,
    onSelectSymbol,
  });
  configRef.current = {
    selectedSymbol,
    mode,
    autoPickMarket,
    stake,
    duration,
    takeProfit,
    stopLoss,
    martingale,
    tickWindow: settings.tickWindow,
    cooldownTicks: settings.cooldownTicks,
    executeTrade,
    onSelectSymbol,
  };

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    lastHandledTickRef.current = -1;
  }, [selectedSymbol]);

  useEffect(() => {
    if (!autoRunning) currentStakeRef.current = stake;
  }, [stake, autoRunning]);

  const market = markets[selectedSymbol];
  const analysis = useMemo(
    () => computeDigitAnalysis(market?.digits ?? [], settings.tickWindow),
    [market?.digits, settings.tickWindow]
  );

  const evaluation = useMemo(
    () => evaluateOverUnderStrategy(analysis, mode),
    [analysis, mode]
  );

  const scannedMarkets = useMemo(
    () => scanOverUnderMarkets(markets, mode, settings.tickWindow),
    [markets, mode, settings.tickWindow]
  );

  const qualifiedCount = useMemo(
    () => scannedMarkets.filter((r) => r.eval.isValid).length,
    [scannedMarkets]
  );

  const findBestLiveMarket = (targetMode: OverUnderMode, tickWindow: number) => {
    let best: {
      symbol: string;
      digits: number[];
      lastDigit: number;
      tickCount: number;
      avgPct: number;
      entryHitNow: boolean;
    } | null = null;

    for (const m of DERIV_MARKETS) {
      const cached = liveMarketCacheRef.current[m.symbol];
      if (!cached || cached.digits.length < 20 || cached.lastDigit === null) continue;
      const an = computeDigitAnalysis(cached.digits, tickWindow);
      const ev = evaluateOverUnderStrategy(an, targetMode);
      if (!ev.isValid) continue;

      const avgPct =
        ev.watchedPcts.reduce((sum, w) => sum + w.pct, 0) / ev.watchedPcts.length;
      const entryHitNow = ev.entryDigits.includes(cached.lastDigit);

      if (
        !best ||
        (entryHitNow && !best.entryHitNow) ||
        (entryHitNow === best.entryHitNow && avgPct < best.avgPct)
      ) {
        best = {
          symbol: m.symbol,
          digits: cached.digits,
          lastDigit: cached.lastDigit,
          tickCount: cached.tickCount,
          avgPct,
          entryHitNow,
        };
      }
    }
    return best;
  };

  // Auto-select a qualifying market when switching Over/Under mode if autoPickMarket is enabled
  const handleSelectMode = (nextMode: OverUnderMode) => {
    setMode(nextMode);
    if (autoPickMarket && !autoRunning) {
      const currentDigits = liveMarketCacheRef.current[selectedSymbol]?.digits ?? [];
      const currentValid =
        currentDigits.length >= 20 &&
        evaluateOverUnderStrategy(computeDigitAnalysis(currentDigits, settings.tickWindow), nextMode)
          .isValid;
      if (!currentValid) {
        const best = findBestLiveMarket(nextMode, settings.tickWindow);
        if (best) {
          onSelectSymbol(best.symbol);
        }
      }
    }
  };

  const evaluateAndExecuteRef = useRef<(digits: number[], tickCount: number, lastDigit: number, symbol: string) => void>(() => {});
  evaluateAndExecuteRef.current = (
    digits: number[],
    tickCount: number,
    lastDigit: number,
    tickSymbol: string
  ) => {
    if (!autoRunningRef.current) return;
    const cfg = configRef.current;

    if (tickSymbol !== cfg.selectedSymbol) return;
    if (tickCount === lastHandledTickRef.current) return;

    if (cfg.takeProfit > 0 && botProfitRef.current >= cfg.takeProfit) {
      autoRunningRef.current = false;
      setAutoRunning(false);
      setBotStatus(`Take Profit reached (+$${botProfitRef.current.toFixed(2)}). Auto Trader stopped.`);
      return;
    }
    if (cfg.stopLoss > 0 && botProfitRef.current <= -Math.abs(cfg.stopLoss)) {
      autoRunningRef.current = false;
      setAutoRunning(false);
      setBotStatus(`Stop Loss reached ($${botProfitRef.current.toFixed(2)}). Auto Trader stopped.`);
      return;
    }

    if (inFlightRef.current) return;
    lastHandledTickRef.current = tickCount;

    if (cooldownRef.current > 0) {
      cooldownRef.current -= 1;
      setBotStatus(`Cooldown (${cooldownRef.current + 1} tick remaining)...`);
      return;
    }

    const liveAnalysis = computeDigitAnalysis(digits, cfg.tickWindow);
    const liveEval = evaluateOverUnderStrategy(liveAnalysis, cfg.mode);

    if (!liveEval.isValid) {
      // When AI auto-scan is enabled, switch immediately to another qualifying market if one exists
      if (cfg.autoPickMarket) {
        const alt = findBestLiveMarket(cfg.mode, cfg.tickWindow);
        if (alt && alt.symbol !== cfg.selectedSymbol) {
          configRef.current.selectedSymbol = alt.symbol;
          lastHandledTickRef.current = -1;
          cfg.onSelectSymbol(alt.symbol);
          const altName = MARKET_BY_SYMBOL[alt.symbol]?.shortName || alt.symbol;
          setBotStatus(
            `AI switched to ${altName} (${liveEval.label} qualified, avg ${alt.avgPct.toFixed(1)}%).`
          );
          evaluateAndExecuteRef.current(alt.digits, alt.tickCount, alt.lastDigit, alt.symbol);
          return;
        }
      }
      setBotStatus(
        cfg.autoPickMarket
          ? `Scanning all ${DERIV_MARKETS.length} markets for ${liveEval.label} (<10% on digits ${liveEval.watchedDigits.join(', ')})...`
          : `Monitoring ${cfg.selectedSymbol}: ${liveEval.reason}`
      );
      return;
    }

    if (liveEval.entryDigits.includes(lastDigit)) {
      inFlightRef.current = true;
      setLastError(null);
      const tradeStake = currentStakeRef.current;
      const shortName = MARKET_BY_SYMBOL[cfg.selectedSymbol]?.shortName || cfg.selectedSymbol;
      setBotStatus(
        `Tick cursor touched entry digit ${lastDigit} on ${shortName}! Opening ${liveEval.label} (barrier ${liveEval.barrier}, $${tradeStake.toFixed(2)})...`
      );

      let settled = false;
      const safetyTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          inFlightRef.current = false;
          setBotStatus('Previous contract timed out waiting for settlement. Re-armed for next touch.');
        }
      }, Math.max(15000, cfg.duration * 4500));

      void cfg
        .executeTrade({
          symbol: cfg.selectedSymbol,
          contractType: liveEval.contractType,
          barrier: liveEval.barrier,
          stake: tradeStake,
          duration: cfg.duration,
          source: 'Over / Under',
          entryDigit: lastDigit,
        })
        .then((res) => {
          window.clearTimeout(safetyTimer);
          settled = true;
          inFlightRef.current = false;
          cooldownRef.current = Math.max(0, cfg.cooldownTicks);

          if (res.status === 'won') {
            const nextProfit = Number((botProfitRef.current + res.profit).toFixed(2));
            botProfitRef.current = nextProfit;
            setBotProfit(nextProfit);
            currentStakeRef.current = cfg.stake;
            setBotStatus(`WON +$${res.profit.toFixed(2)} (exit #${res.exitDigit ?? '—'}). Waiting for next touch.`);
          } else if (res.status === 'lost') {
            const nextProfit = Number((botProfitRef.current + res.profit).toFixed(2));
            botProfitRef.current = nextProfit;
            setBotProfit(nextProfit);
            currentStakeRef.current =
              cfg.martingale > 1 ? Number((tradeStake * cfg.martingale).toFixed(2)) : cfg.stake;
            setBotStatus(
              `LOST $${res.profit.toFixed(2)} (exit #${res.exitDigit ?? '—'}). Next stake $${currentStakeRef.current.toFixed(2)}.`
            );
          } else if (res.status === 'error') {
            const msg = res.errorMessage || 'Trade rejected by Deriv.';
            setLastError(msg);
            setBotStatus(`Trade error: ${msg}`);
          }
        })
        .catch((err) => {
          window.clearTimeout(safetyTimer);
          settled = true;
          inFlightRef.current = false;
          const msg = err instanceof Error ? err.message : 'Trade execution failed.';
          setLastError(msg);
          setBotStatus(`Trade error: ${msg}`);
        });
    } else {
      const shortName = MARKET_BY_SYMBOL[cfg.selectedSymbol]?.shortName || cfg.selectedSymbol;
      setBotStatus(
        `ARMED ${liveEval.label} on ${shortName} — Digits ${liveEval.watchedDigits.join(', ')} < 10%. Waiting for tick cursor on ${liveEval.entryDigits.join(', ')} (current: ${lastDigit}).`
      );
    }
  };

  useEffect(() => {
    if (!autoRunning) return;
    const unsubscribe = subscribeLiveTick((ev) => {
      liveMarketCacheRef.current[ev.symbol] = {
        digits: ev.digits,
        lastDigit: ev.lastDigit,
        tickCount: ev.tickCount,
      };
      const cfg = configRef.current;

      // If AI auto-pick is enabled and the currently selected market isn't valid yet,
      // check whether the incoming tick made THIS market newly qualify and lock onto it!
      if (ev.symbol !== cfg.selectedSymbol) {
        if (!cfg.autoPickMarket || inFlightRef.current) return;
        const curDigits = liveMarketCacheRef.current[cfg.selectedSymbol]?.digits ?? [];
        const curValid =
          curDigits.length >= 20 &&
          evaluateOverUnderStrategy(computeDigitAnalysis(curDigits, cfg.tickWindow), cfg.mode)
            .isValid;
        if (!curValid && ev.digits.length >= 20) {
          const evEval = evaluateOverUnderStrategy(
            computeDigitAnalysis(ev.digits, cfg.tickWindow),
            cfg.mode
          );
          if (evEval.isValid) {
            configRef.current.selectedSymbol = ev.symbol;
            lastHandledTickRef.current = -1;
            cfg.onSelectSymbol(ev.symbol);
            evaluateAndExecuteRef.current(ev.digits, ev.tickCount, ev.lastDigit, ev.symbol);
          }
        }
        return;
      }

      evaluateAndExecuteRef.current(ev.digits, ev.tickCount, ev.lastDigit, ev.symbol);
    });
    return () => {
      unsubscribe();
    };
  }, [autoRunning, subscribeLiveTick]);

  useEffect(() => {
    return () => {
      autoRunningRef.current = false;
    };
  }, []);

  const handleToggleAuto = () => {
    if (autoRunning) {
      autoRunningRef.current = false;
      inFlightRef.current = false;
      setAutoRunning(false);
      setBotStatus('Auto Trader stopped by user.');
    } else {
      currentStakeRef.current = stake;
      botProfitRef.current = 0;
      inFlightRef.current = false;
      setLastError(null);
      setBotProfit(0);
      cooldownRef.current = 0;
      lastHandledTickRef.current = -1;
      autoRunningRef.current = true;
      setAutoRunning(true);

      let targetSymbol = selectedSymbol;
      let targetDigits = market?.digits ?? [];
      let targetLastDigit = market?.lastDigit ?? null;
      let targetTickCount = market?.tickCount ?? 0;

      // AI Cross-Market Scan on Load Auto Trader: pick the strongest qualifying market automatically
      if (autoPickMarket) {
        const best = findBestLiveMarket(mode, settings.tickWindow);
        if (best) {
          targetSymbol = best.symbol;
          targetDigits = best.digits;
          targetLastDigit = best.lastDigit;
          targetTickCount = best.tickCount;
          if (best.symbol !== selectedSymbol) {
            configRef.current.selectedSymbol = best.symbol;
            onSelectSymbol(best.symbol);
          }
        }
      }

      if (targetLastDigit !== null && targetDigits.length >= 20) {
        evaluateAndExecuteRef.current(targetDigits, targetTickCount, targetLastDigit, targetSymbol);
      } else {
        setBotStatus(
          evaluation.isValid
            ? `ARMED ${evaluation.label} — Waiting for tick cursor on ${evaluation.entryDigits.join(', ')}.`
            : `Scanning all ${DERIV_MARKETS.length} markets for ${evaluation.label} (<10% on ${evaluation.watchedDigits.join(', ')})...`
        );
      }
    }
  };

  const handleManualTrade = () => {
    void executeTrade({
      symbol: selectedSymbol,
      contractType: evaluation.contractType,
      barrier: evaluation.barrier,
      stake,
      duration,
      source: 'Manual',
      entryDigit: market?.lastDigit ?? null,
    });
  };

  const ouTrades = useMemo(
    () =>
      trades
        .filter(
          (t) =>
            t.source === 'Over / Under' ||
            t.contractType === 'DIGITOVER' ||
            t.contractType === 'DIGITUNDER'
        )
        .slice(0, 12),
    [trades]
  );

  return (
    <div className="space-y-5">
      <MarketSelector selectedSymbol={selectedSymbol} onSelectSymbol={onSelectSymbol} />

      {/* 3-Strategy Mode Selector */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
        {MODE_OPTIONS.map((opt) => {
          const active = mode === opt.key;
          const ev = evaluateOverUnderStrategy(analysis, opt.key);
          return (
            <button
              key={opt.key}
              type="button"
              disabled={autoRunning}
              onClick={() => handleSelectMode(opt.key)}
              className={`text-left p-2.5 sm:p-4 rounded-lg border transition-colors ${
                active
                  ? 'bg-[#0F2417] border-[#00C853]'
                  : 'bg-[#0B100D] border-[#1E2A22] hover:border-[#2E4235]'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                <span className="text-sm sm:text-base font-black text-white font-display">
                  {opt.label}
                </span>
                <span
                  className={`text-[10px] sm:text-[11px] font-mono font-black ${
                    ev.isValid ? 'text-[#00C853]' : 'text-zinc-500'
                  }`}
                >
                  {ev.isValid ? 'QUALIFIED' : 'WAIT'}
                </span>
              </div>
              <p className="hidden md:block text-xs text-zinc-400 mt-1">{opt.rule}</p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Top-Left on Desktop / 1st on Mobile: Digit Bar Chart with 10% Threshold Line */}
        <div className="order-1 xl:col-start-1 xl:col-span-8 xl:row-start-1">
          <DigitBarChart
            analysis={analysis}
            lastDigit={market?.lastDigit ?? null}
            recentDigits={market?.digits ?? []}
            formattedQuote={market?.formattedQuote ?? '—'}
            direction={market?.direction ?? 'flat'}
            entryDigits={evaluation.entryDigits}
            selectedBarrier={Number(evaluation.barrier)}
            referenceLinePct={10}
          />
        </div>

        {/* Bottom-Left on Desktop / 3rd on Mobile: Breakdown & Cross-Market Scanner */}
        <div className="order-3 xl:col-start-1 xl:col-span-8 xl:row-start-2 space-y-4">
          <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1A241E]">
              <div>
                <h3 className="text-sm font-black text-white">
                  {evaluation.label} — Contract Barrier {evaluation.barrier} ({evaluation.contractType})
                </h3>
                <p className="text-[11px] font-bold text-zinc-400 mt-0.5">
                  Condition: Digits {evaluation.watchedDigits.join(', ')} &lt; 10% · Entry Cursor:{' '}
                  <span className="text-[#FACC15] font-mono font-black">
                    {evaluation.entryDigits.join(', ')}
                  </span>
                </p>
              </div>
              <span
                className={`text-xs font-mono font-black ${
                  evaluation.isValid ? 'text-[#00C853]' : 'text-zinc-400'
                }`}
              >
                {evaluation.isValid ? 'QUALIFIED · READY' : 'WAITING < 10%'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {evaluation.watchedPcts.map((w) => (
                <div
                  key={w.digit}
                  className={`rounded-md p-3 border flex items-center justify-between ${
                    w.belowTen
                      ? 'bg-[#081A10] border-[#00C853]/40'
                      : 'bg-[#050706] border-[#1A241E]'
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-zinc-400">Digit {w.digit}</p>
                    <p
                      className={`text-xl font-black font-mono tabular-nums mt-0.5 ${
                        w.belowTen ? 'text-[#00C853]' : 'text-[#EF4444]'
                      }`}
                    >
                      {w.pct.toFixed(1)}%
                    </p>
                  </div>
                  {w.belowTen ? (
                    <CheckCircle2 className="w-5 h-5 text-[#00C853]" />
                  ) : (
                    <XCircle className="w-5 h-5 text-[#EF4444]" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Cross-Market AI Scanner for current Over/Under Strategy */}
          <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1A241E] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-white">
                  AI Market Scanner — {evaluation.label} ({qualifiedCount}/{DERIV_MARKETS.length} Qualified)
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Scans all Deriv indices for digits {evaluation.watchedDigits.join(', ')} &lt; 10% · Click any row to lock
                </p>
              </div>
              {qualifiedCount > 0 && (
                <button
                  type="button"
                  disabled={autoRunning}
                  onClick={() => {
                    const best = scannedMarkets[0];
                    if (best?.eval.isValid) onSelectSymbol(best.symbol);
                  }}
                  className="px-2.5 py-1 bg-[#0F2417] hover:bg-[#163622] border border-[#1F4A2F] text-[#4ADE80] text-[11px] font-black rounded-md disabled:opacity-50"
                >
                  Select Best ({scannedMarkets[0]?.shortName})
                </button>
              )}
            </div>
            {/* Mobile AI Market Scanner Cards */}
            <div className="md:hidden divide-y divide-[#17201A] max-h-[300px] overflow-y-auto">
              {scannedMarkets.map((row) => {
                const isCurrent = row.symbol === selectedSymbol;
                return (
                  <button
                    key={`m-${row.symbol}`}
                    type="button"
                    disabled={autoRunning}
                    onClick={() => {
                      if (!autoRunning) onSelectSymbol(row.symbol);
                    }}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 transition-colors ${
                      isCurrent ? 'bg-[#102016]' : 'hover:bg-[#101813]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white truncate">{row.name}</p>
                      <p className="text-[11px] font-mono mt-0.5 flex flex-wrap gap-x-2">
                        {row.eval.watchedPcts.map((w) => (
                          <span key={w.digit} className={w.belowTen ? 'text-[#00C853]' : 'text-[#EF4444]'}>
                            #{w.digit}:{w.pct.toFixed(1)}%
                          </span>
                        ))}
                      </p>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <p
                        className={`text-xs font-black ${
                          row.entryHitNow
                            ? 'text-[#FACC15]'
                            : row.eval.isValid
                            ? 'text-[#00C853]'
                            : 'text-zinc-500'
                        }`}
                      >
                        {row.tickCount < 20
                          ? 'LOAD'
                          : row.entryHitNow
                          ? 'ENTRY HIT'
                          : row.eval.isValid
                          ? 'QUALIFIED'
                          : 'WAIT'}
                      </p>
                      <p className="text-[11px] text-zinc-400">Tick #{row.lastDigit ?? '—'}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desktop AI Market Scanner Table */}
            <div className="hidden md:block overflow-x-auto max-h-[260px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E] sticky top-0">
                  <tr>
                    <th className="py-2 px-4 font-black">Market</th>
                    <th className="py-2 px-3 font-black">Watched Digits (&lt;10%)</th>
                    <th className="py-2 px-3 font-black text-right">Last Digit</th>
                    <th className="py-2 px-4 font-black text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                  {scannedMarkets.map((row) => {
                    const isCurrent = row.symbol === selectedSymbol;
                    return (
                      <tr
                        key={row.symbol}
                        onClick={() => {
                          if (!autoRunning) onSelectSymbol(row.symbol);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isCurrent ? 'bg-[#102016]' : 'hover:bg-[#101813]'
                        }`}
                      >
                        <td className="py-2 px-4 font-sans font-bold text-white whitespace-nowrap">
                          {row.name}
                        </td>
                        <td className="py-2 px-3 text-[11px] whitespace-nowrap">
                          {row.eval.watchedPcts.map((w, idx) => (
                            <span key={w.digit}>
                              {idx > 0 && <span className="text-zinc-600 mx-1.5">·</span>}
                              <span className={w.belowTen ? 'text-[#00C853]' : 'text-[#EF4444]'}>
                                #{w.digit}: {w.pct.toFixed(1)}%
                              </span>
                            </span>
                          ))}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-black ${
                            row.entryHitNow ? 'text-[#FACC15]' : 'text-zinc-200'
                          }`}
                        >
                          {row.lastDigit ?? '—'}
                          {row.entryHitNow && <span className="ml-1 text-[10px]">HIT</span>}
                        </td>
                        <td
                          className={`py-2 px-4 text-right font-black ${
                            row.entryHitNow
                              ? 'text-[#FACC15]'
                              : row.eval.isValid
                              ? 'text-[#00C853]'
                              : 'text-zinc-500'
                          }`}
                        >
                          {row.tickCount < 20
                            ? 'LOADING'
                            : row.entryHitNow
                            ? 'ENTRY HIT'
                            : row.eval.isValid
                            ? 'QUALIFIED'
                            : 'WAIT'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right on Desktop / 2nd on Mobile: Controls */}
        <div className="order-2 xl:col-start-9 xl:col-span-4 xl:row-start-1 xl:row-span-2 bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-black text-white">{evaluation.label} Bot</h3>
            <span className="font-mono text-xs font-black tabular-nums text-zinc-400">
              P&L:{' '}
              <span
                className={
                  botProfit > 0 ? 'text-[#00C853]' : botProfit < 0 ? 'text-[#EF4444]' : 'text-white'
                }
              >
                {botProfit >= 0 ? '+' : ''}${botProfit.toFixed(2)}
              </span>
            </span>
          </div>

          <div className="bg-[#050706] border border-[#1A241E] rounded-md px-3.5 py-2.5 space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Contract</span>
              <span className="text-[#00C853] font-black">
                {evaluation.contractType} · {evaluation.barrier}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Entry Cursor</span>
              <span className="text-[#FACC15] font-black">
                Digits {evaluation.entryDigits.join(', ')}
              </span>
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
            <span className="font-bold text-zinc-300">
              AI auto-select qualifying market ({qualifiedCount} ready)
            </span>
            <input
              type="checkbox"
              disabled={autoRunning}
              checked={autoPickMarket}
              onChange={(e) => setAutoPickMarket(e.target.checked)}
              className="accent-[#00C853] w-4 h-4"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">Stake ($)</label>
              <input
                type="number"
                min={0.35}
                step={0.5}
                disabled={autoRunning}
                value={stake}
                onChange={(e) => setStake(Math.max(0.35, Number(e.target.value) || 1))}
                className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">Ticks (1–10)</label>
              <input
                type="number"
                min={1}
                max={10}
                step={1}
                disabled={autoRunning}
                value={duration}
                onChange={(e) => setDuration(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">Take Profit ($)</label>
              <input
                type="number"
                min={0}
                step={1}
                disabled={autoRunning}
                value={takeProfit}
                onChange={(e) => setTakeProfit(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">Stop Loss ($)</label>
              <input
                type="number"
                min={0}
                step={1}
                disabled={autoRunning}
                value={stopLoss}
                onChange={(e) => setStopLoss(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1">
              Martingale Multiplier (1 = off)
            </label>
            <input
              type="number"
              min={1}
              max={5}
              step={0.1}
              disabled={autoRunning}
              value={martingale}
              onChange={(e) => setMartingale(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>

          <button
            type="button"
            onClick={handleToggleAuto}
            className={`w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-black rounded-md transition-colors ${
              autoRunning
                ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                : 'bg-[#00C853] hover:bg-[#16A34A] text-black'
            }`}
          >
            {autoRunning ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            {autoRunning ? 'Stop Auto Trader' : 'Load Auto Trader'}
          </button>

          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 text-xs font-semibold text-zinc-300 leading-relaxed">
            {botStatus}
          </div>

          {lastError && (
            <div className="bg-[#1F1010] border border-[#EF4444]/50 rounded-md p-2.5 text-[11px] font-bold text-[#FCA5A5] leading-snug">
              Last trade error: {lastError}
            </div>
          )}

          <button
            type="button"
            onClick={handleManualTrade}
            className="w-full py-2.5 bg-[#121D16] hover:bg-[#192A20] border border-[#263C2E] text-white text-xs font-black rounded-md"
          >
            Manual Buy {evaluation.label}
          </button>
        </div>
      </div>

      {/* History */}
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#1A241E] flex items-center justify-between">
          <h3 className="text-sm font-black text-white">Over / Under Trade History</h3>
          <span className="text-xs font-mono text-zinc-500">{ouTrades.length} records</span>
        </div>

        {/* Mobile History Cards */}
        <div className="md:hidden divide-y divide-[#17201A]">
          {ouTrades.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">No Over / Under trades yet.</p>
          ) : (
            ouTrades.map((t) => (
              <div key={`m-${t.id}`} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-black text-white truncate">
                    {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol} ·{' '}
                    {getContractLabel(t.contractType, t.barrier)}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                    #{t.entryDigit ?? '—'} → #{t.exitDigit ?? '—'} · ${t.stake.toFixed(2)} ·{' '}
                    {new Date(t.timestamp).toLocaleTimeString()}
                  </p>
                </div>
                <span
                  className={`font-mono tabular-nums font-black shrink-0 ${
                    t.status === 'won'
                      ? 'text-[#00C853]'
                      : t.status === 'lost' || t.status === 'error'
                      ? 'text-[#EF4444]'
                      : 'text-[#FACC15]'
                  }`}
                >
                  {t.status === 'open'
                    ? 'OPEN'
                    : t.status === 'error'
                    ? 'ERR'
                    : `${t.profit >= 0 ? '+' : ''}$${t.profit.toFixed(2)}`}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Desktop History Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
              <tr>
                <th className="py-2.5 px-4 font-black">Time</th>
                <th className="py-2.5 px-4 font-black">Market</th>
                <th className="py-2.5 px-4 font-black">Contract</th>
                <th className="py-2.5 px-4 font-black text-right">Entry → Exit</th>
                <th className="py-2.5 px-4 font-black text-right">Stake</th>
                <th className="py-2.5 px-4 font-black text-right">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
              {ouTrades.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-zinc-500 font-sans">
                    No Over / Under trades yet.
                  </td>
                </tr>
              ) : (
                ouTrades.map((t) => (
                  <tr key={t.id} className="hover:bg-[#101813]">
                    <td className="py-2.5 px-4 text-zinc-400">
                      {new Date(t.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4 text-white font-sans font-bold">
                      {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol}
                    </td>
                    <td className="py-2.5 px-4 text-zinc-200 font-bold">
                      {getContractLabel(t.contractType, t.barrier)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-300">
                      #{t.entryDigit ?? '—'} → #{t.exitDigit ?? '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-300">${t.stake.toFixed(2)}</td>
                    <td
                      className={`py-2.5 px-4 text-right font-black ${
                        t.status === 'won'
                          ? 'text-[#00C853]'
                          : t.status === 'lost' || t.status === 'error'
                          ? 'text-[#EF4444]'
                          : 'text-[#FACC15]'
                      }`}
                    >
                      {t.status === 'open'
                        ? 'OPEN'
                        : t.status === 'error'
                        ? 'ERROR'
                        : `${t.profit >= 0 ? '+' : ''}$${t.profit.toFixed(2)}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
