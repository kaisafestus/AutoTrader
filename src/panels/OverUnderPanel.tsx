import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Play, Square, XCircle } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { computeDigitAnalysis, evaluateOverUnderStrategy } from '../lib/strategies';
import { getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';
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
  { key: 'over2', label: 'Over 2', rule: 'Digits 0, 1 & 2 < 10% · Entry on 0, 1, or 2' },
];

export const OverUnderPanel: React.FC<OverUnderPanelProps> = ({
  selectedSymbol,
  onSelectSymbol,
  initialMode = 'over1',
}) => {
  const { markets, settings, executeTrade, trades } = useDeriv();

  const [mode, setMode] = useState<OverUnderMode>(initialMode);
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

  const inFlightRef = useRef(false);
  const currentStakeRef = useRef(stake);
  const lastTickRef = useRef<number>(0);
  const cooldownRef = useRef<number>(0);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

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

  useEffect(() => {
    if (!autoRunning || !market || market.lastDigit === null) return;
    if (market.tickCount === lastTickRef.current) return;
    lastTickRef.current = market.tickCount;

    if (takeProfit > 0 && botProfit >= takeProfit) {
      setAutoRunning(false);
      setBotStatus(`Take Profit reached (+$${botProfit.toFixed(2)}). Auto Trader stopped.`);
      return;
    }
    if (stopLoss > 0 && botProfit <= -Math.abs(stopLoss)) {
      setAutoRunning(false);
      setBotStatus(`Stop Loss reached ($${botProfit.toFixed(2)}). Auto Trader stopped.`);
      return;
    }

    if (inFlightRef.current) return;

    if (cooldownRef.current > 0) {
      cooldownRef.current -= 1;
      setBotStatus(`Cooldown (${cooldownRef.current + 1} tick remaining)...`);
      return;
    }

    if (!evaluation.isValid) {
      setBotStatus(`Monitoring ${selectedSymbol}: ${evaluation.reason}`);
      return;
    }

    if (evaluation.entryDigits.includes(market.lastDigit)) {
      inFlightRef.current = true;
      const tradeStake = currentStakeRef.current;
      const hitDigit = market.lastDigit;
      setBotStatus(
        `Tick cursor touched entry digit ${hitDigit}! Executing ${evaluation.label} (barrier ${evaluation.barrier})...`
      );

      void executeTrade({
        symbol: selectedSymbol,
        contractType: evaluation.contractType,
        barrier: evaluation.barrier,
        stake: tradeStake,
        duration,
        source: 'Over / Under',
        entryDigit: hitDigit,
      }).then((res) => {
        inFlightRef.current = false;
        cooldownRef.current = Math.max(0, settings.cooldownTicks);

        if (res.status === 'won') {
          setBotProfit((p) => Number((p + res.profit).toFixed(2)));
          currentStakeRef.current = stake;
          setBotStatus(`WON +$${res.profit.toFixed(2)} (exit #${res.exitDigit ?? '—'}). Waiting for next touch.`);
        } else if (res.status === 'lost') {
          setBotProfit((p) => Number((p + res.profit).toFixed(2)));
          currentStakeRef.current =
            martingale > 1 ? Number((tradeStake * martingale).toFixed(2)) : stake;
          setBotStatus(
            `LOST $${res.profit.toFixed(2)} (exit #${res.exitDigit ?? '—'}). Next stake $${currentStakeRef.current.toFixed(2)}.`
          );
        } else if (res.status === 'error') {
          setBotStatus(`Error: ${res.errorMessage || 'Trade rejected.'}`);
        }
      });
    } else {
      setBotStatus(
        `ARMED ${evaluation.label} — All watched digits < 10%. Waiting for tick cursor on ${evaluation.entryDigits.join(' or ')} (current: ${market.lastDigit}).`
      );
    }
  }, [
    autoRunning,
    market,
    evaluation,
    selectedSymbol,
    stake,
    duration,
    takeProfit,
    stopLoss,
    martingale,
    botProfit,
    executeTrade,
    settings.cooldownTicks,
  ]);

  const handleToggleAuto = () => {
    if (autoRunning) {
      setAutoRunning(false);
      setBotStatus('Auto Trader stopped by user.');
    } else {
      currentStakeRef.current = stake;
      setBotProfit(0);
      cooldownRef.current = 0;
      lastTickRef.current = market?.tickCount ?? 0;
      setAutoRunning(true);
      setBotStatus(
        evaluation.isValid
          ? `ARMED ${evaluation.label} — Waiting for tick cursor on ${evaluation.entryDigits.join(' or ')}.`
          : `Loaded ${evaluation.label} — Waiting for watched digits to drop below 10%.`
      );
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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {MODE_OPTIONS.map((opt) => {
          const active = mode === opt.key;
          const ev = evaluateOverUnderStrategy(analysis, opt.key);
          return (
            <button
              key={opt.key}
              type="button"
              disabled={autoRunning}
              onClick={() => setMode(opt.key)}
              className={`text-left p-4 rounded-lg border transition-colors ${
                active
                  ? 'bg-[#0F2417] border-[#00C853]'
                  : 'bg-[#0B100D] border-[#1E2A22] hover:border-[#2E4235]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-black text-white font-display">{opt.label}</span>
                <span
                  className={`text-[11px] font-mono font-black ${
                    ev.isValid ? 'text-[#00C853]' : 'text-zinc-500'
                  }`}
                >
                  {ev.isValid ? 'QUALIFIED' : 'WAIT'}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1">{opt.rule}</p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Digit Bar Chart with 10% Threshold Line */}
        <div className="xl:col-span-8 space-y-4">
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

          {/* Watched digits breakdown */}
          <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1A241E]">
              <h3 className="text-sm font-black text-white">
                {evaluation.label} — Contract Barrier {evaluation.barrier} ({evaluation.contractType})
              </h3>
              <span
                className={`text-xs font-mono font-black ${
                  evaluation.isValid ? 'text-[#00C853]' : 'text-zinc-400'
                }`}
              >
                {evaluation.isValid ? 'ALL BELOW 10% · READY' : 'WAITING < 10%'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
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
        </div>

        {/* Right: Controls */}
        <div className="xl:col-span-4 bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 space-y-4">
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

          <div className="bg-[#050706] border border-[#1A241E] rounded-md px-3.5 py-2.5 flex items-center justify-between text-xs font-mono">
            <span className="text-zinc-400">Selected Barrier</span>
            <span className="text-[#00C853] font-black">
              {evaluation.contractType} · {evaluation.barrier}
            </span>
          </div>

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
                className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
                className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
                className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
                className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
        <div className="px-5 py-3.5 border-b border-[#1A241E] flex items-center justify-between">
          <h3 className="text-sm font-black text-white">Over / Under Trade History</h3>
          <span className="text-xs font-mono text-zinc-500">{ouTrades.length} records</span>
        </div>
        <div className="overflow-x-auto">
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
