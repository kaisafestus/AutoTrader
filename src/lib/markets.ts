import type { DerivMarket } from '../types/deriv';

export const DERIV_MARKETS: DerivMarket[] = [
  { symbol: '1HZ10V', name: 'Volatility 10 (1s) Index', shortName: 'V10 (1s)', category: 'Volatility (1s)', defaultPipSize: 2 },
  { symbol: '1HZ25V', name: 'Volatility 25 (1s) Index', shortName: 'V25 (1s)', category: 'Volatility (1s)', defaultPipSize: 2 },
  { symbol: '1HZ50V', name: 'Volatility 50 (1s) Index', shortName: 'V50 (1s)', category: 'Volatility (1s)', defaultPipSize: 2 },
  { symbol: '1HZ75V', name: 'Volatility 75 (1s) Index', shortName: 'V75 (1s)', category: 'Volatility (1s)', defaultPipSize: 2 },
  { symbol: '1HZ100V', name: 'Volatility 100 (1s) Index', shortName: 'V100 (1s)', category: 'Volatility (1s)', defaultPipSize: 2 },
  { symbol: 'R_10', name: 'Volatility 10 Index', shortName: 'V10', category: 'Volatility', defaultPipSize: 3 },
  { symbol: 'R_25', name: 'Volatility 25 Index', shortName: 'V25', category: 'Volatility', defaultPipSize: 3 },
  { symbol: 'R_50', name: 'Volatility 50 Index', shortName: 'V50', category: 'Volatility', defaultPipSize: 4 },
  { symbol: 'R_75', name: 'Volatility 75 Index', shortName: 'V75', category: 'Volatility', defaultPipSize: 4 },
  { symbol: 'R_100', name: 'Volatility 100 Index', shortName: 'V100', category: 'Volatility', defaultPipSize: 2 },
  { symbol: 'JD10', name: 'Jump 10 Index', shortName: 'J10', category: 'Jump', defaultPipSize: 2 },
  { symbol: 'JD25', name: 'Jump 25 Index', shortName: 'J25', category: 'Jump', defaultPipSize: 2 },
  { symbol: 'JD50', name: 'Jump 50 Index', shortName: 'J50', category: 'Jump', defaultPipSize: 2 },
  { symbol: 'JD75', name: 'Jump 75 Index', shortName: 'J75', category: 'Jump', defaultPipSize: 2 },
  { symbol: 'JD100', name: 'Jump 100 Index', shortName: 'J100', category: 'Jump', defaultPipSize: 2 },
  { symbol: 'RDBULL', name: 'Bull Market Index', shortName: 'BULL', category: 'Daily Reset', defaultPipSize: 4 },
  { symbol: 'RDBEAR', name: 'Bear Market Index', shortName: 'BEAR', category: 'Daily Reset', defaultPipSize: 4 },
];

export const MARKET_BY_SYMBOL: Record<string, DerivMarket> = Object.fromEntries(
  DERIV_MARKETS.map((m) => [m.symbol, m])
);

export function formatQuoteWithPip(quote: number, pipSize: number): string {
  const safePip = Number.isFinite(pipSize) && pipSize >= 0 && pipSize <= 8 ? pipSize : 2;
  return quote.toFixed(safePip);
}

export function extractLastDigit(quote: number, pipSize: number): number {
  const formatted = formatQuoteWithPip(quote, pipSize);
  const lastChar = formatted.charAt(formatted.length - 1);
  const parsed = Number.parseInt(lastChar, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export const TICK_WINDOW_OPTIONS = [25, 50, 100, 250, 500, 1000] as const;

export function getContractLabel(contractType: string, barrier?: string): string {
  switch (contractType) {
    case 'DIGITEVEN':
      return 'Even';
    case 'DIGITODD':
      return 'Odd';
    case 'DIGITDIFF':
      return barrier !== undefined ? `Differs ${barrier}` : 'Differs';
    case 'DIGITOVER':
      return barrier !== undefined ? `Over ${barrier}` : 'Over';
    case 'DIGITUNDER':
      return barrier !== undefined ? `Under ${barrier}` : 'Under';
    default:
      return contractType;
  }
}

/**
 * Approximate standard Deriv net payout ratio for Paper Mode simulation
 * when no live Deriv account token is authorized.
 */
export function estimatePaperPayoutMultiplier(contractType: string, barrier?: string): number {
  const b = barrier !== undefined ? Number(barrier) : 0;
  switch (contractType) {
    case 'DIGITEVEN':
    case 'DIGITODD':
      return 1.95;
    case 'DIGITDIFF':
      return 1.09;
    case 'DIGITOVER':
      if (b === 1) return 1.23;
      if (b === 2) return 1.40;
      return 1.95;
    case 'DIGITUNDER':
      if (b === 9) return 1.09;
      if (b === 8) return 1.23;
      return 1.95;
    default:
      return 1.9;
  }
}

export function didPaperContractWin(contractType: string, exitDigit: number, barrier?: string): boolean {
  const b = barrier !== undefined ? Number(barrier) : 0;
  switch (contractType) {
    case 'DIGITEVEN':
      return exitDigit % 2 === 0;
    case 'DIGITODD':
      return exitDigit % 2 === 1;
    case 'DIGITDIFF':
      return exitDigit !== b;
    case 'DIGITOVER':
      return exitDigit > b;
    case 'DIGITUNDER':
      return exitDigit < b;
    default:
      return false;
  }
}
