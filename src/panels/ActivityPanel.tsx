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
  const [search, setSearch] = useState('');

  const filteredSession = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trades.filter((t) => {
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
  }, [trades, actionFilter, search]);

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
      {/* Toolbar matching Deriv Reports (Session / Statement / Profit Table) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3.5">
        <div className="flex flex-wrap items-center gap-1 bg-[#050706] border border-[#1A241E] rounded-md p-1">
          {[
            { key: 'session' as const, label: `Open & Session (${trades.length})` },
            { key: 'statement' as const, label: `Statement (${statementTxs.length})` },
            { key: 'profit' as const, label: `Profit Table (${profitTable.length})` },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setActionFilter('all');
              }}
              className={`px-3 py-1.5 text-xs font-black rounded-sm whitespace-nowrap transition-colors ${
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
          <div className="relative flex-1 sm:w-48">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ref ID or market..."
              className="w-full bg-[#050706] border border-[#1E2A22] rounded-md pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="bg-[#050706] border border-[#1E2A22] rounded-md px-2.5 py-1.5 text-xs font-bold text-zinc-200 focus:outline-none focus:border-[#00C853]"
          >
            <option value="all">All</option>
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
            <button
              type="button"
              onClick={clearSessionTrades}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#1F1010] hover:bg-[#2C1515] border border-[#442222] text-xs font-black text-[#FCA5A5] rounded-md"
              aria-label="Clear session trades"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Table Surface */}
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'session' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#070A08] text-zinc-400 border-b border-[#1A241E]">
                <tr>
                  <th className="py-3 px-4 font-black">Time</th>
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
                      No session trades recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredSession.map((t) => (
                    <tr key={t.id} className="hover:bg-[#101813]">
                      <td className="py-2.5 px-4 text-zinc-400 whitespace-nowrap">
                        {new Date(t.timestamp).toLocaleTimeString()}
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
