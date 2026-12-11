import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Play, Square, XCircle } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import {
  AUTO_TRADER_SEQUENCE,
  computeDigitAnalysis,
  evaluateAutoTraderMarket,
} from '../lib/strategies';
import { DERIV_MARKETS, getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';
import { DigitBarChart } from '../components/DigitBarChart';

interface AutoTraderPanelProps {
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
}

type StepStatus = 'idle' | 'running' | 'won' | 'lost' | 'error';

export const AutoTraderPanel: React.FC<AutoTraderPanelProps> = ({
  selectedSymbol,
  onSelectSymbol,
}) => {
  const { markets, settings, executeTrade, trades } = useDeriv();

  const [autoPickMarket, setAutoPickMarket] = useState(true);
  const [continuousLoop, setContinuousLoop] = useState(false);
  const [stake, setStake] = useState<number>(settings.defaultStake);
  const [duration, setDuration] = useState<number>(settings.defaultDuration);
  const [takeProfit, setTakeProfit] = useState<number>(settings.takeProfit);
  const [stopLoss, setStopLoss] = useState<number>(settings.stopLoss);

  const [isRunning, setIsRunning] = useState(false);
  const [activeCycleSymbol, setActiveCycleSymbol] = useState<string>(selectedSymbol);
  const [stepStates, setStepStates] = useState<StepStatus[]>(['idle', 'idle', 'idle', 'idle', 'idle']);
  const [stepProfits, setStepProfits] = useState<Array<number | null>>([null, null, null, null, null]);
  const [cyclesCompleted, setCyclesCompleted] = useState(0);
  const [sessionBotPnl, setSessionBotPnl] = useState(0);
  const [logs, setLogs] = useState<string[]>([
    'Scanner ready. Condition: Green bar NOT on 0/1 AND Blue bar NOT on 8/9.',
  ]);

  const stopRequestedRef = useRef(false);
  const marketsRef = useRef(markets);
  marketsRef.current = markets;

  const appendLog = (msg: string) => {
    const ts = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${ts}] ${msg}`, ...prev].slice(0, 40));
  };

  // Real-time scan across all Deriv markets
  const scannedMarkets = useMemo(() => {
    return DERIV_MARKETS.map((m) => {
      const st = markets[m.symbol];
      const analysis = computeDigitAnalysis(st?.digits ?? [], settings.tickWindow);
      const ev = evaluateAutoTraderMarket(analysis);
      return { market: m, state: st, analysis, eval: ev };
    });
  }, [markets, settings.tickWindow]);

  const validMarkets = useMemo(
    () => scannedMarkets.filter((x) => x.eval.isValid),
    [scannedMarkets]
  );

  const viewSymbol = isRunning ? activeCycleSymbol : selectedSymbol;
  const viewMarket = markets[viewSymbol];
  const viewAnalysis = useMemo(
    () => computeDigitAnalysis(viewMarket?.digits ?? [], settings.tickWindow),
    [viewMarket?.digits, settings.tickWindow]
  );
  const viewEval = useMemo(() => evaluateAutoTraderMarket(viewAnalysis), [viewAnalysis]);

  const findValidMarketNow = (): string | null => {
    if (!autoPickMarket) {
      const st = marketsRef.current[selectedSymbol];
      if (!st || st.digits.length < 20) return null;
      const ev = evaluateAutoTraderMarket(computeDigitAnalysis(st.digits, settings.tickWindow));
      return ev.isValid ? selectedSymbol : null;
    }

    for (const m of DERIV_MARKETS) {
      const st = marketsRef.current[m.symbol];
      if (!st || st.digits.length < 20) continue;
      const ev = evaluateAutoTraderMarket(computeDigitAnalysis(st.digits, settings.tickWindow));
      if (ev.isValid) return m.symbol;
    }
    return null;
  };

  const runSequence = async () => {
    stopRequestedRef.current = false;
    setIsRunning(true);
    let runningPnl = 0;
    setSessionBotPnl(0);
    setCyclesCompleted(0);

    appendLog('Auto Trader loaded. Scanning Deriv markets for valid digit structure...');

    try {
      while (!stopRequestedRef.current) {
        // Wait for a valid market
        let targetSymbol = findValidMarketNow();
        while (!targetSymbol && !stopRequestedRef.current) {
          appendLog('No market currently passes Green(!0,1) & Blue(!8,9). Re-scanning in 1.5s...');
          await new Promise((r) => window.setTimeout(r, 1500));
          targetSymbol = findValidMarketNow();
        }
        if (stopRequestedRef.current || !targetSymbol) break;

        setActiveCycleSymbol(targetSymbol);
        onSelectSymbol(targetSymbol);
        setStepStates(['idle', 'idle', 'idle', 'idle', 'idle']);
        setStepProfits([null, null, null, null, null]);

        const mName = MARKET_BY_SYMBOL[targetSymbol]?.shortName || targetSymbol;
        const snap = computeDigitAnalysis(
          marketsRef.current[targetSymbol]?.digits ?? [],
          settings.tickWindow
        );
        appendLog(
          `Locked ${mName} (Green #${snap.mostDigit}, Blue #${snap.secondMostDigit}). Starting 5-step sequence...`
        );

        for (let i = 0; i < AUTO_TRADER_SEQUENCE.length; i++) {
          if (stopRequestedRef.current) break;

          const step = AUTO_TRADER_SEQUENCE[i];
          setStepStates((prev) => prev.map((s, idx) => (idx === i ? 'running' : s)));
          appendLog(`Step ${step.stepNumber}/5: Executing ${step.label} on ${mName} ($${stake.toFixed(2)})...`);

          const entryDigit = marketsRef.current[targetSymbol]?.lastDigit ?? null;
          const result = await executeTrade({
            symbol: targetSymbol,
            contractType: step.contractType,
            barrier: step.barrier,
            stake,
            duration,
            source: 'Auto Trader',
            entryDigit,
          });

          const stepOutcome: StepStatus =
            result.status === 'won'
              ? 'won'
              : result.status === 'lost'
              ? 'lost'
              : 'error';
          setStepStates((prev) => prev.map((s, idx) => (idx === i ? stepOutcome : s)));
          setStepProfits((prev) =>
            prev.map((p, idx) => (idx === i ? result.profit : p))
          );

          if (result.status === 'won' || result.status === 'lost') {
            runningPnl = Number((runningPnl + result.profit).toFixed(2));
            setSessionBotPnl(runningPnl);
            appendLog(
              `Step ${step.stepNumber}/5 ${result.status.toUpperCase()} (${result.profit >= 0 ? '+' : ''}$${result.profit.toFixed(2)} · exit #${result.exitDigit ?? '—'})`
            );
          } else {
            appendLog(`Step ${step.stepNumber}/5 error: ${result.errorMessage || 'Rejected.'}`);
          }

          if (takeProfit > 0 && runningPnl >= takeProfit) {
            appendLog(`Take Profit reached (+$${runningPnl.toFixed(2)}). Stopping.`);
            stopRequestedRef.current = true;
            break;
          }
          if (stopLoss > 0 && runningPnl <= -Math.abs(stopLoss)) {
            appendLog(`Stop Loss reached ($${runningPnl.toFixed(2)}). Stopping.`);
            stopRequestedRef.current = true;
            break;
          }

          // Brief pause between consecutive steps for clean Deriv execution
          if (i < AUTO_TRADER_SEQUENCE.length - 1 && !stopRequestedRef.current) {
            await new Promise((r) => window.setTimeout(r, 400));
          }
        }

        if (!stopRequestedRef.current) {
          setCyclesCompleted((c) => c + 1);
          appendLog(`Completed full 5-step sequence on ${mName}. Cycle P&L: $${runningPnl.toFixed(2)}.`);
        }

        if (!continuousLoop) break;
        if (!stopRequestedRef.current) {
          await new Promise((r) => window.setTimeout(r, 1200));
        }
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleToggle = () => {
    if (isRunning) {
      stopRequestedRef.current = true;
      appendLog('Stop requested — halting after active contract settles...');
    } else {
      void runSequence();
    }
  };

  const autoTrades = useMemo(
    () => trades.filter((t) => t.source === 'Auto Trader').slice(0, 15),
    [trades]
  );

  return (
    <div className="space-y-5">
      {/* 5-Step Sequential Execution Pipeline */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1A241E]">
          <div>
            <h2 className="text-lg font-black text-white">5-Step Consecutive Execution Sequence</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Triggers when Green bar is NOT on 0/1 and Blue bar is NOT on 8/9 · Valid markets now:{' '}
              <strong className="text-[#00C853] font-mono">{validMarkets.length}/{DERIV_MARKETS.length}</strong>
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
            <span className="text-zinc-400">
              Cycles: <strong className="text-white">{cyclesCompleted}</strong>
            </span>
            <span className="text-zinc-400">
              Bot P&L:{' '}
              <strong
                className={
                  sessionBotPnl > 0
                    ? 'text-[#00C853]'
                    : sessionBotPnl < 0
                    ? 'text-[#EF4444]'
                    : 'text-white'
                }
              >
                {sessionBotPnl >= 0 ? '+' : ''}${sessionBotPnl.toFixed(2)}
              </strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5 mt-4">
          {AUTO_TRADER_SEQUENCE.map((step, idx) => {
            const st = stepStates[idx];
            const pnl = stepProfits[idx];
            return (
              <div
                key={step.stepNumber}
                className={`rounded-md p-3 sm:p-3.5 border transition-colors ${
                  idx === 4 ? 'col-span-2 sm:col-span-1' : ''
                } ${
                  st === 'running'
                    ? 'bg-[#0F2417] border-[#00C853]'
                    : st === 'won'
                    ? 'bg-[#0B1C12] border-[#00C853]/60'
                    : st === 'lost' || st === 'error'
                    ? 'bg-[#1F1010] border-[#EF4444]/60'
                    : 'bg-[#050706] border-[#1A241E]'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                  <span className="text-zinc-500">STEP {step.stepNumber}</span>
                  <span
                    className={
                      st === 'running'
                        ? 'text-[#FACC15]'
                        : st === 'won'
                        ? 'text-[#00C853]'
                        : st === 'lost' || st === 'error'
                        ? 'text-[#EF4444]'
                        : 'text-zinc-600'
                    }
                  >
                    {st === 'idle' ? 'READY' : st.toUpperCase()}
                  </span>
                </div>
                <p className="mt-1.5 text-base font-black text-white font-display">{step.label}</p>
                <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                  {step.contractType} · Barrier {step.barrier}
                </p>
                {pnl !== null && (
                  <p
                    className={`mt-2 text-xs font-mono font-black tabular-nums ${
                      pnl >= 0 ? 'text-[#00C853]' : 'text-[#EF4444]'
                    }`}
                  >
                    {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Top-Left on Desktop / 1st on Mobile: Live Market Chart */}
        <div className="order-1 xl:col-start-1 xl:col-span-8 xl:row-start-1 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-sm font-black text-white">
              {MARKET_BY_SYMBOL[viewSymbol]?.name || viewSymbol}
            </span>
            <span
              className={`text-xs font-black font-mono ${
                viewEval.isValid ? 'text-[#00C853]' : 'text-[#EF4444]'
              }`}
            >
              {viewEval.reason}
            </span>
          </div>
          <DigitBarChart
            analysis={viewAnalysis}
            lastDigit={viewMarket?.lastDigit ?? null}
            recentDigits={viewMarket?.digits ?? []}
            formattedQuote={viewMarket?.formattedQuote ?? '—'}
            direction={viewMarket?.direction ?? 'flat'}
            compact
          />
        </div>

        {/* Bottom-Left on Desktop / 3rd on Mobile: Scanner Table / Cards */}
        <div className="order-3 xl:col-start-1 xl:col-span-8 xl:row-start-2">
          {/* All Deriv Markets Scanner */}
          <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#1A241E] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-white">Scanner — Market Qualification</h3>
              <span className="text-xs text-zinc-500">Tap any row to inspect or lock</span>
            </div>

            {/* Mobile Scanner Cards */}
            <div className="md:hidden divide-y divide-[#17201A] max-h-[300px] overflow-y-auto">
              {scannedMarkets.map(({ market: m, state, eval: ev }) => {
                const selected = m.symbol === viewSymbol;
                return (
                  <button
                    key={`m-${m.symbol}`}
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      if (!isRunning) onSelectSymbol(m.symbol);
                    }}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 transition-colors ${
                      selected ? 'bg-[#102016]' : 'hover:bg-[#101813]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white truncate">{m.name}</p>
                      <p className="text-[11px] font-mono text-zinc-400 mt-0.5 flex items-center gap-2">
                        <span className={ev.greenNotOn01 ? 'text-[#00C853]' : 'text-[#EF4444]'}>
                          G:#{ev.greenDigit}
                        </span>
                        <span className={ev.blueNotOn89 ? 'text-[#3B82F6]' : 'text-[#EF4444]'}>
                          B:#{ev.blueDigit}
                        </span>
                        <span>Tick #{state?.lastDigit ?? '—'}</span>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-mono font-black shrink-0 ${
                        ev.isValid ? 'text-[#00C853]' : 'text-zinc-500'
                      }`}
                    >
                      {state?.digits.length < 20
                        ? 'LOAD'
                        : ev.isValid
                        ? 'VALID'
                        : 'SKIP'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Desktop Scanner Table */}
            <div className="hidden md:block overflow-x-auto max-h-[340px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E] sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4 font-black">Market</th>
                    <th className="py-2.5 px-4 font-black text-center">Green (#1) ≠ 0,1</th>
                    <th className="py-2.5 px-4 font-black text-center">Blue (#2) ≠ 8,9</th>
                    <th className="py-2.5 px-4 font-black text-right">Last Digit</th>
                    <th className="py-2.5 px-4 font-black text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                  {scannedMarkets.map(({ market: m, state, eval: ev }) => {
                    const selected = m.symbol === viewSymbol;
                    return (
                      <tr
                        key={m.symbol}
                        onClick={() => {
                          if (!isRunning) onSelectSymbol(m.symbol);
                        }}
                        className={`cursor-pointer transition-colors ${
                          selected ? 'bg-[#102016]' : 'hover:bg-[#101813]'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-sans font-bold text-white">{m.name}</td>
                        <td className="py-2.5 px-4 text-center">
                          <span className="inline-flex items-center gap-1">
                            {ev.greenNotOn01 ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-[#EF4444]" />
                            )}
                            #{ev.greenDigit}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className="inline-flex items-center gap-1">
                            {ev.blueNotOn89 ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-[#EF4444]" />
                            )}
                            #{ev.blueDigit}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right text-zinc-200 font-black">
                          {state?.lastDigit ?? '—'}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-black ${
                            ev.isValid ? 'text-[#00C853]' : 'text-zinc-500'
                          }`}
                        >
                          {state?.digits.length < 20
                            ? 'LOADING'
                            : ev.isValid
                            ? 'VALID'
                            : 'SKIP'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right on Desktop / 2nd on Mobile: Controls & Execution Log */}
        <div className="order-2 xl:col-start-9 xl:col-span-4 xl:row-start-1 xl:row-span-2 space-y-4 sm:space-y-5">
          <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-black text-white">Auto Trader Controls</h3>

            <div className="space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-bold text-zinc-300">Auto-select best valid market</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={autoPickMarket}
                  onChange={(e) => setAutoPickMarket(e.target.checked)}
                  className="accent-[#00C853] w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-bold text-zinc-300">Repeat 5-step cycle continuously</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={continuousLoop}
                  onChange={(e) => setContinuousLoop(e.target.checked)}
                  className="accent-[#00C853] w-4 h-4"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">Stake ($)</label>
                <input
                  type="number"
                  min={0.35}
                  step={0.5}
                  disabled={isRunning}
                  value={stake}
                  onChange={(e) => setStake(Math.max(0.35, Number(e.target.value) || 1))}
                  className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">Ticks / Trade</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  step={1}
                  disabled={isRunning}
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
                  disabled={isRunning}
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
                  disabled={isRunning}
                  value={stopLoss}
                  onChange={(e) => setStopLoss(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggle}
              className={`w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-black rounded-md transition-colors ${
                isRunning
                  ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                  : 'bg-[#00C853] hover:bg-[#16A34A] text-black'
              }`}
            >
              {isRunning ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Stop Auto Trader' : 'Load Auto Trader'}
            </button>
          </div>

          {/* Live Execution Feed */}
          <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4">
            <h4 className="text-xs font-black text-zinc-400 mb-2.5">Sequence Log</h4>
            <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 h-52 overflow-y-auto space-y-1.5 font-mono text-[11px] text-zinc-300">
              {logs.map((line, i) => (
                <p key={i} className="leading-snug">
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Auto Trader Completed Trades */}
      {autoTrades.length > 0 && (
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#1A241E]">
            <h3 className="text-sm font-black text-white">Auto Trader Execution History</h3>
          </div>

          {/* Mobile History Cards */}
          <div className="md:hidden divide-y divide-[#17201A]">
            {autoTrades.map((t) => (
              <div key={`m-${t.id}`} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-black text-white truncate">
                    {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol} ·{' '}
                    {getContractLabel(t.contractType, t.barrier)}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                    Exit #{t.exitDigit ?? '—'} · ${t.stake.toFixed(2)} ·{' '}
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
                    : `${t.profit >= 0 ? '+' : ''}$${t.profit.toFixed(2)}`}
                </span>
              </div>
            ))}
          </div>

          {/* Desktop History Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                <tr>
                  <th className="py-2.5 px-4 font-black">Time</th>
                  <th className="py-2.5 px-4 font-black">Market</th>
                  <th className="py-2.5 px-4 font-black">Step Contract</th>
                  <th className="py-2.5 px-4 font-black text-right">Exit Digit</th>
                  <th className="py-2.5 px-4 font-black text-right">Stake</th>
                  <th className="py-2.5 px-4 font-black text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                {autoTrades.map((t) => (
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
                    <td className="py-2.5 px-4 text-right text-zinc-300">#{t.exitDigit ?? '—'}</td>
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
                        : `${t.profit >= 0 ? '+' : ''}$${t.profit.toFixed(2)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
