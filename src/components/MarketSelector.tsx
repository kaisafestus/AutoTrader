import React, { memo } from 'react';
import { DERIV_MARKETS, TICK_WINDOW_OPTIONS } from '../lib/markets';
import { useDeriv } from '../context/DerivContext';

interface MarketSelectorProps {
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  showTickWindow?: boolean;
}

const MARKET_CATEGORIES = ['Volatility (1s)', 'Volatility', 'Jump', 'Daily Reset'] as const;

// Memoized static <select> so live 1-second tick updates NEVER mutate <option> DOM nodes
// (mutating <option> labels while a mobile picker is open causes Android/iOS dropdowns to blink/close).
const StaticMarketSelect = memo<{
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
}>(({ selectedSymbol, onSelectSymbol }) => {
  return (
    <select
      id="market-select"
      value={selectedSymbol}
      onChange={(e) => onSelectSymbol(e.target.value)}
      className="bg-[#050706] border border-[#26352B] text-white text-sm font-bold rounded-md px-3 py-2 focus:outline-none focus:border-[#00C853] max-w-full"
    >
      {MARKET_CATEGORIES.map((cat) => (
        <optgroup key={cat} label={cat} className="bg-[#0B100D] text-zinc-300">
          {DERIV_MARKETS.filter((m) => m.category === cat).map((m) => (
            <option key={m.symbol} value={m.symbol}>
              {m.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
});

StaticMarketSelect.displayName = 'StaticMarketSelect';

export const MarketSelector: React.FC<MarketSelectorProps> = ({
  selectedSymbol,
  onSelectSymbol,
  showTickWindow = true,
}) => {
  const { markets, settings, updateSettings } = useDeriv();
  const activeMarket = markets[selectedSymbol];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B100D] border border-[#1E2A22] rounded-lg p-3">
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <label htmlFor="market-select" className="text-xs font-black text-zinc-400 whitespace-nowrap">
          Market
        </label>
        <StaticMarketSelect
          selectedSymbol={selectedSymbol}
          onSelectSymbol={onSelectSymbol}
        />

        {activeMarket?.formattedQuote && activeMarket.formattedQuote !== '—' && (
          <span className="xl:hidden text-xs font-mono font-black tabular-nums text-[#00C853] whitespace-nowrap">
            {activeMarket.formattedQuote}
          </span>
        )}

        {/* Quick select buttons for popular Volatility (1s) indices */}
        <div className="hidden xl:flex items-center gap-1">
          {['1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V', 'R_100'].map((sym) => {
            const active = selectedSymbol === sym;
            const st = markets[sym];
            const label = DERIV_MARKETS.find((m) => m.symbol === sym)?.shortName || sym;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => onSelectSymbol(sym)}
                className={`px-2.5 py-1.5 text-xs font-black rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-[#00C853] text-black'
                    : 'bg-[#050706] text-zinc-400 border border-[#1E2A22] hover:text-white hover:border-[#2E4235]'
                }`}
              >
                {label}
                {st?.lastDigit !== null && st?.lastDigit !== undefined ? ` (${st.lastDigit})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {showTickWindow && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-zinc-400 whitespace-nowrap">Ticks</span>
          <div className="flex items-center bg-[#050706] border border-[#1E2A22] rounded-md p-0.5">
            {TICK_WINDOW_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => updateSettings({ tickWindow: w })}
                className={`px-2 py-1 text-xs font-mono font-bold rounded-sm transition-colors tabular-nums ${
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
      )}
    </div>
  );
};
