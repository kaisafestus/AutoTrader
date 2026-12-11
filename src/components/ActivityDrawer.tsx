import React, { useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';

interface ActivityDrawerProps {
  open: boolean;
  onClose: () => void;
}

type MiniTab = 'summary' | 'transactions' | 'positions';

export const ActivityDrawer: React.FC<ActivityDrawerProps> = ({ open, onClose }) => {
  const {
    trades,
    clearSessionTrades,
    activeCurrency,
    sessionProfit,
    sessionWins,
    sessionLosses,
    markets,
  } = useDeriv();

  const [miniTab, setMiniTab] = useState<MiniTab>('summary');

  const stats = useMemo(() => {
    let totalStake = 0;
    let totalPayout = 0;
    let runs = 0;
    for (const t of trades) {
      if (t.status === 'error') continue;
      runs += 1;
      totalStake += t.stake;
      if (t.status === 'won') totalPayout += t.payout;
    }
    const openTrades = trades.filter((t) => t.status === 'open');
    const closedCount = sessionWins + sessionLosses;
    const winRate = closedCount > 0 ? Math.round((sessionWins / closedCount) * 100) : 0;
    return {
      runs,
      totalStake: Number(totalStake.toFixed(2)),
      totalPayout: Number(totalPayout.toFixed(2)),
      openTrades,
      winRate,
    };
  }, [trades, sessionWins, sessionLosses]);

  if (!open) return null;

  const latestTrade = trades[0] || null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Activity">
      <div className="fixed inset-0 bg-black/60" onClick={onClose} />

      <aside className="relative z-10 w-full max-w-[390px] h-dvh bg-[#070A08] border-l border-[#1E2A22] flex flex-col">
        {/* Drawer Header */}
        <div className="h-14 sm:h-16 px-4 border-b border-[#1A241E] flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-base font-black text-white tracking-tight">Activity</h2>
          <div className="flex items-center gap-1.5">
            {trades.length > 0 && (
              <button
                type="button"
                onClick={clearSessionTrades}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0F1612] hover:bg-[#19241D] border border-[#243329] text-[11px] font-black text-zinc-300 rounded-md transition-colors"
                title="Reset session statistics"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-[#141D17]"
              aria-label="Close activity drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3 Mini Tabs: Summary | Transactions | Positions */}
        <div className="px-4 pt-3 pb-2 border-b border-[#1A241E] shrink-0">
          <div className="grid grid-cols-3 gap-1 bg-[#050706] border border-[#1E2A22] rounded-md p-1">
            {[
              { id: 'summary' as const, label: 'Summary' },
              { id: 'transactions' as const, label: 'Transactions' },
              { id: 'positions' as const, label: `Positions (${stats.openTrades.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMiniTab(t.id)}
                className={`py-1.5 px-1.5 text-[11px] font-black rounded-sm transition-colors whitespace-nowrap truncate ${
                  miniTab === t.id
                    ? 'bg-[#00C853] text-black'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Mini Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {miniTab === 'summary' && (
            <>
              {latestTrade ? (
                <div className="bg-[#0B100D] border border-[#1E2A22] rounded-md p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-zinc-400">Latest Contract</span>
                    <span
                      className={`font-mono font-black uppercase ${
                        latestTrade.status === 'won'
                          ? 'text-[#00C853]'
                          : latestTrade.status === 'lost' || latestTrade.status === 'error'
                          ? 'text-[#EF4444]'
                          : 'text-[#FACC15]'
                      }`}
                    >
                      {latestTrade.status}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-black text-white">
                      {MARKET_BY_SYMBOL[latestTrade.symbol]?.shortName || latestTrade.symbol} ·{' '}
                      {getContractLabel(latestTrade.contractType, latestTrade.barrier)}
                    </p>
                    <p
                      className={`font-mono tabular-nums text-sm font-black ${
                        latestTrade.status === 'won'
                          ? 'text-[#00C853]'
                          : latestTrade.status === 'lost'
                          ? 'text-[#EF4444]'
                          : 'text-zinc-300'
                      }`}
                    >
                      {latestTrade.status === 'open'
                        ? `$${latestTrade.stake.toFixed(2)}`
                        : latestTrade.status === 'error'
                        ? 'ERR'
                        : `${latestTrade.profit >= 0 ? '+' : ''}${latestTrade.profit.toFixed(2)} ${activeCurrency}`}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 pt-1.5 border-t border-[#17201A]">
                    <span>
                      Entry #{latestTrade.entryDigit ?? '—'} → Exit #{latestTrade.exitDigit ?? '—'}
                    </span>
                    <span>{new Date(latestTrade.timestamp).toLocaleTimeString()}</span>
                  </div>
                  {latestTrade.errorMessage && (
                    <p className="text-[11px] text-[#FCA5A5] font-semibold leading-snug">
                      {latestTrade.errorMessage}
                    </p>
                  )}
                </div>
              ) : (
                <div className="bg-[#0B100D] border border-[#1E2A22] rounded-md p-6 text-center">
                  <p className="text-sm font-black text-zinc-300">No runs yet</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    When your bot runs, live summary stats and contracts appear here.
                  </p>
                </div>
              )}

              {/* Compact Win Rate / Stake Breakdown */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-[#0B100D] border border-[#1E2A22] rounded-md p-3">
                  <span className="text-zinc-400 font-bold">Total Stake</span>
                  <p className="font-mono tabular-nums text-sm font-black text-white mt-1">
                    {stats.totalStake.toFixed(2)} {activeCurrency}
                  </p>
                </div>
                <div className="bg-[#0B100D] border border-[#1E2A22] rounded-md p-3">
                  <span className="text-zinc-400 font-bold">Total Payout</span>
                  <p className="font-mono tabular-nums text-sm font-black text-[#00C853] mt-1">
                    {stats.totalPayout.toFixed(2)} {activeCurrency}
                  </p>
                </div>
              </div>

              {/* Recent 5 quick rows */}
              {trades.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] font-black text-zinc-400">
                    <span>Recent Runs</span>
                    <span className="font-mono tabular-nums">Win Rate {stats.winRate}%</span>
                  </div>
                  <div className="divide-y divide-[#17201A] border border-[#1E2A22] rounded-md overflow-hidden">
                    {trades.slice(0, 8).map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B100D] text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">
                            {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol} ·{' '}
                            {getContractLabel(t.contractType, t.barrier)}
                          </p>
                          <p className="text-[10px] font-mono text-zinc-500">
                            {t.source} · #{t.entryDigit ?? '—'} → #{t.exitDigit ?? '—'}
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
                            : `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {miniTab === 'transactions' && (
            <>
              {trades.length === 0 ? (
                <div className="bg-[#0B100D] border border-[#1E2A22] rounded-md p-6 text-center">
                  <p className="text-sm font-black text-zinc-300">No transactions yet</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Executed bot and manual trades will be listed here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#17201A] border border-[#1E2A22] rounded-md overflow-hidden">
                  {trades.map((t) => (
                    <div key={t.id} className="px-3 py-2.5 bg-[#0B100D] space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-white truncate">
                          {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol} ·{' '}
                          {getContractLabel(t.contractType, t.barrier)}
                        </span>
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
                            ? 'ERROR'
                            : `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)} ${activeCurrency}`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                        <span>Ref: {t.contractId || t.id.slice(0, 10)}</span>
                        <span>{new Date(t.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                        <span>
                          Stake {t.stake.toFixed(2)} · Payout {t.payout.toFixed(2)}
                        </span>
                        <span>
                          #{t.entryDigit ?? '—'} → #{t.exitDigit ?? '—'}
                        </span>
                      </div>
                      {t.errorMessage && (
                        <p className="text-[10px] text-[#FCA5A5] leading-snug">{t.errorMessage}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {miniTab === 'positions' && (
            <>
              {stats.openTrades.length === 0 ? (
                <div className="bg-[#0B100D] border border-[#1E2A22] rounded-md p-6 text-center">
                  <p className="text-sm font-black text-zinc-300">No open positions</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Active in-flight contracts appear here until they settle.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {stats.openTrades.map((t) => {
                    const liveMkt = markets[t.symbol];
                    return (
                      <div
                        key={t.id}
                        className="bg-[#0B100D] border border-[#00C853]/40 rounded-md p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-white">
                            {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol} ·{' '}
                            {getContractLabel(t.contractType, t.barrier)}
                          </span>
                          <span className="font-mono font-black text-[#FACC15]">OPEN</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-zinc-400">
                          <div>
                            Buy Price:{' '}
                            <span className="text-white font-bold">
                              {t.stake.toFixed(2)} {activeCurrency}
                            </span>
                          </div>
                          <div className="text-right">
                            Live Spot:{' '}
                            <span className="text-[#00C853] font-bold">
                              {liveMkt?.formattedQuote || '—'}
                            </span>
                          </div>
                          <div>Entry Digit: #{t.entryDigit ?? '—'}</div>
                          <div className="text-right">Ref: {t.contractId || t.id.slice(0, 8)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Classic Deriv-Style Pinned Bottom Stats Grid */}
        <div className="border-t border-[#1E2A22] bg-[#0B100D] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-[#050706] border border-[#1A241E] rounded-md py-2 px-2">
              <p className="text-[10px] font-bold text-zinc-400">No. of runs</p>
              <p className="font-mono tabular-nums text-base font-black text-white mt-0.5">
                {stats.runs}
              </p>
            </div>
            <div className="bg-[#050706] border border-[#1A241E] rounded-md py-2 px-2">
              <p className="text-[10px] font-bold text-zinc-400">Contracts won</p>
              <p className="font-mono tabular-nums text-base font-black text-[#00C853] mt-0.5">
                {sessionWins}
              </p>
            </div>
            <div className="bg-[#050706] border border-[#1A241E] rounded-md py-2 px-2">
              <p className="text-[10px] font-bold text-zinc-400">Contracts lost</p>
              <p className="font-mono tabular-nums text-base font-black text-[#EF4444] mt-0.5">
                {sessionLosses}
              </p>
            </div>
          </div>

          <div className="bg-[#050706] border border-[#1A241E] rounded-md px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-xs font-black text-zinc-300">Total profit / loss</span>
            <span
              className={`font-mono tabular-nums text-lg font-black ${
                sessionProfit > 0
                  ? 'text-[#00C853]'
                  : sessionProfit < 0
                  ? 'text-[#EF4444]'
                  : 'text-white'
              }`}
            >
              {sessionProfit >= 0 ? '+' : ''}
              {sessionProfit.toFixed(2)} {activeCurrency}
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
};
