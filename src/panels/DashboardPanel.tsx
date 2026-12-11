import React, { useMemo } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Link2, RefreshCw } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { computeDigitAnalysis, scanAllMarketSignals } from '../lib/strategies';
import { getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';
import { DigitBarChart } from '../components/DigitBarChart';
import { MarketSelector } from '../components/MarketSelector';
import type { NavTab, OverUnderMode } from '../types/deriv';

interface DashboardPanelProps {
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  onNavigate: (tab: NavTab, opts?: { symbol?: string; evenOddSide?: 'even' | 'odd' | 'switch'; overUnderMode?: OverUnderMode }) => void;
  onOpenCashier: (mode: 'deposit' | 'withdraw') => void;
  onOpenConnect: () => void;
}

export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  selectedSymbol,
  onSelectSymbol,
  onNavigate,
  onOpenCashier,
  onOpenConnect,
}) => {
  const {
    markets,
    settings,
    isAuthorized,
    isVirtual,
    activeLoginId,
    activeCurrency,
    balance,
    paperBalance,
    accountList,
    switchAccount,
    trades,
    sessionProfit,
    sessionWins,
    sessionLosses,
    topUpVirtualAccount,
    mpesaRates,
  } = useDeriv();

  const currentMarket = markets[selectedSymbol];
  const analysis = useMemo(
    () => computeDigitAnalysis(currentMarket?.digits ?? [], settings.tickWindow),
    [currentMarket?.digits, settings.tickWindow]
  );

  const signals = useMemo(
    () => scanAllMarketSignals(markets, settings.tickWindow),
    [markets, settings.tickWindow]
  );

  const totalClosed = sessionWins + sessionLosses;
  const winRate = totalClosed > 0 ? Math.round((sessionWins / totalClosed) * 100) : 0;
  const displayBalance = isAuthorized ? balance : paperBalance;
  const accountTypeText = !isAuthorized
    ? 'Paper Testing Wallet'
    : isVirtual
    ? 'Deriv Demo Account'
    : 'Deriv Real Account';

  const handleOpenSignal = (sig: (typeof signals)[number]) => {
    if (sig.strategyKey === 'even' || sig.strategyKey === 'odd') {
      onNavigate('even-odd', { symbol: sig.symbol, evenOddSide: sig.strategyKey });
    } else if (sig.strategyKey === 'evn-switch') {
      onNavigate('even-odd', { symbol: sig.symbol, evenOddSide: 'switch' });
    } else if (sig.strategyKey === 'auto-trader') {
      onNavigate('auto-trader', { symbol: sig.symbol });
    } else {
      onNavigate('over-under', { symbol: sig.symbol, overUnderMode: sig.strategyKey });
    }
  };

  return (
    <div className="space-y-6">
      {/* Deriv-style Wallet / Account Status Card */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 sm:gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-zinc-400">
              <span
                className={
                  !isAuthorized
                    ? 'text-[#FACC15]'
                    : isVirtual
                    ? 'text-[#3B82F6]'
                    : 'text-[#00C853]'
                }
              >
                {accountTypeText}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-zinc-300">{activeLoginId || 'Not Linked'}</span>
              <span aria-hidden="true">·</span>
              <span>{activeCurrency}</span>
            </div>

            <div className="flex items-baseline gap-2.5 sm:gap-3">
              <h2 className="text-3xl sm:text-5xl font-black font-display tabular-nums tracking-tight text-white">
                {displayBalance.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </h2>
              <span className="text-sm sm:text-base font-black text-[#00C853]">{activeCurrency}</span>
            </div>

            <p className="text-xs font-mono tabular-nums text-zinc-500">
              ≈ KES {Math.round(displayBalance * mpesaRates.withdrawRate).toLocaleString()} via M-PesaFX ({mpesaRates.withdrawRate}/USD)
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => onOpenCashier('deposit')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0 px-4 sm:px-5 py-2.5 sm:py-3 bg-[#00C853] hover:bg-[#16A34A] text-black text-sm font-black rounded-md transition-colors whitespace-nowrap"
            >
              <ArrowDownLeft className="w-4 h-4" />
              Deposit
            </button>
            <button
              type="button"
              onClick={() => onOpenCashier('withdraw')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0 px-4 sm:px-5 py-2.5 sm:py-3 bg-[#121B15] hover:bg-[#1A261E] border border-[#2A3B30] text-white text-sm font-black rounded-md transition-colors whitespace-nowrap"
            >
              <ArrowUpRight className="w-4 h-4" />
              Withdraw
            </button>
            {(!isAuthorized || isVirtual) && (
              <button
                type="button"
                onClick={() => void topUpVirtualAccount()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3.5 sm:px-4 py-2.5 sm:py-3 bg-[#050706] hover:bg-[#121B15] border border-[#1E2A22] text-zinc-300 text-xs font-black rounded-md transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reset Demo
              </button>
            )}
            <button
              type="button"
              onClick={onOpenConnect}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3.5 sm:px-4 py-2.5 sm:py-3 bg-[#050706] hover:bg-[#121B15] border border-[#1E2A22] text-zinc-200 text-xs font-black rounded-md transition-colors whitespace-nowrap ${
                !isAuthorized || isVirtual ? '' : 'col-span-2 sm:col-span-1'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 text-[#00C853]" />
              {isAuthorized ? 'Switch / Auth' : 'Connect Deriv'}
            </button>
          </div>
        </div>

        {/* Linked Real / Demo account switcher strip when authorized */}
        {accountList.length > 1 && (
          <div className="mt-5 pt-4 border-t border-[#1A241E] flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            <span className="text-xs font-bold text-zinc-500 mr-1 whitespace-nowrap shrink-0">Deriv Accounts:</span>
            {accountList.map((acct) => {
              const isCurrent = acct.loginid === activeLoginId;
              return (
                <button
                  key={acct.loginid}
                  type="button"
                  onClick={async () => {
                    if (isCurrent) return;
                    const ok = await switchAccount(acct.loginid);
                    if (!ok) onOpenConnect();
                  }}
                  className={`px-3 py-1.5 text-xs font-mono font-bold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    isCurrent
                      ? 'bg-[#00C853] text-black border-[#00C853] font-black'
                      : 'bg-[#050706] text-zinc-300 border-[#1E2A22] hover:border-[#00C853]'
                  }`}
                >
                  {acct.is_virtual ? 'DEMO' : 'REAL'} · {acct.loginid} ({acct.currency})
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4-column Session KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3.5 sm:p-4">
          <p className="text-xs font-bold text-zinc-400">Session Net P&L</p>
          <p
            className={`mt-1.5 text-xl sm:text-3xl font-black font-mono tabular-nums ${
              sessionProfit > 0
                ? 'text-[#00C853]'
                : sessionProfit < 0
                ? 'text-[#EF4444]'
                : 'text-white'
            }`}
          >
            {sessionProfit >= 0 ? '+' : ''}${sessionProfit.toFixed(2)}
          </p>
        </div>
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3.5 sm:p-4">
          <p className="text-xs font-bold text-zinc-400">Win Rate</p>
          <p className="mt-1.5 text-xl sm:text-3xl font-black font-mono tabular-nums text-white">
            {winRate}%
          </p>
        </div>
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3.5 sm:p-4">
          <p className="text-xs font-bold text-zinc-400">Won / Lost</p>
          <p className="mt-1.5 text-xl sm:text-3xl font-black font-mono tabular-nums text-white">
            <span className="text-[#00C853]">{sessionWins}</span>
            <span className="text-zinc-600 mx-1">/</span>
            <span className="text-[#EF4444]">{sessionLosses}</span>
          </p>
        </div>
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3.5 sm:p-4">
          <p className="text-xs font-bold text-zinc-400">Active AI Signals</p>
          <p className="mt-1.5 text-xl sm:text-3xl font-black font-mono tabular-nums text-[#00C853]">
            {signals.length}
          </p>
        </div>
      </section>

      {/* Live Digit Distribution Preview */}
      <section className="space-y-3">
        <MarketSelector selectedSymbol={selectedSymbol} onSelectSymbol={onSelectSymbol} />
        <DigitBarChart
          analysis={analysis}
          lastDigit={currentMarket?.lastDigit ?? null}
          recentDigits={currentMarket?.digits ?? []}
          formattedQuote={currentMarket?.formattedQuote ?? '—'}
          direction={currentMarket?.direction ?? 'flat'}
        />
      </section>

      {/* Bottom 2-column split: Top Signals & Recent Trades */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        {/* Live Signals */}
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#1A241E]">
            <h3 className="text-base font-black text-white">Top Live Signals</h3>
            <button
              type="button"
              onClick={() => onNavigate('ai-signals')}
              className="inline-flex items-center gap-1 text-xs font-black text-[#00C853] hover:underline"
            >
              All Signals
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#17201A] flex-1">
            {signals.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                Waiting for live Deriv tick history to compute signals...
              </div>
            ) : (
              signals.slice(0, 6).map((sig) => (
                <div
                  key={sig.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[#101813] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-black text-white">
                      <span className="truncate">{sig.shortName}</span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-[#00C853] whitespace-nowrap">{sig.strategyLabel}</span>
                      {sig.entryNow && (
                        <span className="text-[10px] font-mono font-black text-[#FACC15]">
                          ENTRY NOW
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">{sig.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenSignal(sig)}
                    className="px-3 py-1.5 bg-[#121D16] hover:bg-[#00C853] hover:text-black border border-[#24362A] text-xs font-black text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Trades */}
        <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#1A241E]">
            <h3 className="text-base font-black text-white">Recent Executions</h3>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="inline-flex items-center gap-1 text-xs font-black text-[#00C853] hover:underline"
            >
              Full Activity
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#17201A] flex-1">
            {trades.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                No trades executed in this session yet. Launch Even / Odd, Auto Trader, or Over / Under to begin.
              </div>
            ) : (
              trades.slice(0, 6).map((tr) => (
                <div
                  key={tr.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-black text-white truncate">
                      {MARKET_BY_SYMBOL[tr.symbol]?.shortName || tr.symbol} ·{' '}
                      {getContractLabel(tr.contractType, tr.barrier)}
                    </p>
                    <p className="text-zinc-500 mt-0.5">
                      {tr.source} · {tr.mode.toUpperCase()} · Entry #{tr.entryDigit ?? '—'} → Exit #{tr.exitDigit ?? '—'}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p
                      className={`font-black text-sm ${
                        tr.status === 'won'
                          ? 'text-[#00C853]'
                          : tr.status === 'lost' || tr.status === 'error'
                          ? 'text-[#EF4444]'
                          : 'text-[#FACC15]'
                      }`}
                    >
                      {tr.status === 'open'
                        ? 'OPEN'
                        : tr.status === 'error'
                        ? 'ERR'
                        : `${tr.profit >= 0 ? '+' : ''}$${tr.profit.toFixed(2)}`}
                    </p>
                    <p className="text-[10px] text-zinc-500">Stake ${tr.stake.toFixed(2)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
