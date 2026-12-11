import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Play, Square, XCircle } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import {
  computeDigitAnalysis,
  evaluateEvenOddStrategy,
  evaluateEvnSwitchPattern,
  formatParityPattern,
  type EvnSwitchFilterMode,
} from '../lib/strategies';
import { getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';
import { DigitBarChart } from '../components/DigitBarChart';
import { MarketSelector } from '../components/MarketSelector';

type EvenOddMode = 'even' | 'odd' | 'switch';

interface EvenOddPanelProps {
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  initialSide?: EvenOddMode;
}

export const EvenOddPanel: React.FC<EvenOddPanelProps> = ({
  selectedSymbol,
  onSelectSymbol,
  initialSide = 'even',
}) => {
  const { markets, subscribeLiveTick, settings, executeTrade, trades } = useDeriv();

  const [side, setSide] = useState<EvenOddMode>(initialSide);
  const [switchFilterMode, setSwitchFilterMode] = useState<EvnSwitchFilterMode>('instant-switch');
  const [minPatternConfidence, setMinPatternConfidence] = useState<number>(52);
  const [stake, setStake] = useState<number>(settings.defaultStake);
  const [duration, setDuration] = useState<number>(settings.defaultDuration);
  const [takeProfit, setTakeProfit] = useState<number>(settings.takeProfit);
  const [stopLoss, setStopLoss] = useState<number>(settings.stopLoss);
  const [martingale, setMartingale] = useState<number>(settings.martingaleMultiplier);
  const [autoRunning, setAutoRunning] = useState(false);
  const [botStatus, setBotStatus] = useState<string>('Idle — select a market and click Load Auto Trader.');
  const [lastError, setLastError] = useState<string | null>(null);
  const [botProfit, setBotProfit] = useState<number>(0);

  const autoRunningRef = useRef(false);
  const buyInFlightRef = useRef(false);
  const openContractsRef = useRef(0);
  const botProfitRef = useRef(0);
  const currentStakeRef = useRef(stake);
  const lastHandledTickRef = useRef<number>(-1);
  const latestTickSnapshotRef = useRef<{ digits: number[]; tickCount: number; lastDigit: number } | null>(null);
  const cooldownRef = useRef<number>(0);

  const configRef = useRef({
    selectedSymbol,
    side,
    switchFilterMode,
    minPatternConfidence,
    stake,
    duration,
    takeProfit,
    stopLoss,
    martingale,
    tickWindow: settings.tickWindow,
    cooldownTicks: settings.cooldownTicks,
    executeTrade,
  });
  configRef.current = {
    selectedSymbol,
    side,
    switchFilterMode,
    minPatternConfidence,
    stake,
    duration,
    takeProfit,
    stopLoss,
    martingale,
    tickWindow: settings.tickWindow,
    cooldownTicks: settings.cooldownTicks,
    executeTrade,
  };

  useEffect(() => {
    setSide(initialSide);
  }, [initialSide]);

  useEffect(() => {
    lastHandledTickRef.current = -1;
    latestTickSnapshotRef.current = null;
  }, [selectedSymbol]);

  useEffect(() => {
    if (!autoRunning) {
      currentStakeRef.current = stake;
    }
  }, [stake, autoRunning]);

  const market = markets[selectedSymbol];
  const analysis = useMemo(
    () => computeDigitAnalysis(market?.digits ?? [], settings.tickWindow),
    [market?.digits, settings.tickWindow]
  );

  const evaluation = useMemo(
    () => evaluateEvenOddStrategy(analysis, side === 'odd' ? 'odd' : 'even'),
    [analysis, side]
  );

  // Evn Switch Pattern Memory evaluation: registers 2..5 tick E/O patterns & matches live sequence
  const switchEval = useMemo(
    () =>
      evaluateEvnSwitchPattern(
        market?.digits ?? [],
        minPatternConfidence,
        switchFilterMode
      ),
    [market?.digits, minPatternConfidence, switchFilterMode]
  );

  // Synchronous zero-delay evaluator invoked directly on live WebSocket tick arrival
  const evaluateAndExecuteRef = useRef<(digits: number[], tickCount: number, lastDigit: number) => void>(() => {});
  evaluateAndExecuteRef.current = (digits: number[], tickCount: number, lastDigit: number) => {
    if (!autoRunningRef.current) return;
    latestTickSnapshotRef.current = { digits, tickCount, lastDigit };

    if (tickCount === lastHandledTickRef.current) return;

    const cfg = configRef.current;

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

    // Never send overlapping buy requests simultaneously
    if (buyInFlightRef.current) return;

    // For 1-tick flat-stake Evn Switch, open immediately on every aligned new tick without
    // stalling behind Deriv's delayed is_sold message (which often arrives 150-400ms after the next tick).
    // For multi-tick duration or martingale > 1, wait for the previous position to settle first.
    const canFireWithoutWaitingSettlement =
      cfg.side === 'switch' && cfg.duration === 1 && cfg.martingale <= 1;

    if (!canFireWithoutWaitingSettlement && openContractsRef.current > 0) {
      return;
    }

    const launchTrade = (
      contractType: 'DIGITEVEN' | 'DIGITODD',
      entryDigit: number,
      bannerText: string,
      applyCooldown: boolean
    ) => {
      lastHandledTickRef.current = tickCount;
      buyInFlightRef.current = true;
      openContractsRef.current += 1;
      setLastError(null);
      const tradeStake = currentStakeRef.current;
      setBotStatus(bannerText);

      // Safety unlock in case Deriv drops a buy ack or settlement frame
      let settled = false;
      const buyUnlockTimer = window.setTimeout(() => {
        buyInFlightRef.current = false;
      }, 6000);

      const settlementTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          buyInFlightRef.current = false;
          openContractsRef.current = Math.max(0, openContractsRef.current - 1);
          setBotStatus('Previous contract timed out waiting for settlement. Re-armed for next alignment.');
        }
      }, Math.max(15000, cfg.duration * 4500));

      void cfg
        .executeTrade({
          symbol: cfg.selectedSymbol,
          contractType,
          stake: tradeStake,
          duration: cfg.duration,
          source: 'Even / Odd',
          entryDigit,
          onBuyConfirmed: () => {
            window.clearTimeout(buyUnlockTimer);
            buyInFlightRef.current = false;
          },
        })
        .then((res) => {
          window.clearTimeout(buyUnlockTimer);
          window.clearTimeout(settlementTimer);
          buyInFlightRef.current = false;
          if (!settled) {
            settled = true;
            openContractsRef.current = Math.max(0, openContractsRef.current - 1);
          }
          cooldownRef.current = applyCooldown ? Math.max(0, cfg.cooldownTicks) : 0;

          if (res.status === 'won') {
            const nextProfit = Number((botProfitRef.current + res.profit).toFixed(2));
            botProfitRef.current = nextProfit;
            setBotProfit(nextProfit);
            currentStakeRef.current = cfg.stake;
            setBotStatus(
              `WON +$${res.profit.toFixed(2)} (exit #${res.exitDigit ?? '—'}). Armed for next live signal.`
            );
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
            return;
          } else {
            setBotStatus('Position opened. Armed for next live signal.');
          }

          // If a new tick aligned while waiting for settlement, fire immediately now!
          const snap = latestTickSnapshotRef.current;
          if (autoRunningRef.current && snap && snap.tickCount !== lastHandledTickRef.current) {
            evaluateAndExecuteRef.current(snap.digits, snap.tickCount, snap.lastDigit);
          }
        })
        .catch((err) => {
          window.clearTimeout(buyUnlockTimer);
          window.clearTimeout(settlementTimer);
          buyInFlightRef.current = false;
          if (!settled) {
            settled = true;
            openContractsRef.current = Math.max(0, openContractsRef.current - 1);
          }
          const msg = err instanceof Error ? err.message : 'Trade execution failed.';
          setLastError(msg);
          setBotStatus(`Trade error: ${msg}`);
        });
    };

    // Strategy: Evn Switch with live Even/Odd pattern registration & matching
    if (cfg.side === 'switch') {
      const liveSwitch = evaluateEvnSwitchPattern(
        digits,
        cfg.minPatternConfidence,
        cfg.switchFilterMode
      );

      if (!liveSwitch.signal) {
        lastHandledTickRef.current = tickCount;
        setBotStatus(`[${liveSwitch.totalRegistered} patterns] ${liveSwitch.reason}`);
        return;
      }

      const contractType = liveSwitch.signal === 'even' ? 'DIGITEVEN' : 'DIGITODD';
      const patBadge = liveSwitch.primaryMatch
        ? `Pattern ${formatParityPattern(liveSwitch.primaryMatch.pattern)} (${liveSwitch.primaryMatch.seen}×)`
        : '2-row switch';
      const probPct =
        liveSwitch.signal === 'even' ? liveSwitch.combinedEvenPct : liveSwitch.combinedOddPct;

      launchTrade(
        contractType,
        lastDigit,
        `${patBadge} · ${probPct.toFixed(1)}% ${liveSwitch.signal.toUpperCase()} → Opening BUY ${liveSwitch.signal.toUpperCase()} ($${currentStakeRef.current.toFixed(2)}) immediately...`,
        false
      );
      return;
    }

    // Strategy: Classic Auto EVEN / Auto ODD (Green & Blue dominance + Yellow tick entry)
    lastHandledTickRef.current = tickCount;

    if (cooldownRef.current > 0) {
      cooldownRef.current -= 1;
      setBotStatus(`Cooldown (${cooldownRef.current + 1} tick remaining)...`);
      return;
    }

    const liveAnalysis = computeDigitAnalysis(digits, cfg.tickWindow);
    const liveEval = evaluateEvenOddStrategy(liveAnalysis, cfg.side === 'odd' ? 'odd' : 'even');
    if (!liveEval.isValid) {
      setBotStatus(`Monitoring ${cfg.selectedSymbol}: ${liveEval.reason}`);
      return;
    }

    const entryDigit = liveEval.entryDigit;
    if (lastDigit === entryDigit) {
      const contractType = cfg.side === 'even' ? 'DIGITEVEN' : 'DIGITODD';
      launchTrade(
        contractType,
        entryDigit,
        `Tick hit Yellow digit ${entryDigit} → Opening BUY ${cfg.side.toUpperCase()} ($${currentStakeRef.current.toFixed(2)}) immediately...`,
        true
      );
    } else {
      setBotStatus(
        `ARMED — Conditions aligned! Waiting for tick cursor to touch Yellow digit ${entryDigit} (current: ${lastDigit}).`
      );
    }
  };

  // Subscribe directly to raw WebSocket ticks for instant execution (< 1ms from tick frame)
  useEffect(() => {
    if (!autoRunning) return;
    const unsubscribe = subscribeLiveTick((ev) => {
      if (ev.symbol !== configRef.current.selectedSymbol) return;
      evaluateAndExecuteRef.current(ev.digits, ev.tickCount, ev.lastDigit);
    });
    return () => {
      unsubscribe();
    };
  }, [autoRunning, subscribeLiveTick]);

  // Stop auto-runner cleanly on unmount
  useEffect(() => {
    return () => {
      autoRunningRef.current = false;
    };
  }, []);

  const handleToggleAuto = () => {
    if (autoRunning) {
      autoRunningRef.current = false;
      buyInFlightRef.current = false;
      openContractsRef.current = 0;
      setAutoRunning(false);
      setBotStatus('Auto Trader stopped by user.');
    } else {
      currentStakeRef.current = stake;
      botProfitRef.current = 0;
      buyInFlightRef.current = false;
      openContractsRef.current = 0;
      setLastError(null);
      setBotProfit(0);
      cooldownRef.current = 0;
      lastHandledTickRef.current = -1;
      autoRunningRef.current = true;
      setAutoRunning(true);

      // If digits are ALREADY aligned at the exact moment you tap Load Auto Trader, fire right away!
      if (market && market.lastDigit !== null && market.digits.length >= 2) {
        evaluateAndExecuteRef.current(market.digits, market.tickCount, market.lastDigit);
      } else if (side === 'switch') {
        setBotStatus(
          'Evn Switch ARMED — Opens BUY EVEN immediately on 2 ODD, or BUY ODD immediately on 2 EVEN.'
        );
      } else {
        setBotStatus(
          evaluation.isValid
            ? `ARMED — Waiting for tick cursor on Yellow digit ${evaluation.entryDigit}.`
            : `Loaded — Waiting for Green & Blue bars to align on ${side.toUpperCase()}.`
        );
      }
    }
  };

  const handleManualTrade = (manualSide: 'even' | 'odd') => {
    void executeTrade({
      symbol: selectedSymbol,
      contractType: manualSide === 'even' ? 'DIGITEVEN' : 'DIGITODD',
      stake,
      duration,
      source: 'Manual',
      entryDigit: market?.lastDigit ?? null,
    });
  };

  const panelTrades = useMemo(
    () => trades.filter((t) => t.source === 'Even / Odd' || t.contractType === 'DIGITEVEN' || t.contractType === 'DIGITODD').slice(0, 12),
    [trades]
  );

  return (
    <div className="space-y-5">
      <MarketSelector selectedSymbol={selectedSymbol} onSelectSymbol={onSelectSymbol} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Top-Left on Desktop / 1st on Mobile: Live 4-Color Digit Chart + Moving Tick Cursor */}
        <div className="order-1 xl:col-start-1 xl:col-span-8 xl:row-start-1">
          <DigitBarChart
            analysis={analysis}
            lastDigit={market?.lastDigit ?? null}
            recentDigits={market?.digits ?? []}
            formattedQuote={market?.formattedQuote ?? '—'}
            direction={market?.direction ?? 'flat'}
            entryDigits={side === 'switch' ? [] : [evaluation.entryDigit]}
          />
        </div>

        {/* Bottom-Left on Desktop / 3rd on Mobile: Strategy Alignment Checklist */}
        <div className="order-3 xl:col-start-1 xl:col-span-8 xl:row-start-2 space-y-4">
          {side === 'switch' ? (
            <div className="space-y-4">
              {/* Evn Switch Pattern Conditions */}
              <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1A241E]">
                  <div>
                    <h3 className="text-sm font-black text-white">
                      Evn Switch · Pattern Tracker
                    </h3>
                    <p className="text-[11px] font-semibold text-zinc-500 mt-0.5">
                      {switchEval.ticksAnalyzed} ticks analyzed · {switchEval.totalRegistered} E/O sequences registered
                    </p>
                  </div>
                  <span
                    className={`text-xs font-black font-mono ${
                      switchEval.signal
                        ? 'text-[#00C853]'
                        : switchEval.blockedByPattern
                        ? 'text-[#FACC15]'
                        : 'text-zinc-400'
                    }`}
                  >
                    {switchEval.signal
                      ? `CONFIRMED · BUY ${switchEval.signal.toUpperCase()}`
                      : switchEval.blockedByPattern
                      ? 'SKIPPED · LOW CONFIDENCE'
                      : 'SCANNING PATTERNS'}
                  </span>
                </div>

                {/* Live Parity Tape with highlighted matched suffix */}
                <div className="mt-3.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400 mb-1.5">
                    <span>Live Parity Sequence (oldest → latest)</span>
                    {switchEval.primaryMatch && (
                      <span className="font-mono text-[#00C853]">
                        Matched: {formatParityPattern(switchEval.primaryMatch.pattern)} ({switchEval.primaryMatch.seen}×)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto pb-1">
                    {switchEval.recentParity.length === 0 ? (
                      <span className="text-xs text-zinc-500">Waiting for live ticks...</span>
                    ) : (
                      switchEval.recentParity.map((item, idx) => {
                        const matchLen = switchEval.primaryMatch?.length ?? 0;
                        const inMatch =
                          matchLen > 0 && idx >= switchEval.recentParity.length - matchLen;
                        return (
                          <div
                            key={`${idx}-${item.digit}`}
                            className={`flex flex-col items-center justify-center min-w-[28px] py-1 px-1 rounded-sm font-mono border text-[10px] leading-tight ${
                              item.label === 'E'
                                ? inMatch
                                  ? 'bg-[#00C853]/25 border-[#00C853] text-[#4ADE80]'
                                  : 'bg-[#08150D] border-[#1A2A20] text-[#4ADE80]/80'
                                : inMatch
                                ? 'bg-[#EF4444]/25 border-[#EF4444] text-[#FCA5A5]'
                                : 'bg-[#170909] border-[#2C1919] text-[#F87171]/80'
                            }`}
                          >
                            <span className="font-black">{item.label}</span>
                            <span className="text-[9px] text-zinc-400">{item.digit}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 3 Key Live Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 text-xs">
                  <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
                    <p className="font-bold text-zinc-400">Latest Pair (-2 → -1)</p>
                    <p className="text-xl font-black font-mono tabular-nums text-white mt-1">
                      {switchEval.prevDigit !== null ? switchEval.prevDigit : '—'}
                      <span className="mx-1.5 text-zinc-600">→</span>
                      {switchEval.currDigit !== null ? switchEval.currDigit : '—'}
                    </p>
                    <p className="text-[11px] font-mono font-bold mt-0.5 text-zinc-400">
                      {switchEval.isTwoOdd
                        ? '2 ODD streak (OO)'
                        : switchEval.isTwoEven
                        ? '2 EVEN streak (EE)'
                        : 'Mixed parity'}
                    </p>
                  </div>

                  <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
                    <p className="font-bold text-zinc-400">Pattern Next-Tick Odds</p>
                    <div className="flex items-baseline justify-between mt-1 font-mono font-black tabular-nums">
                      <span className="text-[#00C853] text-sm">
                        E {switchEval.combinedEvenPct.toFixed(1)}%
                      </span>
                      <span className="text-[#F87171] text-sm">
                        O {switchEval.combinedOddPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#1F1212] rounded-sm overflow-hidden mt-2">
                      <div
                        className="h-full bg-[#00C853] transition-all duration-150"
                        style={{ width: `${switchEval.combinedEvenPct}%` }}
                      />
                    </div>
                    <p className="text-[10px] font-mono text-zinc-500 mt-1">
                      OO→E: {switchEval.ooEvenPct !== null ? `${switchEval.ooEvenPct}%` : '—'} ({switchEval.ooSeen}×) · EE→O: {switchEval.eeOddPct !== null ? `${switchEval.eeOddPct}%` : '—'} ({switchEval.eeSeen}×)
                    </p>
                  </div>

                  <div
                    className={`rounded-md p-3 border flex items-start gap-2.5 ${
                      switchEval.signal
                        ? 'bg-[#081A10] border-[#00C853]/60'
                        : switchEval.blockedByPattern
                        ? 'bg-[#1A1606] border-[#EAB308]/50'
                        : 'bg-[#050706] border-[#1A241E]'
                    }`}
                  >
                    {switchEval.signal ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00C853] shrink-0 mt-0.5" />
                    ) : (
                      <XCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          switchEval.blockedByPattern ? 'text-[#FACC15]' : 'text-zinc-600'
                        }`}
                      />
                    )}
                    <div>
                      <p className="font-black text-white">Bot Decision</p>
                      <p
                        className={`mt-1 font-mono font-black text-sm ${
                          switchEval.signal === 'even'
                            ? 'text-[#00C853]'
                            : switchEval.signal === 'odd'
                            ? 'text-[#FACC15]'
                            : switchEval.blockedByPattern
                            ? 'text-[#FACC15]'
                            : 'text-zinc-500'
                        }`}
                      >
                        {switchEval.signal
                          ? `BUY ${switchEval.signal.toUpperCase()}`
                          : switchEval.blockedByPattern
                          ? 'SKIP / FILTERED'
                          : 'HOLD / WAIT'}
                      </p>
                      <p className="text-[10px] text-zinc-500 mt-0.5">
                        {switchFilterMode === 'instant-switch'
                          ? '2 ODD → EVEN · 2 EVEN → ODD'
                          : `Gate: ≥ ${minPatternConfidence}% confidence`}
                      </p>
                    </div>
                  </div>
                </div>

                <p className="text-[11px] font-semibold text-zinc-400 mt-3 leading-snug">
                  {switchEval.reason}
                </p>
              </div>

              {/* Registered Pattern Memory Table */}
              <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#1A241E] flex items-center justify-between">
                  <h4 className="text-xs font-black text-white">
                    Top Registered Patterns (3–5 Ticks)
                  </h4>
                  <span className="text-[11px] font-mono text-zinc-500">
                    Live buffer · auto-updated each tick
                  </span>
                </div>
                {/* Mobile Pattern Cards */}
                <div className="md:hidden divide-y divide-[#17201A]">
                  {switchEval.topPatterns.length === 0 ? (
                    <p className="py-5 px-4 text-center text-xs text-zinc-500">
                      Collecting live ticks to register recurring sequences...
                    </p>
                  ) : (
                    switchEval.topPatterns.map((p) => (
                      <div
                        key={`m-${p.pattern}`}
                        className={`px-4 py-3 flex items-center justify-between gap-2 text-xs ${
                          p.isLiveMatch ? 'bg-[#081A10]' : ''
                        }`}
                      >
                        <div>
                          <div className="font-mono font-black text-white flex items-center gap-2">
                            <span>{formatParityPattern(p.pattern)}</span>
                            <span className="text-zinc-500 font-normal">{p.seen}×</span>
                            {p.isLiveMatch && (
                              <span className="text-[10px] text-[#00C853] font-sans">ACTIVE</span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                            Next E: <span className="text-[#4ADE80]">{p.evenPct.toFixed(1)}%</span> · O:{' '}
                            <span className="text-[#F87171]">{p.oddPct.toFixed(1)}%</span>
                          </p>
                        </div>
                        <span
                          className={`font-mono font-black shrink-0 ${
                            p.bias === 'even'
                              ? 'text-[#00C853]'
                              : p.bias === 'odd'
                              ? 'text-[#FACC15]'
                              : 'text-zinc-500'
                          }`}
                        >
                          {p.bias === 'neutral'
                            ? '50.0%'
                            : `${p.bias.toUpperCase()} ${p.hitPct.toFixed(1)}%`}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop Pattern Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                      <tr>
                        <th className="py-2 px-4 font-black">Pattern</th>
                        <th className="py-2 px-3 font-black text-right">Seen</th>
                        <th className="py-2 px-3 font-black text-right">Next E</th>
                        <th className="py-2 px-3 font-black text-right">Next O</th>
                        <th className="py-2 px-4 font-black text-right">Historical Bias</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                      {switchEval.topPatterns.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-zinc-500 font-sans">
                            Collecting live ticks to register recurring sequences...
                          </td>
                        </tr>
                      ) : (
                        switchEval.topPatterns.map((p) => (
                          <tr
                            key={p.pattern}
                            className={
                              p.isLiveMatch
                                ? 'bg-[#081A10] text-white'
                                : 'hover:bg-[#101813] text-zinc-300'
                            }
                          >
                            <td className="py-2 px-4 font-black">
                              {formatParityPattern(p.pattern)}
                              {p.isLiveMatch && (
                                <span className="ml-2 text-[10px] text-[#00C853] font-sans">
                                  ACTIVE
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right text-zinc-400">{p.seen}×</td>
                            <td className="py-2 px-3 text-right text-[#4ADE80]">
                              {p.evenPct.toFixed(1)}%
                            </td>
                            <td className="py-2 px-3 text-right text-[#F87171]">
                              {p.oddPct.toFixed(1)}%
                            </td>
                            <td
                              className={`py-2 px-4 text-right font-black ${
                                p.bias === 'even'
                                  ? 'text-[#00C853]'
                                  : p.bias === 'odd'
                                  ? 'text-[#FACC15]'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {p.bias === 'neutral'
                                ? '50.0%'
                                : `${p.bias.toUpperCase()} ${p.hitPct.toFixed(1)}%`}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1A241E]">
                <h3 className="text-sm font-black text-white">
                  {side === 'even' ? 'Buy EVEN' : 'Buy ODD'} Strategy Conditions
                </h3>
                <span
                  className={`text-xs font-black font-mono ${
                    evaluation.isValid ? 'text-[#00C853]' : 'text-zinc-400'
                  }`}
                >
                  {evaluation.isValid ? 'ALIGNED · READY' : 'WAITING FOR ALIGNMENT'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 text-xs">
                <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 flex items-start gap-2.5">
                  {evaluation.greenIsMatch ? (
                    <CheckCircle2 className="w-4 h-4 text-[#00C853] shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-black text-white">Green Bar (#1)</p>
                    <p className="text-zinc-400 mt-0.5 font-mono">
                      Digit {evaluation.greenDigit} ({analysis.stats[evaluation.greenDigit]?.pct.toFixed(1)}%)
                    </p>
                    <p className="text-zinc-500 mt-0.5">
                      Must be {side.toUpperCase()}
                    </p>
                  </div>
                </div>

                <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 flex items-start gap-2.5">
                  {evaluation.blueIsMatch ? (
                    <CheckCircle2 className="w-4 h-4 text-[#3B82F6] shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-black text-white">Blue Bar (#2)</p>
                    <p className="text-zinc-400 mt-0.5 font-mono">
                      Digit {evaluation.blueDigit} ({analysis.stats[evaluation.blueDigit]?.pct.toFixed(1)}%)
                    </p>
                    <p className="text-zinc-500 mt-0.5">
                      Must be {side.toUpperCase()}
                    </p>
                  </div>
                </div>

                <div className="bg-[#050706] border border-[#EAB308]/40 rounded-md p-3 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#FACC15] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-black text-[#FACC15]">Yellow Entry Point</p>
                    <p className="text-white mt-0.5 font-mono font-black">
                      Digit {evaluation.entryDigit} ({analysis.stats[evaluation.entryDigit]?.pct.toFixed(1)}%)
                    </p>
                    <p className="text-zinc-500 mt-0.5">
                      Executes on tick touch
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right on Desktop / 2nd on Mobile: Auto Trader Controls */}
        <div className="order-2 xl:col-start-9 xl:col-span-4 xl:row-start-1 xl:row-span-2 bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-black text-white">Even / Odd Bot</h3>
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

          {/* Strategy toggle: Auto EVEN | Auto ODD | Evn Switch */}
          <div className="grid grid-cols-3 gap-1 bg-[#050706] border border-[#1E2A22] rounded-md p-1">
            <button
              type="button"
              disabled={autoRunning}
              onClick={() => setSide('even')}
              className={`min-h-[38px] py-2 px-1 text-xs sm:text-[11px] font-black rounded-sm transition-colors whitespace-nowrap ${
                side === 'even'
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Auto EVEN
            </button>
            <button
              type="button"
              disabled={autoRunning}
              onClick={() => setSide('odd')}
              className={`min-h-[38px] py-2 px-1 text-xs sm:text-[11px] font-black rounded-sm transition-colors whitespace-nowrap ${
                side === 'odd'
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Auto ODD
            </button>
            <button
              type="button"
              disabled={autoRunning}
              onClick={() => setSide('switch')}
              className={`min-h-[38px] py-2 px-1 text-xs sm:text-[11px] font-black rounded-sm transition-colors whitespace-nowrap ${
                side === 'switch'
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Evn Switch
            </button>
          </div>

          {/* Evn Switch Pattern Filter Controls */}
          {side === 'switch' && (
            <div className="bg-[#050706] border border-[#1E2A22] rounded-md p-3 space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">
                  Pattern Decision Mode
                </label>
                <select
                  value={switchFilterMode}
                  onChange={(e) => setSwitchFilterMode(e.target.value as EvnSwitchFilterMode)}
                  className="w-full min-h-[40px] sm:min-h-0 bg-[#0B100D] border border-[#243329] rounded-md px-2.5 py-2 sm:py-1.5 text-base sm:text-xs font-black text-white focus:outline-none focus:border-[#00C853]"
                >
                  <option value="instant-switch">Instant 2-Row Switch (Every OO/EE)</option>
                  <option value="pattern-switch">Pattern + 2-Row Switch (Confirm OO/EE)</option>
                  <option value="pure-pattern">Pure Pattern Match (Any 3–5 Tick Seq)</option>
                </select>
              </div>
              {switchFilterMode !== 'instant-switch' && (
                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400 mb-1">
                    <label htmlFor="min-pattern-conf">Min Pattern Confidence</label>
                    <span className="font-mono font-black text-[#00C853]">
                      {minPatternConfidence}%
                    </span>
                  </div>
                  <input
                    id="min-pattern-conf"
                    type="range"
                    min={50}
                    max={75}
                    step={1}
                    value={minPatternConfidence}
                    onChange={(e) => setMinPatternConfidence(Number(e.target.value))}
                    className="w-full accent-[#00C853] cursor-pointer"
                  />
                </div>
              )}
            </div>
          )}

          {/* Numeric Inputs */}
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

          {/* Primary Load Auto Trader Button */}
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

          {/* Status output */}
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 text-xs font-semibold text-zinc-300 leading-relaxed">
            {botStatus}
          </div>

          {lastError && (
            <div className="bg-[#1F1010] border border-[#EF4444]/50 rounded-md p-2.5 text-[11px] font-bold text-[#FCA5A5] leading-snug">
              Last trade error: {lastError}
            </div>
          )}

          {/* Manual instant buttons */}
          <div className="pt-2 border-t border-[#1A241E] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleManualTrade('even')}
              className="py-2.5 bg-[#0F2417] hover:bg-[#163622] border border-[#1F4A2F] text-[#4ADE80] text-xs font-black rounded-md"
            >
              Buy EVEN
            </button>
            <button
              type="button"
              onClick={() => handleManualTrade('odd')}
              className="py-2.5 bg-[#241010] hover:bg-[#361717] border border-[#4A2020] text-[#F87171] text-xs font-black rounded-md"
            >
              Buy ODD
            </button>
          </div>
        </div>
      </div>

      {/* Recent Even / Odd Trades */}
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#1A241E] flex items-center justify-between">
          <h3 className="text-sm font-black text-white">Even / Odd Trade History</h3>
          <span className="text-xs font-mono text-zinc-500">{panelTrades.length} records</span>
        </div>

        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-[#17201A]">
          {panelTrades.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">No Even / Odd trades yet.</p>
          ) : (
            panelTrades.map((t) => (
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

        {/* Desktop Table View */}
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
              {panelTrades.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-zinc-500 font-sans">
                    No Even / Odd trades yet.
                  </td>
                </tr>
              ) : (
                panelTrades.map((t) => (
                  <tr key={t.id} className="hover:bg-[#101813]">
                    <td className="py-2.5 px-4 text-zinc-400">
                      {new Date(t.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4 text-white font-bold font-sans">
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
