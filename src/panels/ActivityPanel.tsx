import React, { useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { getContractLabel, MARKET_BY_SYMBOL } from '../lib/markets';

type ActivityTab = 'session' | 'statement' | 'profit';

export const ActivityPanel: React.FC = () => {
  const {
    isAuthorized,
    trades,
    clearSessionTrades,
    statementTxs,
    profitTable,
    refreshAccountReports,
    activeCurrency,
  } = useDeriv();

  const [tab, setTab] = useState<ActivityTab>('session');
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'live' | 'demo' | 'paper'>('all');
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const modeScopedTrades = useMemo(() => {
    if (modeFilter === 'all') return trades;
    return trades.filter((t) => t.mode === modeFilter);
  }, [trades, modeFilter]);

  const profitabilityStats = useMemo(() => {
    let won = 0;
    let lost = 0;
    let open = 0;
    let staked = 0;
    let payout = 0;
    let netProfit = 0;

    const bySource = new Map<
      string,
      { source: string; won: number; lost: number; open: number; staked: number; profit: number }
    >();

    for (const t of modeScopedTrades) {
      if (t.status === 'error') continue;
      let bucket = bySource.get(t.source);
      if (!bucket) {
        bucket = { source: t.source, won: 0, lost: 0, open: 0, staked: 0, profit: 0 };
        bySource.set(t.source, bucket);
      }

      if (t.status === 'won') {
        won++;
        staked += t.stake;
        payout += t.payout;
        netProfit += t.profit;
        bucket.won++;
        bucket.staked += t.stake;
        bucket.profit += t.profit;
      } else if (t.status === 'lost') {
        lost++;
        staked += t.stake;
        netProfit += t.profit;
        bucket.lost++;
        bucket.staked += t.stake;
        bucket.profit += t.profit;
      } else if (t.status === 'open') {
        open++;
        bucket.open++;
      }
    }

    const settled = won + lost;
    const winRate = settled > 0 ? (won / settled) * 100 : 0;
    const roi = staked > 0 ? (netProfit / staked) * 100 : 0;
    const strategies = Array.from(bySource.values()).sort((a, b) => b.won + b.lost - (a.won + a.lost));

    return { won, lost, open, settled, staked, payout, netProfit, winRate, roi, strategies };
  }, [modeScopedTrades]);

  const filteredSession = useMemo(() => {
    const q = search.trim().toLowerCase();
    return modeScopedTrades.filter((t) => {
      if (actionFilter !== 'all' && t.status !== actionFilter) return false;
      if (
        q &&
        !t.symbol.toLowerCase().includes(q) &&
        !t.marketName.toLowerCase().includes(q) &&
        !t.source.toLowerCase().includes(q) &&
        !String(t.contractId || '').includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [modeScopedTrades, actionFilter, search]);

  const filteredStatement = useMemo(() => {
    const q = search.trim().toLowerCase();
    return statementTxs.filter((tx) => {
      if (actionFilter !== 'all' && tx.action_type !== actionFilter) return false;
      if (
        q &&
        !String(tx.transaction_id).includes(q) &&
        !(tx.longcode || '').toLowerCase().includes(q) &&
        !(tx.shortcode || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [statementTxs, actionFilter, search]);

  const filteredProfit = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profitTable.filter((row) => {
      const net = row.sell_price - row.buy_price;
      if (actionFilter === 'won' && net <= 0) return false;
      if (actionFilter === 'lost' && net > 0) return false;
      if (
        q &&
        !String(row.contract_id).includes(q) &&
        !(row.longcode || '').toLowerCase().includes(q) &&
        !(row.shortcode || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [profitTable, actionFilter, search]);

  const exportCsv = () => {
    let csv = '';
    if (tab === 'session') {
      csv = [
        'Time,Ref,Market,Source,Mode,Contract,EntryDigit,ExitDigit,Stake,Payout,Profit,Status',
        ...filteredSession.map((t) =>
          [
            new Date(t.timestamp).toISOString(),
            t.contractId || t.id,
            t.symbol,
            t.source,
            t.mode,
            getContractLabel(t.contractType, t.barrier),
            t.entryDigit ?? '',
            t.exitDigit ?? '',
            t.stake.toFixed(2),
            t.payout.toFixed(2),
            t.profit.toFixed(2),
            t.status,
          ].join(',')
        ),
      ].join('\n');
    } else if (tab === 'statement') {
      csv = [
        'TransactionID,Action,Time,Amount,BalanceAfter,Shortcode',
        ...filteredStatement.map((tx) =>
          [
            tx.transaction_id,
            tx.action_type,
            new Date(tx.transaction_time * 1000).toISOString(),
            tx.amount,
            tx.balance_after,
            `"${(tx.shortcode || '').replace(/"/g, '""')}"`,
          ].join(',')
        ),
      ].join('\n');
    } else {
      csv = [
        'ContractID,TransactionID,PurchaseTime,SellTime,BuyPrice,SellPrice,Profit,Shortcode',
        ...filteredProfit.map((r) =>
          [
            r.contract_id,
            r.transaction_id,
            new Date(r.purchase_time * 1000).toISOString(),
            new Date(r.sell_time * 1000).toISOString(),
            r.buy_price,
            r.sell_price,
            (r.sell_price - r.buy_price).toFixed(2),
            `"${(r.shortcode || '').replace(/"/g, '""')}"`,
          ].join(',')
        ),
      ].join('\n');
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neotrades-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar matching Deriv Reports (Saved History / Statement / Profit Table) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3 sm:p-3.5">
        <div className="flex items-center gap-1 overflow-x-auto bg-[#050706] border border-[#1A241E] rounded-md p-1">
          {[
            { key: 'session' as const, label: `Saved History (${trades.length})` },
            { key: 'statement' as const, label: `Statement (${statementTxs.length})` },
            { key: 'profit' as const, label: `Profit Table (${profitTable.length})` },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setActionFilter('all');
                setConfirmClear(false);
              }}
              className={`px-3 py-1.5 text-xs font-black rounded-sm whitespace-nowrap shrink-0 transition-colors ${
                tab === item.key
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'session' && (
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'all' | 'live' | 'demo' | 'paper')}
              className="min-h-[38px] sm:min-h-0 bg-[#050706] border border-[#1E2A22] rounded-md px-2.5 py-1.5 text-base sm:text-xs font-bold text-zinc-200 focus:outline-none focus:border-[#00C853]"
              aria-label="Filter by account mode"
            >
              <option value="all">All Modes</option>
              <option value="live">Live Only</option>
              <option value="demo">Demo Only</option>
              <option value="paper">Paper Only</option>
            </select>
          )}

          <div className="relative flex-1 min-w-[140px] sm:w-44">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ref ID or market..."
              className="w-full min-h-[38px] sm:min-h-0 bg-[#050706] border border-[#1E2A22] rounded-md pl-8 pr-3 py-1.5 text-base sm:text-xs text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="min-h-[38px] sm:min-h-0 bg-[#050706] border border-[#1E2A22] rounded-md px-2.5 py-1.5 text-base sm:text-xs font-bold text-zinc-200 focus:outline-none focus:border-[#00C853]"
          >
            <option value="all">All Status</option>
            {tab === 'statement' ? (
              <>
                <option value="buy">Buy</option>
                <option value="sell">Sell</option>
                <option value="deposit">Deposit</option>
                <option value="withdrawal">Withdrawal</option>
              </>
            ) : (
              <>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
                {tab === 'session' && <option value="open">Open</option>}
              </>
            )}
          </select>

          {isAuthorized && (
            <button
              type="button"
              onClick={refreshAccountReports}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#121D16] hover:bg-[#192A20] border border-[#24362A] text-xs font-black text-white rounded-md"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync
            </button>
          )}

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#121D16] hover:bg-[#192A20] border border-[#24362A] text-xs font-black text-white rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>

          {tab === 'session' && trades.length > 0 && (
            confirmClear ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    clearSessionTrades();
                    setConfirmClear(false);
                  }}
                  className="px-2.5 py-1.5 bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-black text-white rounded-md"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-1.5 bg-[#121D16] border border-[#24362A] text-xs font-black text-zinc-300 rounded-md"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#1F1010] hover:bg-[#2C1515] border border-[#442222] text-xs font-black text-[#FCA5A5] rounded-md"
                aria-label="Clear saved trade history"
                title="Clear saved trade history"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Persistent Profitability Overview & Per-Strategy Breakdown */}
      {tab === 'session' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4">
              <p className="text-[11px] font-bold text-zinc-400">No. of Runs (Saved)</p>
              <p className="text-2xl font-black font-mono tabular-nums text-white mt-1">
                {profitabilityStats.settled}
                {profitabilityStats.open > 0 && (
                  <span className="ml-1.5 text-xs text-[#FACC15]">+{profitabilityStats.open} open</span>
                )}
              </p>
              <p className="text-[11px] font-mono text-zinc-500 mt-1">
                <span className="text-[#00C853]">{profitabilityStats.won} won</span> ·{' '}
                <span className="text-[#EF4444]">{profitabilityStats.lost} lost</span>
              </p>
            </div>

            <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4">
              <p className="text-[11px] font-bold text-zinc-400">Win Rate</p>
              <p className="text-2xl font-black font-mono tabular-nums text-white mt-1">
                {profitabilityStats.winRate.toFixed(1)}%
              </p>
              <p className="text-[11px] font-mono text-zinc-500 mt-1">
                Auto-saved in browser (up to 2,000)
              </p>
            </div>

            <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4">
              <p className="text-[11px] font-bold text-zinc-400">Total Staked</p>
              <p className="text-2xl font-black font-mono tabular-nums text-white mt-1">
                ${profitabilityStats.staked.toFixed(2)}
              </p>
              <p className="text-[11px] font-mono text-zinc-500 mt-1">
                Payout: ${profitabilityStats.payout.toFixed(2)}
              </p>
            </div>

            <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4">
              <p className="text-[11px] font-bold text-zinc-400">Net Profit / Loss</p>
              <p
                className={`text-2xl font-black font-mono tabular-nums mt-1 ${
                  profitabilityStats.netProfit > 0
                    ? 'text-[#00C853]'
                    : profitabilityStats.netProfit < 0
                    ? 'text-[#EF4444]'
                    : 'text-white'
                }`}
              >
                {profitabilityStats.netProfit >= 0 ? '+' : ''}${profitabilityStats.netProfit.toFixed(2)}
              </p>
              <p className="text-[11px] font-mono text-zinc-500 mt-1">
                ROI: {profitabilityStats.roi >= 0 ? '+' : ''}
                {profitabilityStats.roi.toFixed(2)}%
              </p>
            </div>
          </div>

          {profitabilityStats.strategies.length > 0 && (
            <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1A241E] flex items-center justify-between">
                <h3 className="text-xs font-black text-white">Profitability by Strategy</h3>
                <span className="text-[11px] font-mono text-zinc-500 uppercase">
                  {modeFilter === 'all' ? 'All modes' : `${modeFilter} only`}
                </span>
              </div>
              {/* Mobile Strategy Profitability Cards */}
              <div className="md:hidden divide-y divide-[#17201A]">
                {profitabilityStats.strategies.map((s) => {
                  const runs = s.won + s.lost;
                  const wr = runs > 0 ? (s.won / runs) * 100 : 0;
                  const roi = s.staked > 0 ? (s.profit / s.staked) * 100 : 0;
                  return (
                    <div key={`m-${s.source}`} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-black text-white">{s.source}</p>
                        <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                          {runs} runs (<span className="text-[#00C853]">{s.won}W</span>/
                          <span className="text-[#EF4444]">{s.lost}L</span>) · {wr.toFixed(1)}% · $
                          {s.staked.toFixed(2)}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p
                          className={`font-black ${
                            s.profit > 0
                              ? 'text-[#00C853]'
                              : s.profit < 0
                              ? 'text-[#EF4444]'
                              : 'text-white'
                          }`}
                        >
                          {s.profit >= 0 ? '+' : ''}${s.profit.toFixed(2)}
                        </p>
                        <p
                          className={`text-[10px] font-bold ${
                            roi > 0 ? 'text-[#00C853]' : roi < 0 ? 'text-[#EF4444]' : 'text-zinc-500'
                          }`}
                        >
                          ROI {roi >= 0 ? '+' : ''}
                          {roi.toFixed(1)}%
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Strategy Profitability Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                    <tr>
                      <th className="py-2.5 px-4 font-black">Strategy</th>
                      <th className="py-2.5 px-3 font-black text-right">Runs</th>
                      <th className="py-2.5 px-3 font-black text-right">Won</th>
                      <th className="py-2.5 px-3 font-black text-right">Lost</th>
                      <th className="py-2.5 px-3 font-black text-right">Win Rate</th>
                      <th className="py-2.5 px-3 font-black text-right">Staked</th>
                      <th className="py-2.5 px-3 font-black text-right">ROI</th>
                      <th className="py-2.5 px-4 font-black text-right">Net P&L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                    {profitabilityStats.strategies.map((s) => {
                      const runs = s.won + s.lost;
                      const wr = runs > 0 ? (s.won / runs) * 100 : 0;
                      const roi = s.staked > 0 ? (s.profit / s.staked) * 100 : 0;
                      return (
                        <tr key={s.source} className="hover:bg-[#101813]">
                          <td className="py-2.5 px-4 font-sans font-black text-white">{s.source}</td>
                          <td className="py-2.5 px-3 text-right text-zinc-300">{runs}</td>
                          <td className="py-2.5 px-3 text-right text-[#00C853]">{s.won}</td>
                          <td className="py-2.5 px-3 text-right text-[#EF4444]">{s.lost}</td>
                          <td className="py-2.5 px-3 text-right text-zinc-200">{wr.toFixed(1)}%</td>
                          <td className="py-2.5 px-3 text-right text-zinc-300">
                            ${s.staked.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold ${
                              roi > 0 ? 'text-[#00C853]' : roi < 0 ? 'text-[#EF4444]' : 'text-zinc-400'
                            }`}
                          >
                            {roi >= 0 ? '+' : ''}
                            {roi.toFixed(1)}%
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-black ${
                              s.profit > 0
                                ? 'text-[#00C853]'
                                : s.profit < 0
                                ? 'text-[#EF4444]'
                                : 'text-white'
                            }`}
                          >
                            {s.profit >= 0 ? '+' : ''}${s.profit.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Records Surface */}
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-[#17201A]">
          {tab === 'session' && (
            filteredSession.length === 0 ? (
              <p className="py-10 px-4 text-center text-sm text-zinc-500">
                No saved trades recorded yet. Trades auto-save here across refreshes.
              </p>
            ) : (
              filteredSession.map((t) => (
                <div key={`m-${t.id}`} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-white">
                        {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol}
                      </span>
                      <span className="font-mono font-bold text-[#00C853]">
                        {getContractLabel(t.contractType, t.barrier)}
                      </span>
                      <span className="text-[10px] font-mono uppercase text-zinc-500">{t.mode}</span>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                      {t.source} · #{t.entryDigit ?? '—'} → #{t.exitDigit ?? '—'} ·{' '}
                      {new Date(t.timestamp).toLocaleTimeString()}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p
                      className={`text-sm font-black ${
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
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      Stake {t.stake.toFixed(2)} {activeCurrency}
                    </p>
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'statement' && (
            !isAuthorized ? (
              <p className="py-10 px-4 text-center text-sm text-zinc-500">
                Connect your Deriv account to pull your official Deriv Statement.
              </p>
            ) : filteredStatement.length === 0 ? (
              <p className="py-10 px-4 text-center text-sm text-zinc-500">
                No statement transactions found.
              </p>
            ) : (
              filteredStatement.map((tx) => (
                <div key={`m-${tx.transaction_id}`} className="p-4 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-black uppercase text-white">
                      {tx.action_type} · #{tx.transaction_id}
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">
                      {tx.longcode || tx.shortcode || '—'}
                    </p>
                    <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                      {new Date(tx.transaction_time * 1000).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p
                      className={`font-black ${
                        tx.amount >= 0 ? 'text-[#00C853]' : 'text-[#EF4444]'
                      }`}
                    >
                      {tx.amount >= 0 ? '+' : ''}
                      {tx.amount.toFixed(2)}
                    </p>
                    <p className="text-[10px] text-zinc-400">
                      Bal {tx.balance_after.toFixed(2)} {activeCurrency}
                    </p>
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'profit' && (
            !isAuthorized ? (
              <p className="py-10 px-4 text-center text-sm text-zinc-500">
                Connect your Deriv account to load your official Profit Table.
              </p>
            ) : filteredProfit.length === 0 ? (
              <p className="py-10 px-4 text-center text-sm text-zinc-500">
                No closed Deriv contracts found.
              </p>
            ) : (
              filteredProfit.map((r) => {
                const net = r.sell_price - r.buy_price;
                return (
                  <div key={`m-${r.contract_id}`} className="p-4 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono font-black text-white">#{r.contract_id}</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">
                        {r.longcode || r.shortcode}
                      </p>
                      <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                        {new Date(r.sell_time * 1000).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <p className={`font-black ${net >= 0 ? 'text-[#00C853]' : 'text-[#EF4444]'}`}>
                        {net >= 0 ? '+' : ''}
                        {net.toFixed(2)} {activeCurrency}
                      </p>
                      <p className="text-[10px] text-zinc-400">
                        {r.buy_price.toFixed(2)} → {r.sell_price.toFixed(2)}
                      </p>
                    </div>
                  </div>
                );
              })
            )
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          {tab === 'session' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                <tr>
                  <th className="py-3 px-4 font-black">Date & Time</th>
                  <th className="py-3 px-4 font-black">Ref ID</th>
                  <th className="py-3 px-4 font-black">Market</th>
                  <th className="py-3 px-4 font-black">Source</th>
                  <th className="py-3 px-4 font-black">Contract</th>
                  <th className="py-3 px-4 font-black text-center">Mode</th>
                  <th className="py-3 px-4 font-black text-right">Entry → Exit</th>
                  <th className="py-3 px-4 font-black text-right">Buy Price</th>
                  <th className="py-3 px-4 font-black text-right">Payout</th>
                  <th className="py-3 px-4 font-black text-right">Profit / Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                {filteredSession.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-sm text-zinc-500 font-sans">
                      No saved trades recorded yet. Trades auto-save here across refreshes.
                    </td>
                  </tr>
                ) : (
                  filteredSession.map((t) => (
                    <tr key={t.id} className="hover:bg-[#101813]">
                      <td className="py-2.5 px-4 text-zinc-400 whitespace-nowrap">
                        {new Date(t.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-300 whitespace-nowrap">
                        {t.contractId || t.id.slice(0, 10)}
                      </td>
                      <td className="py-2.5 px-4 text-white font-sans font-bold whitespace-nowrap">
                        {MARKET_BY_SYMBOL[t.symbol]?.shortName || t.symbol}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-300 font-sans whitespace-nowrap">
                        {t.source}
                      </td>
                      <td className="py-2.5 px-4 text-white font-bold whitespace-nowrap">
                        {getContractLabel(t.contractType, t.barrier)}
                      </td>
                      <td className="py-2.5 px-4 text-center uppercase text-[11px] font-black text-zinc-400">
                        {t.mode}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-300 whitespace-nowrap">
                        #{t.entryDigit ?? '—'} → #{t.exitDigit ?? '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-300">
                        {t.stake.toFixed(2)} {activeCurrency}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-300">
                        {t.payout.toFixed(2)} {activeCurrency}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-black whitespace-nowrap ${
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
                          : `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'statement' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                <tr>
                  <th className="py-3 px-4 font-black">Action</th>
                  <th className="py-3 px-4 font-black">Ref ID</th>
                  <th className="py-3 px-4 font-black">Transaction Time</th>
                  <th className="py-3 px-4 font-black">Description</th>
                  <th className="py-3 px-4 font-black text-right">Credit / Debit</th>
                  <th className="py-3 px-4 font-black text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                {!isAuthorized ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-zinc-500 font-sans">
                      Connect your Deriv account to pull your official Deriv Statement (`statement`).
                    </td>
                  </tr>
                ) : filteredStatement.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-zinc-500 font-sans">
                      No statement transactions found.
                    </td>
                  </tr>
                ) : (
                  filteredStatement.map((tx) => (
                    <tr key={tx.transaction_id} className="hover:bg-[#101813]">
                      <td className="py-2.5 px-4 uppercase font-black text-white">
                        {tx.action_type}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-400">{tx.transaction_id}</td>
                      <td className="py-2.5 px-4 text-zinc-400 whitespace-nowrap">
                        {new Date(tx.transaction_time * 1000).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-300 font-sans max-w-md truncate">
                        {tx.longcode || tx.shortcode || '—'}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-black ${
                          tx.amount >= 0 ? 'text-[#00C853]' : 'text-[#EF4444]'
                        }`}
                      >
                        {tx.amount >= 0 ? '+' : ''}
                        {tx.amount.toFixed(2)} {activeCurrency}
                      </td>
                      <td className="py-2.5 px-4 text-right text-white font-bold">
                        {tx.balance_after.toFixed(2)} {activeCurrency}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'profit' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                <tr>
                  <th className="py-3 px-4 font-black">Contract ID</th>
                  <th className="py-3 px-4 font-black">Buy Time</th>
                  <th className="py-3 px-4 font-black">Sell Time</th>
                  <th className="py-3 px-4 font-black">Details</th>
                  <th className="py-3 px-4 font-black text-right">Buy Price</th>
                  <th className="py-3 px-4 font-black text-right">Sell Price</th>
                  <th className="py-3 px-4 font-black text-right">Profit / Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#17201A] font-mono tabular-nums">
                {!isAuthorized ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-zinc-500 font-sans">
                      Connect your Deriv account to load your official Profit Table (`profit_table`).
                    </td>
                  </tr>
                ) : filteredProfit.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-zinc-500 font-sans">
                      No closed Deriv contracts found.
                    </td>
                  </tr>
                ) : (
                  filteredProfit.map((r) => {
                    const net = r.sell_price - r.buy_price;
                    return (
                      <tr key={r.contract_id} className="hover:bg-[#101813]">
                        <td className="py-2.5 px-4 text-zinc-300">{r.contract_id}</td>
                        <td className="py-2.5 px-4 text-zinc-400 whitespace-nowrap">
                          {new Date(r.purchase_time * 1000).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-zinc-400 whitespace-nowrap">
                          {new Date(r.sell_time * 1000).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-zinc-300 font-sans max-w-md truncate">
                          {r.longcode || r.shortcode}
                        </td>
                        <td className="py-2.5 px-4 text-right text-zinc-300">
                          {r.buy_price.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-zinc-300">
                          {r.sell_price.toFixed(2)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-black ${
                            net >= 0 ? 'text-[#00C853]' : 'text-[#EF4444]'
                          }`}
                        >
                          {net >= 0 ? '+' : ''}
                          {net.toFixed(2)} {activeCurrency}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
