export type NavTab =
  | 'dashboard'
  | 'even-odd'
  | 'auto-trader'
  | 'ai-signals'
  | 'over-under'
  | 'settings'
  | 'activity'
  | 'profile';

export type DigitBarRole = 'green' | 'blue' | 'yellow' | 'red' | 'neutral';

export type ContractType =
  | 'DIGITEVEN'
  | 'DIGITODD'
  | 'DIGITDIFF'
  | 'DIGITOVER'
  | 'DIGITUNDER';

export interface DerivMarket {
  symbol: string;
  name: string;
  shortName: string;
  category: 'Volatility (1s)' | 'Volatility' | 'Jump' | 'Daily Reset';
  defaultPipSize: number;
}

export interface MarketTickState {
  symbol: string;
  quote: number | null;
  formattedQuote: string;
  lastDigit: number | null;
  epoch: number | null;
  pipSize: number;
  digits: number[]; // newest at end, up to 1000
  tickCount: number;
  direction: 'up' | 'down' | 'flat';
}

export interface DigitStat {
  digit: number;
  count: number;
  pct: number;
  role: DigitBarRole;
  rank: number; // 1 = highest, 10 = lowest
}

export interface DigitAnalysis {
  totalTicks: number;
  stats: DigitStat[];
  mostDigit: number;       // green bar (#1 highest)
  secondMostDigit: number; // blue bar (#2 highest)
  weakDigit: number;       // yellow bar (#9 weakness / entry point)
  leastDigit: number;      // red bar (#10 lowest)
  evenPct: number;
  oddPct: number;
}

export interface EvenOddEval {
  side: 'even' | 'odd';
  isValid: boolean;
  greenIsMatch: boolean;
  blueIsMatch: boolean;
  entryDigit: number;
  greenDigit: number;
  blueDigit: number;
  redDigit: number;
  reason: string;
}

export interface AutoTraderStep {
  stepNumber: number;
  label: string;
  contractType: ContractType;
  barrier: string;
  description: string;
}

export interface AutoTraderEval {
  isValid: boolean;
  greenNotOn01: boolean;
  blueNotOn89: boolean;
  greenDigit: number;
  blueDigit: number;
  reason: string;
  sequence: AutoTraderStep[];
}

export type OverUnderMode = 'over1' | 'under8' | 'over2';

export interface OverUnderEval {
  mode: OverUnderMode;
  label: string;
  contractType: 'DIGITOVER' | 'DIGITUNDER';
  barrier: string;
  isValid: boolean;
  watchedDigits: number[];
  entryDigits: number[];
  watchedPcts: Array<{ digit: number; pct: number; belowTen: boolean }>;
  reason: string;
}

export type SignalStrategyKey =
  | 'even'
  | 'odd'
  | 'evn-switch'
  | 'auto-trader'
  | 'over1'
  | 'under8'
  | 'over2';

export interface MarketSignal {
  id: string;
  symbol: string;
  marketName: string;
  shortName: string;
  strategyKey: SignalStrategyKey;
  strategyLabel: string;
  targetTab: NavTab;
  contractSummary: string;
  entryDigits: number[];
  lastDigit: number | null;
  entryNow: boolean;
  strength: number; // deterministic margin score derived strictly from live digit %
  summary: string;
  evenPct: number;
  oddPct: number;
  greenDigit: number;
  blueDigit: number;
  yellowDigit: number;
  redDigit: number;
}

export interface StoredOAuthAccount {
  loginid: string;
  token: string;
  currency: string;
}

export interface DerivAccountSummary {
  loginid: string;
  currency: string;
  is_virtual: boolean;
  landing_company_name?: string;
  account_type?: string;
  is_disabled?: number;
}

export interface DerivProfileSettings {
  email?: string;
  first_name?: string;
  last_name?: string;
  country?: string;
  country_code?: string;
  date_of_birth?: number;
  phone?: string;
  address_line_1?: string;
  address_city?: string;
  preferred_language?: string;
  user_hash?: string;
  account_opening_reason?: string;
  citizen?: string;
  tax_residence?: string;
}

export interface DerivAccountStatus {
  status?: string[];
  authentication?: {
    identity?: { status?: string };
    document?: { status?: string };
    needs_verification?: string[];
  };
}

export interface ExecutedTrade {
  id: string;
  contractId?: number;
  transactionId?: number;
  symbol: string;
  marketName: string;
  contractType: ContractType;
  barrier?: string;
  stake: number;
  payout: number;
  profit: number;
  status: 'open' | 'won' | 'lost' | 'error';
  entryDigit: number | null;
  exitDigit: number | null;
  entrySpot?: string;
  exitSpot?: string;
  timestamp: number;
  source: 'Even / Odd' | 'Auto Trader' | 'Over / Under' | 'Manual';
  mode: 'live' | 'demo' | 'paper';
  errorMessage?: string;
}

export interface DerivStatementTx {
  transaction_id: number;
  contract_id?: number;
  action_type: string;
  amount: number;
  balance_after: number;
  transaction_time: number;
  longcode?: string;
  shortcode?: string;
  app_id?: number;
}

export interface DerivProfitRow {
  contract_id: number;
  transaction_id: number;
  buy_price: number;
  sell_price: number;
  payout: number;
  purchase_time: number;
  sell_time: number;
  shortcode: string;
  longcode: string;
  app_id?: number;
}

export interface BotSettings {
  appId: string;
  usePublicTickFallback: boolean;
  tickWindow: number;
  defaultStake: number;
  defaultDuration: number;
  takeProfit: number;
  stopLoss: number;
  martingaleMultiplier: number;
  cooldownTicks: number;
  soundAlerts: boolean;
}

export interface MpesaFxRates {
  source: 'live-fx' | 'reference';
  midRate: number;
  depositRate: number;
  withdrawRate: number;
  minUsd: number;
  maxUsd: number;
  updatedAt: string;
}

export interface CashierRecord {
  id: string;
  type: 'deposit' | 'withdraw';
  method: 'M-PesaFX' | 'Deriv Cashier' | 'Demo Top-Up';
  amountUsd: number;
  amountKes?: number;
  phone?: string;
  accountId: string;
  status: 'initiated' | 'completed' | 'verification_sent';
  timestamp: number;
  note: string;
}
