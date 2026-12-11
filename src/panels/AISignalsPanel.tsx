import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { scanAllMarketSignals } from '../lib/strategies';
import { DERIV_MARKETS, TICK_WINDOW_OPTIONS } from '../lib/markets';
import type { MarketSignal, NavTab, OverUnderMode, SignalStrategyKey } from '../types/deriv';

interface AISignalsPanelProps {
  onNavigate: (
    tab: NavTab,
    opts?: { symbol?: string; evenOddSide?: 'even' | 'odd' | 'switch'; overUnderMode?: OverUnderMode }
  ) => void;
}

const FILTER_TABS: Array<{ key: 'all' | SignalStrategyKey; label: string }> = [
  { key: 'all', label: 'All Signals' },
  { key: 'even', label: 'Even' },
  { key: 'odd', label: 'Odd' },
  { key: 'evn-switch', label: 'Evn Switch' },
  { key: 'auto-trader', label: 'Auto Trader' },
  { key: 'over1', label: 'Over 1' },
  { key: 'under8', label: 'Under 8' },
  { key: 'over2', label: 'Over 2' },
];

export const AISignalsPanel: React.FC<AISignalsPanelProps> = ({ onNavigate }) => {
  const { markets, settings, updateSettings } = useDeriv();
  const [filter, setFilter] = useState<'all' | SignalStrategyKey>('all');
  const [search, setSearch] = useState('');
  const [entryOnly, setEntryOnly] = useState(false);

  const allSignals = useMemo(
    () => scanAllMarketSignals(markets, settings.tickWindow),
    [markets, settings.tickWindow]
  );

  const loadedMarketsCount = useMemo(
    () => DERIV_MARKETS.filter((m) => (markets[m.symbol]?.digits.length ?? 0) >= 20).length,
    [markets]
  );

  const filteredSignals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSignals.filter((sig) => {
      if (filter !== 'all' && sig.strategyKey !== filter) return false;
      if (entryOnly && !sig.entryNow) return false;
      if (
        q &&
        !sig.marketName.toLowerCase().includes(q) &&
        !sig.symbol.toLowerCase().includes(q) &&
        !sig.strategyLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allSignals, filter, entryOnly, search]);

  const countsByKey = useMemo(() => {
    const map: Record<string, number> = { all: allSignals.length };
    for (const s of allSignals) {
      map[s.strategyKey] = (map[s.strategyKey] || 0) + 1;
    }
    return map;
  }, [allSignals]);

  const handleOpen = (sig: MarketSignal) => {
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
    <div className="space-y-5">
      {/* Scanner Summary Bar */}
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-black text-white">Cross-Market Strategy Signals</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Scanning {loadedMarketsCount}/{DERIV_MARKETS.length} Deriv indices using live {settings.tickWindow}-tick digit distributions across every NeoTrades strategy.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-zinc-400">Window</span>
          <div className="flex items-center bg-[#050706] border border-[#1E2A22] rounded-md p-0.5">
            {TICK_WINDOW_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => updateSettings({ tickWindow: w })}
                className={`px-2 py-1 text-xs font-mono font-bold rounded-sm tabular-nums ${
                  settings.tickWindow === w
                    ? 'bg-[#00C853] text-black font-black'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto sm:flex-wrap bg-[#0B100D] border border-[#1E2A22] rounded-md p-1">
          {FILTER_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`px-3 py-1.5 text-xs font-black rounded-sm transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                filter === t.key
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {t.label} ({countsByKey[t.key] || 0})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={entryOnly}
              onChange={(e) => setEntryOnly(e.target.checked)}
              className="accent-[#00C853] w-4 h-4"
            />
            Entry tick active now
          </label>

          <div className="relative flex-1 min-w-[180px] sm:w-56">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter market..."
              className="w-full min-h-[40px] sm:min-h-0 bg-[#0B100D] border border-[#1E2A22] rounded-md pl-8 pr-3 py-2 text-base sm:text-xs text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
        </div>
      </div>

      {/* Signals Container */}
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
        {/* Mobile Signal Cards */}
        <div className="md:hidden divide-y divide-[#17201A]">
          {filteredSignals.length === 0 ? (
            <p className="py-10 px-4 text-center text-sm text-zinc-500">
              {loadedMarketsCount === 0
                ? 'Connecting to Deriv WebSocket tick feeds...'
                : 'No markets currently match the selected filter.'}
            </p>
          ) : (
            filteredSignals.map((sig) => (
              <div
                key={`m-${sig.id}`}
                className={`p-4 space-y-2.5 ${sig.entryNow ? 'bg-[#0D1E13]' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-white">{sig.marketName}</span>
                      <span className="text-xs font-black text-[#00C853]">{sig.strategyLabel}</span>
                      {sig.entryNow && (
                        <span className="text-[10px] font-mono font-black text-[#FACC15]">
                          HIT NOW
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                      {sig.contractSummary} · Entry:{' '}
                      <span className="text-[#FACC15] font-black">
                        {sig.entryDigits.length > 0 ? sig.entryDigits.join(', ') : 'Instant'}
                      </span>{' '}
                      · Live:{' '}
                      <span className={sig.entryNow ? 'text-[#00C853] font-black' : 'text-white font-black'}>
                        {sig.lastDigit ?? '—'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpen(sig)}
                    className="inline-flex items-center gap-1 px-3 py-2 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md shrink-0"
                  >
                    Load
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <p className="text-zinc-400 truncate">{sig.summary}</p>
                  <span className="font-mono tabular-nums shrink-0">
                    <span className="text-[#00C853] font-black">{sig.greenDigit}</span>/
                    <span className="text-[#3B82F6] font-black">{sig.blueDigit}</span>/
                    <span className="text-[#FACC15] font-black">{sig.yellowDigit}</span>/
                    <span className="text-[#EF4444] font-black">{sig.redDigit}</span>
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Signals Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
              <tr>
                <th className="py-3 px-4 font-black">Market</th>
                <th className="py-3 px-4 font-black">Strategy</th>
                <th className="py-3 px-4 font-black">Contract</th>
                <th className="py-3 px-4 font-black">Bar Ranks (G/B/Y/R)</th>
                <th className="py-3 px-4 font-black text-center">Entry Digit(s)</th>
                <th className="py-3 px-4 font-black text-center">Live Tick</th>
                <th className="py-3 px-4 font-black">Condition Proof</th>
                <th className="py-3 px-4 font-black text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#17201A]">
              {filteredSignals.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-zinc-500">
                    {loadedMarketsCount === 0
                      ? 'Connecting to Deriv WebSocket tick feeds...'
                      : 'No markets currently match the selected filter.'}
                  </td>
                </tr>
              ) : (
                filteredSignals.map((sig) => (
                  <tr
                    key={sig.id}
                    className={`transition-colors ${
                      sig.entryNow ? 'bg-[#0D1E13] hover:bg-[#112819]' : 'hover:bg-[#101813]'
                    }`}
                  >
                    <td className="py-3 px-4 font-black text-white whitespace-nowrap">
                      {sig.marketName}
                    </td>
                    <td className="py-3 px-4 font-black text-[#00C853] whitespace-nowrap">
                      {sig.strategyLabel}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-200 whitespace-nowrap">
                      {sig.contractSummary}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                      <span className="text-[#00C853] font-black">{sig.greenDigit}</span>
                      <span className="text-zinc-600 mx-0.5">/</span>
                      <span className="text-[#3B82F6] font-black">{sig.blueDigit}</span>
                      <span className="text-zinc-600 mx-0.5">/</span>
                      <span className="text-[#FACC15] font-black">{sig.yellowDigit}</span>
                      <span className="text-zinc-600 mx-0.5">/</span>
                      <span className="text-[#EF4444] font-black">{sig.redDigit}</span>
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-black text-[#FACC15] whitespace-nowrap">
                      {sig.entryDigits.length > 0 ? sig.entryDigits.join(', ') : 'Instant'}
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-black tabular-nums whitespace-nowrap">
                      <span className={sig.entryNow ? 'text-[#00C853]' : 'text-white'}>
                        {sig.lastDigit ?? '—'}
                      </span>
                      {sig.entryNow && (
                        <span className="ml-1.5 text-[10px] text-[#FACC15]">HIT</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-zinc-400 max-w-xs truncate">{sig.summary}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpen(sig)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md transition-colors"
                      >
                        Load
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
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
