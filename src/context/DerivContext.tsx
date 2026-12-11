import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DERIV_MARKETS,
  MARKET_BY_SYMBOL,
  didPaperContractWin,
  estimatePaperPayoutMultiplier,
  extractLastDigit,
  formatQuoteWithPip,
} from '../lib/markets';
import type {
  BotSettings,
  CashierRecord,
  ContractType,
  DerivAccountStatus,
  DerivAccountSummary,
  DerivProfileSettings,
  DerivProfitRow,
  DerivStatementTx,
  ExecutedTrade,
  MarketTickState,
  MpesaFxRates,
  StoredOAuthAccount,
} from '../types/deriv';

const DEFAULT_SETTINGS: BotSettings = {
  appId: '358oHW6rUJU5INrTucH9g',
  usePublicTickFallback: true,
  tickWindow: 100,
  defaultStake: 1,
  defaultDuration: 1,
  takeProfit: 20,
  stopLoss: 20,
  martingaleMultiplier: 1,
  cooldownTicks: 1,
  soundAlerts: false,
};

const SETTINGS_STORAGE_KEY = 'neotrades_settings_v1';
const OAUTH_ACCOUNTS_KEY = 'neotrades_oauth_accounts';
const ACTIVE_TOKEN_KEY = 'neotrades_active_token';
const CASHIER_HISTORY_KEY = 'neotrades_cashier_history_v1';
const TRADES_STORAGE_KEY = 'neotrades_trade_history_v1';
const PAPER_BALANCE_STORAGE_KEY = 'neotrades_paper_balance_v1';
const MAX_SAVED_TRADES = 2000;

export type WsStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface LiveTickEvent {
  symbol: string;
  quote: number;
  formattedQuote: string;
  lastDigit: number;
  epoch: number;
  digits: number[];
  tickCount: number;
}

export interface TradeRequest {
  symbol: string;
  contractType: ContractType;
  barrier?: string;
  stake: number;
  duration: number;
  source: ExecutedTrade['source'];
  entryDigit: number | null;
  onBuyConfirmed?: (contractId?: number) => void;
}

interface ServerConfig {
  appName: string;
  appId: string;
  publicTickAppId: string;
  markupPct: number;
  scopes: string[];
  callbackUrl: string;
  localCallbackUrl: string;
  appUrl: string | null;
}

export interface DerivRegisteredApp {
  app_id: number;
  name: string;
  app_markup_percentage?: number;
  redirect_uri?: string;
  scopes?: string[];
}

export interface DerivMarkupSummary {
  totalAppMarkupUsd: number;
  totalTransactions: number;
  monthLabel: string;
}

interface DerivContextValue {
  wsStatus: WsStatus;
  activeWsAppId: string;
  wsError: string | null;
  serverConfig: ServerConfig;
  settings: BotSettings;
  updateSettings: (partial: Partial<BotSettings>) => void;
  markets: Record<string, MarketTickState>;
  subscribeLiveTick: (listener: (ev: LiveTickEvent) => void) => () => void;
  // Auth & Accounts
  isAuthorized: boolean;
  isAuthorizing: boolean;
  authError: string | null;
  activeLoginId: string | null;
  activeCurrency: string;
  isVirtual: boolean;
  balance: number;
  paperBalance: number;
  resetPaperBalance: () => void;
  accountList: DerivAccountSummary[];
  storedOAuthAccounts: StoredOAuthAccount[];
  profileSettings: DerivProfileSettings | null;
  accountStatus: DerivAccountStatus | null;
  authorizeWithToken: (token: string) => Promise<boolean>;
  switchAccount: (loginid: string) => Promise<boolean>;
  openOAuthLogin: () => Promise<void>;
  disconnectAccount: () => void;
  // Trading & History
  trades: ExecutedTrade[];
  executeTrade: (req: TradeRequest) => Promise<ExecutedTrade>;
  clearSessionTrades: () => void;
  sessionProfit: number;
  sessionWins: number;
  sessionLosses: number;
  statementTxs: DerivStatementTx[];
  profitTable: DerivProfitRow[];
  refreshAccountReports: () => void;
  // Cashier & M-PesaFX
  mpesaRates: MpesaFxRates;
  cashierHistory: CashierRecord[];
  addCashierRecord: (record: Omit<CashierRecord, 'id' | 'timestamp'>) => void;
  topUpVirtualAccount: () => Promise<{ ok: boolean; message: string }>;
  requestWithdrawalVerificationEmail: (email: string) => Promise<{ ok: boolean; message: string }>;
  submitPaymentAgentWithdraw: (params: {
    agentLoginId: string;
    amount: number;
    verificationCode: string;
    description?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  paymentAgents: Array<{ paymentagent_loginid: string; name: string; min_withdrawal?: number; max_withdrawal?: number; withdrawal_commission?: string }>;
  registeredApps: DerivRegisteredApp[];
  markupSummary: DerivMarkupSummary | null;
  reconnectWs: () => void;
}

const DerivContext = createContext<DerivContextValue | null>(null);

function createInitialMarkets(): Record<string, MarketTickState> {
  const out: Record<string, MarketTickState> = {};
  for (const m of DERIV_MARKETS) {
    out[m.symbol] = {
      symbol: m.symbol,
      quote: null,
      formattedQuote: '—',
      lastDigit: null,
      epoch: null,
      pipSize: m.defaultPipSize,
      digits: [],
      tickCount: 0,
      direction: 'flat',
    };
  }
  return out;
}

function loadSettings(): BotSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadStoredAccounts(): StoredOAuthAccount[] {
  try {
    const raw = localStorage.getItem(OAUTH_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadCashierHistory(): CashierRecord[] {
  try {
    const raw = localStorage.getItem(CASHIER_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedTrades(): ExecutedTrade[] {
  try {
    const raw = localStorage.getItem(TRADES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return (parsed as ExecutedTrade[]).slice(0, MAX_SAVED_TRADES).map((t) =>
      t.status === 'open' && now - t.timestamp > 60000
        ? { ...t, status: 'error', errorMessage: 'Session closed before settlement.' }
        : t
    );
  } catch {
    return [];
  }
}

function loadPaperBalance(): number {
  try {
    const raw = localStorage.getItem(PAPER_BALANCE_STORAGE_KEY);
    if (!raw) return 10000;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10000;
  } catch {
    return 10000;
  }
}

function playBeep(win: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = win ? 880 : 320;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // Ignore audio errors
  }
}

export const DerivProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<BotSettings>(loadSettings);
  const [serverConfig, setServerConfig] = useState<ServerConfig>({
    appName: 'DeriDesk',
    appId: '358oHW6rUJU5INrTucH9g',
    publicTickAppId: '1089',
    markupPct: 3,
    scopes: ['Trade', 'Account management', 'Application insights', 'Payments'],
    callbackUrl: `${window.location.origin}/callback`,
    localCallbackUrl: 'http://localhost:5173/callback',
    appUrl: window.location.origin,
  });

  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');
  const [activeWsAppId, setActiveWsAppId] = useState<string>('1089');
  const [wsError, setWsError] = useState<string | null>(null);
  const [markets, setMarkets] = useState<Record<string, MarketTickState>>(createInitialMarkets);

  const [storedOAuthAccounts, setStoredOAuthAccounts] = useState<StoredOAuthAccount[]>(loadStoredAccounts);
  const [activeToken, setActiveToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_TOKEN_KEY);
    } catch {
      return null;
    }
  });

  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeLoginId, setActiveLoginId] = useState<string | null>(null);
  const [activeCurrency, setActiveCurrency] = useState<string>('USD');
  const [isVirtual, setIsVirtual] = useState<boolean>(true);
  const [balance, setBalance] = useState<number>(0);
  const [paperBalance, setPaperBalance] = useState<number>(loadPaperBalance);
  const [accountList, setAccountList] = useState<DerivAccountSummary[]>([]);
  const [profileSettings, setProfileSettings] = useState<DerivProfileSettings | null>(null);
  const [accountStatus, setAccountStatus] = useState<DerivAccountStatus | null>(null);

  const [trades, setTrades] = useState<ExecutedTrade[]>(loadSavedTrades);
  const [statementTxs, setStatementTxs] = useState<DerivStatementTx[]>([]);
  const [profitTable, setProfitTable] = useState<DerivProfitRow[]>([]);
  const [paymentAgents, setPaymentAgents] = useState<
    Array<{ paymentagent_loginid: string; name: string; min_withdrawal?: number; max_withdrawal?: number; withdrawal_commission?: string }>
  >([]);
  const [registeredApps, setRegisteredApps] = useState<DerivRegisteredApp[]>([]);
  const [markupSummary, setMarkupSummary] = useState<DerivMarkupSummary | null>(null);

  const [cashierHistory, setCashierHistory] = useState<CashierRecord[]>(loadCashierHistory);
  const [mpesaRates, setMpesaRates] = useState<MpesaFxRates>({
    source: 'reference',
    midRate: 129.2,
    depositRate: 132.0,
    withdrawRate: 126.0,
    minUsd: 1,
    maxUsd: 2000,
    updatedAt: new Date().toISOString(),
  });

  const wsRef = useRef<WebSocket | null>(null);
  const authWsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const reqIdRef = useRef<number>(1);
  const pendingRef = useRef<Map<number, { resolve: (msg: Record<string, unknown>) => void; reject: (err: Error) => void }>>(new Map());
  const contractWatchersRef = useRef<Map<number, { tradeId: string; resolve: (trade: ExecutedTrade) => void }>>(new Map());
  const paperWatchersRef = useRef<
    Array<{
      tradeId: string;
      symbol: string;
      contractType: ContractType;
      barrier?: string;
      stake: number;
      ticksRemaining: number;
      resolve: (trade: ExecutedTrade) => void;
    }>
  >([]);
  const pingIntervalRef = useRef<number | null>(null);
  const authPingIntervalRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const soundRef = useRef<boolean>(settings.soundAlerts);
  const activeTokenRef = useRef<string | null>(activeToken);
  const settingsRef = useRef<BotSettings>(settings);
  const liveDigitsRef = useRef<Record<string, { digits: number[]; tickCount: number }>>({});
  const tickListenersRef = useRef<Set<(ev: LiveTickEvent) => void>>(new Set());
  const preferTwoStepBuyRef = useRef<boolean>(false);
  const [connectNonce, setConnectNonce] = useState(0);

  soundRef.current = settings.soundAlerts;
  activeTokenRef.current = activeToken;
  settingsRef.current = settings;

  const subscribeLiveTick = useCallback((listener: (ev: LiveTickEvent) => void) => {
    tickListenersRef.current.add(listener);
    return () => {
      tickListenersRef.current.delete(listener);
    };
  }, []);

  // Persist trading history automatically so profitability metrics survive refreshes
  useEffect(() => {
    try {
      localStorage.setItem(TRADES_STORAGE_KEY, JSON.stringify(trades.slice(0, MAX_SAVED_TRADES)));
    } catch {
      try {
        localStorage.setItem(TRADES_STORAGE_KEY, JSON.stringify(trades.slice(0, 500)));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [trades]);

  useEffect(() => {
    try {
      localStorage.setItem(PAPER_BALANCE_STORAGE_KEY, String(paperBalance));
    } catch {
      // ignore storage quota errors
    }
  }, [paperBalance]);

  const updateSettings = useCallback((partial: Partial<BotSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const addCashierRecord = useCallback((record: Omit<CashierRecord, 'id' | 'timestamp'>) => {
    const full: CashierRecord = {
      ...record,
      id: `cx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    setCashierHistory((prev) => {
      const next = [full, ...prev].slice(0, 50);
      try {
        localStorage.setItem(CASHIER_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Load server config and M-PesaFX FX rates
  useEffect(() => {
    fetch('/api/deriv/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.appId) {
          setServerConfig(data);
        }
      })
      .catch(() => {});

    fetch('/api/mpesafx/rates')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.depositRate) {
          setMpesaRates(data);
        }
      })
      .catch(() => {});
  }, []);

  const getActiveCommandWs = useCallback((): WebSocket | null => {
    if (authWsRef.current) {
      return authWsRef.current.readyState === WebSocket.OPEN ? authWsRef.current : null;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      return wsRef.current;
    }
    return null;
  }, []);

  const waitForWsOpen = useCallback(
    (timeoutMs = 7000): Promise<WebSocket> => {
      return new Promise((resolve, reject) => {
        const existing = getActiveCommandWs();
        if (existing) {
          resolve(existing);
          return;
        }
        const start = Date.now();
        const poll = window.setInterval(() => {
          const current = getActiveCommandWs();
          if (current) {
            window.clearInterval(poll);
            resolve(current);
            return;
          }
          if (Date.now() - start >= timeoutMs) {
            window.clearInterval(poll);
            reject(
              new Error(
                'Deriv WebSocket is not open yet. Click Reconnect Feed in Settings and try again.'
              )
            );
          }
        }, 150);
      });
    },
    [getActiveCommandWs]
  );

  const sendRequest = useCallback(
    async (payload: Record<string, unknown>, timeoutMs = 12000): Promise<Record<string, unknown>> => {
      const ws = await waitForWsOpen(7000);
      return await new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
          reject(new Error('Deriv WebSocket disconnected while sending request.'));
          return;
        }
        const reqId = reqIdRef.current++;
        const timer = window.setTimeout(() => {
          if (pendingRef.current.has(reqId)) {
            pendingRef.current.delete(reqId);
            reject(new Error('Deriv request timed out.'));
          }
        }, timeoutMs);

        pendingRef.current.set(reqId, {
          resolve: (msg) => {
            window.clearTimeout(timer);
            resolve(msg);
          },
          reject: (err) => {
            window.clearTimeout(timer);
            reject(err);
          },
        });

        ws.send(JSON.stringify({ ...payload, req_id: reqId }));
      });
    },
    [waitForWsOpen]
  );

  const refreshAccountReports = useCallback(() => {
    const ws = getActiveCommandWs();
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    sendRequest({ statement: 1, description: 1, limit: 50 })
      .then((res) => {
        const stmt = res.statement as { transactions?: DerivStatementTx[] } | undefined;
        if (stmt?.transactions) setStatementTxs(stmt.transactions);
      })
      .catch(() => {});

    sendRequest({ profit_table: 1, description: 1, limit: 50, sort: 'DESC' })
      .then((res) => {
        const pt = res.profit_table as { transactions?: DerivProfitRow[] } | undefined;
        if (pt?.transactions) setProfitTable(pt.transactions);
      })
      .catch(() => {});
  }, [sendRequest]);

  const performAuthorize = useCallback(
    async (token: string, preferredAccountId?: string): Promise<boolean> => {
      const cleaned = token.trim();
      if (!cleaned) return false;
      setIsAuthorizing(true);
      setAuthError(null);

      const isNewPortalToken = cleaned.startsWith('pat_') || cleaned.startsWith('ory_at_');

      // 1) For new Deriv Developer Portal tokens (pat_ / ory_at_), authenticate via
      //    Deriv Options REST API (/api/deriv/options/accounts) first so it works cleanly
      //    without waiting on legacy ws.derivws.com or hitting browser CORS.
      if (isNewPortalToken) {
        try {
          const acctResp = await fetch('/api/deriv/options/accounts', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cleaned}`,
            },
            body: JSON.stringify({ appId: settingsRef.current.appId.trim() || serverConfig.appId }),
          });

          if (acctResp.ok) {
            const payload = (await acctResp.json()) as {
              data?: Array<{
                account_id?: string;
                loginid?: string;
                currency?: string;
                balance?: number | string;
                account_type?: string;
                group?: string;
                is_virtual?: boolean | number;
              }>;
              accounts?: Array<{
                account_id?: string;
                loginid?: string;
                currency?: string;
                balance?: number | string;
                account_type?: string;
                group?: string;
                is_virtual?: boolean | number;
              }>;
            };
            const rawList = Array.isArray(payload)
              ? (payload as NonNullable<typeof payload.data>)
              : Array.isArray(payload?.data)
              ? payload.data
              : Array.isArray(payload?.accounts)
              ? payload.accounts
              : [];

            if (rawList.length > 0) {
              const normalized: DerivAccountSummary[] = rawList.map((a) => {
                const id = String(a.account_id || a.loginid || '');
                const virtual =
                  typeof a.is_virtual === 'boolean'
                    ? a.is_virtual
                    : typeof a.is_virtual === 'number'
                    ? Boolean(a.is_virtual)
                    : a.account_type === 'demo' ||
                      a.group === 'demo' ||
                      id.toUpperCase().startsWith('VR') ||
                      id.toUpperCase().startsWith('DEMO');
                return {
                  loginid: id,
                  currency: a.currency || 'USD',
                  is_virtual: virtual,
                  account_type: a.account_type || (virtual ? 'demo' : 'real'),
                  landing_company_name: 'Deriv Options API',
                };
              });

              const chosenRaw =
                (preferredAccountId
                  ? rawList.find((a) => String(a.account_id || a.loginid) === preferredAccountId)
                  : undefined) || rawList[0];
              const chosenId = String(chosenRaw.account_id || chosenRaw.loginid || '');
              const chosenMeta = normalized.find((n) => n.loginid === chosenId) || normalized[0];
              const parsedBal = Number(chosenRaw.balance ?? 0);

              setIsAuthorized(true);
              setActiveLoginId(chosenId);
              setActiveCurrency(chosenMeta.currency);
              setIsVirtual(chosenMeta.is_virtual);
              setBalance(Number.isFinite(parsedBal) ? parsedBal : 0);
              setAccountList(normalized);
              setActiveToken(cleaned);

              try {
                localStorage.setItem(ACTIVE_TOKEN_KEY, cleaned);
              } catch {
                // ignore
              }

              // Open dedicated authenticated Deriv Options WebSocket via OTP for live trading & balance
              try {
                const otpResp = await fetch('/api/deriv/options/otp', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${cleaned}`,
                  },
                  body: JSON.stringify({
                    accountId: chosenId,
                    appId: settingsRef.current.appId.trim() || serverConfig.appId,
                  }),
                });
                if (otpResp.ok) {
                  const otpJson = (await otpResp.json()) as {
                    data?: { otp?: string; url?: string };
                    otp?: string;
                    url?: string;
                  };
                  const otpVal = otpJson?.data?.otp || otpJson?.otp;
                  const otpUrl =
                    otpJson?.data?.url ||
                    otpJson?.url ||
                    (otpVal
                      ? `wss://api.derivws.com/trading/v1/options/ws/${
                          chosenMeta.is_virtual ? 'demo' : 'real'
                        }?otp=${encodeURIComponent(otpVal)}`
                      : null);

                  if (otpUrl) {
                    if (authPingIntervalRef.current) {
                      window.clearInterval(authPingIntervalRef.current);
                      authPingIntervalRef.current = null;
                    }
                    if (authWsRef.current) {
                      try {
                        authWsRef.current.close();
                      } catch {
                        // ignore
                      }
                    }
                    const authWs = new WebSocket(otpUrl);
                    authWsRef.current = authWs;

                    authWs.onopen = () => {
                      authWs.send(JSON.stringify({ balance: 1, subscribe: 1 }));
                      authPingIntervalRef.current = window.setInterval(() => {
                        if (authWs.readyState === WebSocket.OPEN) {
                          authWs.send(JSON.stringify({ ping: 1 }));
                        }
                      }, 25000);
                      refreshAccountReports();
                    };

                    authWs.onmessage = (ev) => {
                      let m: Record<string, unknown>;
                      try {
                        m = JSON.parse(ev.data as string);
                      } catch {
                        return;
                      }
                      const reqId = typeof m.req_id === 'number' ? m.req_id : null;
                      if (reqId !== null && pendingRef.current.has(reqId)) {
                        const w = pendingRef.current.get(reqId)!;
                        pendingRef.current.delete(reqId);
                        w.resolve(m);
                      }
                      if (m.msg_type === 'balance' && m.balance) {
                        const b = m.balance as { balance?: number; currency?: string };
                        if (typeof b.balance === 'number') setBalance(b.balance);
                        if (b.currency) setActiveCurrency(b.currency);
                      }
                      if (m.msg_type === 'proposal_open_contract' && m.proposal_open_contract) {
                        const poc = m.proposal_open_contract as {
                          contract_id?: number;
                          is_sold?: number;
                          status?: string;
                          profit?: number;
                          payout?: number;
                          sell_price?: number;
                          entry_tick_display_value?: string;
                          exit_tick_display_value?: string;
                          subscription?: { id?: string };
                        };
                        if (poc.contract_id && poc.is_sold === 1) {
                          const watcher = contractWatchersRef.current.get(poc.contract_id);
                          if (watcher) {
                            contractWatchersRef.current.delete(poc.contract_id);
                            const profit = Number(poc.profit ?? 0);
                            const won = poc.status === 'won' || profit > 0;
                            const exitStr = poc.exit_tick_display_value || '';
                            const exitDigit = exitStr ? Number.parseInt(exitStr.slice(-1), 10) : null;
                            if (soundRef.current) playBeep(won);
                            setTrades((prev) =>
                              prev.map((tr) => {
                                if (tr.id !== watcher.tradeId) return tr;
                                const done: ExecutedTrade = {
                                  ...tr,
                                  status: won ? 'won' : 'lost',
                                  profit,
                                  payout: won ? Number(poc.sell_price ?? poc.payout ?? 0) : 0,
                                  entrySpot: poc.entry_tick_display_value || tr.entrySpot,
                                  exitSpot: exitStr || tr.exitSpot,
                                  exitDigit: Number.isNaN(exitDigit as number) ? null : exitDigit,
                                };
                                watcher.resolve(done);
                                return done;
                              })
                            );
                            if (poc.subscription?.id && authWs.readyState === WebSocket.OPEN) {
                              authWs.send(JSON.stringify({ forget: poc.subscription.id }));
                            }
                            refreshAccountReports();
                          }
                        }
                      }
                    };

                    authWs.onclose = () => {
                      if (authPingIntervalRef.current) {
                        window.clearInterval(authPingIntervalRef.current);
                        authPingIntervalRef.current = null;
                      }
                      if (authWsRef.current === authWs) {
                        authWsRef.current = null;
                        // Keep authenticated OTP trading socket warm if user is still logged in
                        const savedTok = activeTokenRef.current;
                        if (savedTok && (savedTok.startsWith('pat_') || savedTok.startsWith('ory_at_'))) {
                          window.setTimeout(() => {
                            if (!authWsRef.current && activeTokenRef.current === savedTok) {
                              void performAuthorize(savedTok, chosenId);
                            }
                          }, 1800);
                        }
                      }
                    };
                  }
                }
              } catch {
                // Keep account authorized via REST even if OTP WS fails
              }

              setIsAuthorizing(false);
              return true;
            }
          }
        } catch {
          // Fall through to standard WebSocket authorize below
        }
      }

      // 2) Standard WebSocket authorize (waits up to 7s for socket open)
      try {
        const res = await sendRequest({ authorize: cleaned });
        if (res.error) {
          const errObj = res.error as { message?: string };
          setAuthError(errObj.message || 'Authorization rejected by Deriv.');
          setIsAuthorized(false);
          setIsAuthorizing(false);
          return false;
        }

        const auth = res.authorize as {
          loginid: string;
          currency: string;
          is_virtual: number;
          balance: number;
          email?: string;
          fullname?: string;
          country?: string;
          account_list?: Array<{
            loginid: string;
            currency: string;
            is_virtual: number;
            landing_company_name?: string;
            account_type?: string;
            is_disabled?: number;
          }>;
        };

        setIsAuthorized(true);
        setActiveLoginId(auth.loginid);
        setActiveCurrency(auth.currency || 'USD');
        setIsVirtual(Boolean(auth.is_virtual));
        setBalance(Number(auth.balance ?? 0));
        setActiveToken(cleaned);

        try {
          localStorage.setItem(ACTIVE_TOKEN_KEY, cleaned);
        } catch {
          // ignore
        }

        if (Array.isArray(auth.account_list)) {
          setAccountList(
            auth.account_list.map((a) => ({
              loginid: a.loginid,
              currency: a.currency || 'USD',
              is_virtual: Boolean(a.is_virtual),
              landing_company_name: a.landing_company_name,
              account_type: a.account_type,
              is_disabled: a.is_disabled,
            }))
          );
        }

        // Subscribe to balance updates
        wsRef.current?.send(JSON.stringify({ balance: 1, subscribe: 1 }));

        // Fetch profile settings, account status, statement, profit table
        sendRequest({ get_settings: 1 })
          .then((r) => {
            if (r.get_settings) setProfileSettings(r.get_settings as DerivProfileSettings);
          })
          .catch(() => {});

        sendRequest({ get_account_status: 1 })
          .then((r) => {
            if (r.get_account_status) setAccountStatus(r.get_account_status as DerivAccountStatus);
          })
          .catch(() => {});

        const countryCode = auth.country || 'ke';
        sendRequest({ paymentagent_list: countryCode, currency: auth.currency || 'USD' })
          .then((r) => {
            const pa = r.paymentagent_list as { list?: typeof paymentAgents } | undefined;
            if (Array.isArray(pa?.list)) setPaymentAgents(pa.list);
          })
          .catch(() => {});

        // Fetch Application Insights (enabled via user's DeriDesk scopes)
        sendRequest({ app_list: 1 })
          .then((r) => {
            if (Array.isArray(r.app_list)) {
              setRegisteredApps(r.app_list as DerivRegisteredApp[]);
            }
          })
          .catch(() => {});

        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const dateFrom = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-01 00:00:00`;
        const dateTo = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())} 23:59:59`;
        sendRequest({ app_markup_statistics: 1, date_from: dateFrom, date_to: dateTo })
          .then((r) => {
            const st = r.app_markup_statistics as
              | { total_app_markup_usd?: number; total_transactions_count?: number }
              | undefined;
            if (st && typeof st.total_app_markup_usd === 'number') {
              setMarkupSummary({
                totalAppMarkupUsd: Number(st.total_app_markup_usd),
                totalTransactions: Number(st.total_transactions_count ?? 0),
                monthLabel: now.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
              });
            }
          })
          .catch(() => {});

        refreshAccountReports();
        setIsAuthorizing(false);
        return true;
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Authorization failed.');
        setIsAuthorized(false);
        setIsAuthorizing(false);
        return false;
      }
    },
    [sendRequest, refreshAccountReports, serverConfig.appId]
  );

  // Listen for OAuth popup postMessage
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        !origin.includes('127.0.0.1') &&
        origin !== window.location.origin
      ) {
        return;
      }

      if (event.data?.type === 'DERIV_OAUTH_ERROR') {
        setAuthError(
          `Deriv OAuth error: ${event.data.error || 'Authorization was declined or redirect URL did not match.'}`
        );
        return;
      }

      if (event.data?.type === 'DERIV_OAUTH_CODE') {
        setAuthError(
          'Deriv returned an authorization code instead of acct1/token1 tokens. Use your numeric Deriv App ID or paste a Deriv API Token directly to authorize.'
        );
        return;
      }

      if (event.data?.type === 'DERIV_OAUTH_BEARER' && typeof event.data.accessToken === 'string') {
        void performAuthorize(event.data.accessToken);
        return;
      }

      if (event.data?.type === 'DERIV_OAUTH_SUCCESS' && Array.isArray(event.data.accounts)) {
        const accounts = event.data.accounts as StoredOAuthAccount[];
        if (accounts.length > 0) {
          setStoredOAuthAccounts(accounts);
          try {
            localStorage.setItem(OAUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
          } catch {
            // ignore
          }
          void performAuthorize(accounts[0].token);
        } else {
          setAuthError('Deriv callback finished without returning account tokens.');
        }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [performAuthorize]);

  // Connect & maintain Deriv WebSocket
  useEffect(() => {
    let closedByEffect = false;
    let triedFallback = false;

    const resolveInitialAppId = () => {
      const configured = settingsRef.current.appId.trim();
      // Deriv's public ws.derivws.com requires a numeric app_id; if the user configured
      // an alphanumeric ID (e.g. 358oHW6rUJU5INrTucH9g) and fallback is enabled, connect
      // the tick stream with Deriv's official public app_id 1089 right away to prevent WS reject loops.
      if (/^\d+$/.test(configured)) return configured;
      return settingsRef.current.usePublicTickFallback ? '1089' : configured || '1089';
    };

    const subscribeAllMarkets = (ws: WebSocket) => {
      DERIV_MARKETS.forEach((m, index) => {
        window.setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                ticks_history: m.symbol,
                adjust_start_time: 1,
                count: 500,
                end: 'latest',
                style: 'ticks',
                subscribe: 1,
              })
            );
          }
        }, index * 65);
      });
    };

    const WS_ENDPOINTS = [
      { label: 'api.derivws.com', url: 'wss://api.derivws.com/trading/v1/options/ws/public' },
      { label: 'ws.derivws.com', url: (id: string) => `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(id)}` },
    ];
    let endpointIdx = 0;

    const handleFeedMessage = (msg: Record<string, unknown>, activeWs?: WebSocket) => {
      // Resolve pending request promises
      const reqId = typeof msg.req_id === 'number' ? msg.req_id : null;
      if (reqId !== null && pendingRef.current.has(reqId)) {
        const waiter = pendingRef.current.get(reqId)!;
        pendingRef.current.delete(reqId);
        waiter.resolve(msg);
      }

      // History batch response
      if (msg.msg_type === 'history' && msg.history) {
        const echo = msg.echo_req as { ticks_history?: string } | undefined;
        const symbol = echo?.ticks_history;
        const hist = msg.history as { prices?: Array<number | string>; times?: number[] };
        const pipSizeRaw =
          typeof msg.pip_size === 'number'
            ? msg.pip_size
            : MARKET_BY_SYMBOL[symbol || '']?.defaultPipSize ?? 2;

        if (symbol && Array.isArray(hist.prices) && hist.prices.length > 0) {
          const digits: number[] = [];
          for (const p of hist.prices) {
            const num = Number(p);
            if (Number.isFinite(num)) {
              digits.push(extractLastDigit(num, pipSizeRaw));
            }
          }
          const lastPrice = Number(hist.prices[hist.prices.length - 1]);
          const lastEpoch = hist.times?.[hist.times.length - 1] ?? null;

          const slicedDigits = digits.slice(-1000);
          liveDigitsRef.current[symbol] = {
            digits: slicedDigits,
            tickCount: digits.length,
          };

          setMarkets((prev) => ({
            ...prev,
            [symbol]: {
              symbol,
              quote: Number.isFinite(lastPrice) ? lastPrice : null,
              formattedQuote: Number.isFinite(lastPrice)
                ? formatQuoteWithPip(lastPrice, pipSizeRaw)
                : '—',
              lastDigit: digits.length > 0 ? digits[digits.length - 1] : null,
              epoch: lastEpoch,
              pipSize: pipSizeRaw,
              digits: slicedDigits,
              tickCount: digits.length,
              direction: 'flat',
            },
          }));
        }
        return;
      }

      // Real-time tick update
      if (msg.msg_type === 'tick' && msg.tick) {
        const t = msg.tick as {
          symbol: string;
          quote: number | string;
          epoch: number;
          pip_size?: number;
        };
        const symbol = t.symbol;
        const quote = Number(t.quote);
        if (!symbol || !Number.isFinite(quote)) return;

        const pipSize =
          typeof t.pip_size === 'number'
            ? t.pip_size
            : MARKET_BY_SYMBOL[symbol]?.defaultPipSize ?? 2;
        const lastDigit = extractLastDigit(quote, pipSize);
        const formattedQuote = formatQuoteWithPip(quote, pipSize);

        const prevLive = liveDigitsRef.current[symbol];
        const syncDigits = prevLive ? [...prevLive.digits.slice(-999), lastDigit] : [lastDigit];
        const syncTickCount = (prevLive?.tickCount ?? 0) + 1;
        liveDigitsRef.current[symbol] = { digits: syncDigits, tickCount: syncTickCount };

        // 1) Settle any EXISTING Paper Mode contracts on this incoming tick FIRST
        // so trades opened synchronously by this tick settle on the NEXT tick, not the current one.
        if (paperWatchersRef.current.length > 0) {
          const stillOpen: typeof paperWatchersRef.current = [];
          for (const watcher of paperWatchersRef.current) {
            if (watcher.symbol !== symbol) {
              stillOpen.push(watcher);
              continue;
            }
            watcher.ticksRemaining -= 1;
            if (watcher.ticksRemaining <= 0) {
              const won = didPaperContractWin(watcher.contractType, lastDigit, watcher.barrier);
              const mult = estimatePaperPayoutMultiplier(watcher.contractType, watcher.barrier);
              const payout = won ? Number((watcher.stake * mult).toFixed(2)) : 0;
              const profit = won ? Number((payout - watcher.stake).toFixed(2)) : -watcher.stake;

              setPaperBalance((b) => Number((b + payout).toFixed(2)));
              if (soundRef.current) playBeep(won);

              setTrades((prev) =>
                prev.map((tr) => {
                  if (tr.id !== watcher.tradeId) return tr;
                  const nextTr: ExecutedTrade = {
                    ...tr,
                    status: won ? 'won' : 'lost',
                    payout,
                    profit,
                    exitDigit: lastDigit,
                    exitSpot: formattedQuote,
                  };
                  watcher.resolve(nextTr);
                  return nextTr;
                })
              );
            } else {
              stillOpen.push(watcher);
            }
          }
          paperWatchersRef.current = stillOpen;
        }

        // 2) Fire synchronous low-latency tick listeners BEFORE React schedules a render
        if (tickListenersRef.current.size > 0) {
          const tickEvent: LiveTickEvent = {
            symbol,
            quote,
            formattedQuote,
            lastDigit,
            epoch: t.epoch,
            digits: syncDigits,
            tickCount: syncTickCount,
          };
          tickListenersRef.current.forEach((listener) => {
            try {
              listener(tickEvent);
            } catch {
              // isolate listener errors from tick stream
            }
          });
        }

        setMarkets((prev) => {
          const cur = prev[symbol];
          const prevQuote = cur?.quote ?? quote;
          const direction: 'up' | 'down' | 'flat' =
            quote > prevQuote ? 'up' : quote < prevQuote ? 'down' : 'flat';

          return {
            ...prev,
            [symbol]: {
              symbol,
              quote,
              formattedQuote,
              lastDigit,
              epoch: t.epoch,
              pipSize,
              digits: syncDigits,
              tickCount: syncTickCount,
              direction,
            },
          };
        });
        return;
      }

      // Balance stream update
      if (msg.msg_type === 'balance' && msg.balance) {
        const b = msg.balance as { balance?: number; currency?: string; loginid?: string };
        if (typeof b.balance === 'number') setBalance(b.balance);
        if (b.currency) setActiveCurrency(b.currency);
        return;
      }

      // Open contract settlement stream (live/demo Deriv accounts)
      if (msg.msg_type === 'proposal_open_contract' && msg.proposal_open_contract) {
        const poc = msg.proposal_open_contract as {
          contract_id?: number;
          is_sold?: number;
          status?: string;
          profit?: number;
          payout?: number;
          sell_price?: number;
          entry_tick_display_value?: string;
          exit_tick_display_value?: string;
          subscription?: { id?: string };
        };
        if (poc.contract_id && poc.is_sold === 1) {
          const watcher = contractWatchersRef.current.get(poc.contract_id);
          if (watcher) {
            contractWatchersRef.current.delete(poc.contract_id);
            const profit = Number(poc.profit ?? 0);
            const won = poc.status === 'won' || profit > 0;
            const exitStr = poc.exit_tick_display_value || '';
            const exitDigit = exitStr ? Number.parseInt(exitStr.slice(-1), 10) : null;
            if (soundRef.current) playBeep(won);

            setTrades((prev) =>
              prev.map((tr) => {
                if (tr.id !== watcher.tradeId) return tr;
                const done: ExecutedTrade = {
                  ...tr,
                  status: won ? 'won' : 'lost',
                  profit,
                  payout: won ? Number(poc.sell_price ?? poc.payout ?? 0) : 0,
                  entrySpot: poc.entry_tick_display_value || tr.entrySpot,
                  exitSpot: exitStr || tr.exitSpot,
                  exitDigit: Number.isNaN(exitDigit as number) ? null : exitDigit,
                };
                watcher.resolve(done);
                return done;
              })
            );

            if (poc.subscription?.id && activeWs && activeWs.readyState === WebSocket.OPEN) {
              activeWs.send(JSON.stringify({ forget: poc.subscription.id }));
            }
            refreshAccountReports();
          }
        }
      }
    };

    const startSseFallback = () => {
      if (closedByEffect || sseRef.current) return;
      setWsStatus('connecting');
      setActiveWsAppId('options-relay');
      const es = new EventSource('/api/deriv/ticks/stream');
      sseRef.current = es;

      es.addEventListener('status', (ev) => {
        try {
          const d = JSON.parse((ev as MessageEvent).data as string) as { status?: string };
          if (d.status === 'connected') {
            setWsStatus('connected');
            setWsError(null);
          } else if (d.status === 'reconnecting') {
            setWsStatus('reconnecting');
          }
        } catch {
          // ignore
        }
      });

      es.onmessage = (ev) => {
        setWsStatus('connected');
        setWsError(null);
        try {
          const parsed = JSON.parse(ev.data as string) as Record<string, unknown>;
          handleFeedMessage(parsed);
        } catch {
          // ignore
        }
      };

      es.onerror = () => {
        if (!closedByEffect) setWsStatus('reconnecting');
      };

      if (activeTokenRef.current) {
        void performAuthorize(activeTokenRef.current);
      }
    };

    const connect = (appIdToUse: string) => {
      if (closedByEffect) return;
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      setWsStatus('connecting');
      setWsError(null);

      const ep = WS_ENDPOINTS[endpointIdx % WS_ENDPOINTS.length];
      const url = typeof ep.url === 'function' ? ep.url(appIdToUse) : ep.url;
      setActiveWsAppId(ep.label === 'api.derivws.com' ? 'options-public' : appIdToUse);

      let ws: WebSocket;
      let opened = false;
      try {
        ws = new WebSocket(url);
      } catch {
        startSseFallback();
        return;
      }

      wsRef.current = ws;

      // If browser blocks or stalls direct WSS for 4.5s, fall back cleanly to our HTTPS SSE relay
      const openWatchdog = window.setTimeout(() => {
        if (!opened && !closedByEffect) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          startSseFallback();
        }
      }, 4500);

      ws.onopen = () => {
        opened = true;
        window.clearTimeout(openWatchdog);
        if (closedByEffect) {
          ws.close();
          return;
        }
        setWsStatus('connected');
        setWsError(null);

        if (pingIntervalRef.current) window.clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ ping: 1 }));
          }
        }, 25000);

        subscribeAllMarkets(ws);

        if (activeTokenRef.current) {
          void performAuthorize(activeTokenRef.current);
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          handleFeedMessage(msg, ws);
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        if (!opened && !closedByEffect) {
          window.clearTimeout(openWatchdog);
          startSseFallback();
        }
      };

      ws.onclose = () => {
        window.clearTimeout(openWatchdog);
        if (pingIntervalRef.current) {
          window.clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }
        pendingRef.current.forEach((p) => p.reject(new Error('WebSocket disconnected.')));
        pendingRef.current.clear();

        if (closedByEffect || sseRef.current) return;
        setWsStatus('reconnecting');

        if (!opened && endpointIdx >= 1) {
          startSseFallback();
          return;
        }
        endpointIdx = (endpointIdx + 1) % WS_ENDPOINTS.length;
        triedFallback = true;

        reconnectTimerRef.current = window.setTimeout(() => {
          connect(appIdToUse);
        }, 1600);
      };
    };

    connect(resolveInitialAppId());

    return () => {
      closedByEffect = true;
      if (pingIntervalRef.current) window.clearInterval(pingIntervalRef.current);
      if (authPingIntervalRef.current) window.clearInterval(authPingIntervalRef.current);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };
  }, [connectNonce, performAuthorize, refreshAccountReports]);

  const reconnectWs = useCallback(() => {
    setConnectNonce((n) => n + 1);
  }, []);

  const switchAccount = useCallback(
    async (loginid: string): Promise<boolean> => {
      const found = storedOAuthAccounts.find((a) => a.loginid === loginid);
      if (found) {
        return performAuthorize(found.token, loginid);
      }
      if (activeTokenRef.current && (activeTokenRef.current.startsWith('pat_') || activeTokenRef.current.startsWith('ory_at_'))) {
        return performAuthorize(activeTokenRef.current, loginid);
      }
      setAuthError(
        `No OAuth token saved for ${loginid}. Connect via Deriv OAuth or paste the API token for that account in Settings.`
      );
      return false;
    },
    [storedOAuthAccounts, performAuthorize]
  );

  const openOAuthLogin = useCallback(async () => {
    setAuthError(null);
    try {
      const appIdParam = encodeURIComponent(settings.appId.trim() || serverConfig.appId);
      const res = await fetch(`/api/deriv/oauth-url?app_id=${appIdParam}`);
      if (!res.ok) throw new Error('Unable to generate Deriv OAuth URL.');
      const { url } = (await res.json()) as { url: string };

      const popup = window.open(url, 'deriv_oauth_popup', 'width=560,height=720');
      if (!popup) {
        setAuthError('Popup was blocked by your browser. Allow popups or authorize using a Deriv API Token below.');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to open Deriv login.');
    }
  }, [settings.appId, serverConfig.appId]);

  const disconnectAccount = useCallback(() => {
    setIsAuthorized(false);
    setActiveLoginId(null);
    setActiveToken(null);
    setBalance(0);
    setAccountList([]);
    setProfileSettings(null);
    setAccountStatus(null);
    setStatementTxs([]);
    setProfitTable([]);
    setRegisteredApps([]);
    setMarkupSummary(null);
    setAuthError(null);
    try {
      localStorage.removeItem(ACTIVE_TOKEN_KEY);
    } catch {
      // ignore
    }
    if (authPingIntervalRef.current) {
      window.clearInterval(authPingIntervalRef.current);
      authPingIntervalRef.current = null;
    }
    if (authWsRef.current) {
      try {
        authWsRef.current.close();
      } catch {
        // ignore
      }
      authWsRef.current = null;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ logout: 1 }));
    }
  }, []);

  const executeTrade = useCallback(
    async (req: TradeRequest): Promise<ExecutedTrade> => {
      const marketMeta = MARKET_BY_SYMBOL[req.symbol];
      const tradeId = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const stake = Math.max(0.35, Number(req.stake.toFixed(2)));
      const duration = Math.max(1, Math.min(10, Math.round(req.duration)));

      // LIVE / DEMO authorized Deriv WebSocket execution (waits for authenticated OTP WS if connecting)
      if (isAuthorized) {
        const baseTrade: ExecutedTrade = {
          id: tradeId,
          symbol: req.symbol,
          marketName: marketMeta?.name || req.symbol,
          contractType: req.contractType,
          barrier: req.barrier,
          stake,
          payout: 0,
          profit: 0,
          status: 'open',
          entryDigit: req.entryDigit,
          exitDigit: null,
          timestamp: Date.now(),
          source: req.source,
          mode: isVirtual ? 'demo' : 'live',
        };
        setTrades((prev) => [baseTrade, ...prev].slice(0, MAX_SAVED_TRADES));

        try {
          const cmdWs = getActiveCommandWs() || (await waitForWsOpen(7000));
          const isNewOptionsWs = cmdWs.url.includes('api.derivws.com');
          const symbolField = isNewOptionsWs ? 'underlying_symbol' : 'symbol';

          const parameters: Record<string, unknown> = {
            amount: stake,
            basis: 'stake',
            contract_type: req.contractType,
            currency: activeCurrency || 'USD',
            duration,
            duration_unit: 't',
            [symbolField]: req.symbol,
          };
          if (
            req.barrier !== undefined &&
            req.contractType !== 'DIGITEVEN' &&
            req.contractType !== 'DIGITODD'
          ) {
            parameters.barrier = String(req.barrier);
          }

          let buyRes: Record<string, unknown>;

          if (preferTwoStepBuyRef.current) {
            const propRes = await sendRequest({
              proposal: 1,
              ...parameters,
            });
            if (!propRes.error && propRes.proposal) {
              const prop = propRes.proposal as { id: string; ask_price?: number };
              buyRes = await sendRequest({
                buy: prop.id,
                price: Number(prop.ask_price ?? stake),
              });
            } else {
              buyRes = propRes;
            }
          } else {
            buyRes = await sendRequest({
              buy: 1,
              price: stake,
              parameters,
            });

            // If direct buy-with-parameters fails validation, fall back cleanly to 2-step proposal -> buy
            // and cache preference so subsequent live orders skip the extra failed round-trip.
            if (buyRes.error && (buyRes.error as { code?: string }).code === 'InputValidationFailed') {
              const propRes = await sendRequest({
                proposal: 1,
                ...parameters,
              });
              if (!propRes.error && propRes.proposal) {
                preferTwoStepBuyRef.current = true;
                const prop = propRes.proposal as { id: string; ask_price?: number };
                buyRes = await sendRequest({
                  buy: prop.id,
                  price: Number(prop.ask_price ?? stake),
                });
              }
            }
          }

          if (buyRes.error) {
            const errObj = buyRes.error as {
              message?: string;
              details?: Record<string, string>;
            };
            const detailStr = errObj.details
              ? ` (${Object.entries(errObj.details)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(', ')})`
              : '';
            const errMsg = `${errObj.message || 'Deriv buy rejected.'}${detailStr}`;
            const failed: ExecutedTrade = {
              ...baseTrade,
              status: 'error',
              errorMessage: errMsg,
            };
            setTrades((prev) => prev.map((t) => (t.id === tradeId ? failed : t)));
            return failed;
          }

          const buy = buyRes.buy as {
            contract_id: number;
            transaction_id: number;
            payout: number;
            buy_price: number;
          };

          req.onBuyConfirmed?.(buy.contract_id);

          setTrades((prev) =>
            prev.map((t) =>
              t.id === tradeId
                ? {
                    ...t,
                    contractId: buy.contract_id,
                    transactionId: buy.transaction_id,
                    payout: Number(buy.payout ?? 0),
                    stake: Number(buy.buy_price ?? stake),
                  }
                : t
            )
          );

          return await new Promise<ExecutedTrade>((resolve) => {
            contractWatchersRef.current.set(buy.contract_id, { tradeId, resolve });
            const subWs = getActiveCommandWs();
            subWs?.send(
              JSON.stringify({
                proposal_open_contract: 1,
                contract_id: buy.contract_id,
                subscribe: 1,
              })
            );
            // Safety fallback if Deriv settlement message is delayed
            window.setTimeout(() => {
              if (contractWatchersRef.current.has(buy.contract_id)) {
                contractWatchersRef.current.delete(buy.contract_id);
                resolve({
                  ...baseTrade,
                  contractId: buy.contract_id,
                  transactionId: buy.transaction_id,
                  status: 'open',
                });
              }
            }, Math.max(15000, duration * 5000));
          });
        } catch (err) {
          const failed: ExecutedTrade = {
            ...baseTrade,
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Trade execution error.',
          };
          setTrades((prev) => prev.map((t) => (t.id === tradeId ? failed : t)));
          return failed;
        }
      }

      // PAPER MODE execution settled strictly against incoming live Deriv WebSocket ticks
      const paperTrade: ExecutedTrade = {
        id: tradeId,
        symbol: req.symbol,
        marketName: marketMeta?.name || req.symbol,
        contractType: req.contractType,
        barrier: req.barrier,
        stake,
        payout: 0,
        profit: 0,
        status: 'open',
        entryDigit: req.entryDigit,
        exitDigit: null,
        timestamp: Date.now(),
        source: req.source,
        mode: 'paper',
      };

      setPaperBalance((b) => Number(Math.max(0, b - stake).toFixed(2)));
      setTrades((prev) => [paperTrade, ...prev].slice(0, MAX_SAVED_TRADES));
      req.onBuyConfirmed?.();

      return await new Promise<ExecutedTrade>((resolve) => {
        paperWatchersRef.current.push({
          tradeId,
          symbol: req.symbol,
          contractType: req.contractType,
          barrier: req.barrier,
          stake,
          ticksRemaining: duration,
          resolve,
        });
      });
    },
    [isAuthorized, isVirtual, activeCurrency, sendRequest, getActiveCommandWs, waitForWsOpen]
  );

  const clearSessionTrades = useCallback(() => {
    setTrades([]);
    try {
      localStorage.removeItem(TRADES_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const resetPaperBalance = useCallback(() => {
    setPaperBalance(10000);
    addCashierRecord({
      type: 'deposit',
      method: 'Demo Top-Up',
      amountUsd: 10000,
      accountId: 'PAPER-SIM',
      status: 'completed',
      note: 'Reset Paper Mode testing balance to $10,000.00 USD',
    });
  }, [addCashierRecord]);

  const topUpVirtualAccount = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!isAuthorized) {
      resetPaperBalance();
      return { ok: true, message: 'Paper testing balance reset to $10,000.00 USD.' };
    }
    if (!isVirtual) {
      return { ok: false, message: 'Virtual top-up is only available on Deriv Demo (VRTC) accounts.' };
    }
    try {
      const res = await sendRequest({ topup_virtual: 1 });
      if (res.error) {
        const msg = (res.error as { message?: string }).message || 'Top-up failed (Deriv allows top-up when balance is below $1,000).';
        return { ok: false, message: msg };
      }
      const data = res.topup_virtual as { amount?: number; currency?: string };
      addCashierRecord({
        type: 'deposit',
        method: 'Demo Top-Up',
        amountUsd: Number(data?.amount ?? 10000),
        accountId: activeLoginId || 'VRTC',
        status: 'completed',
        note: 'Deriv official virtual account top-up',
      });
      return { ok: true, message: `Added ${data?.amount ?? 10000} ${data?.currency ?? 'USD'} to your Demo account.` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Top-up failed.' };
    }
  }, [isAuthorized, isVirtual, sendRequest, resetPaperBalance, addCashierRecord, activeLoginId]);

  const requestWithdrawalVerificationEmail = useCallback(
    async (email: string): Promise<{ ok: boolean; message: string }> => {
      if (!isAuthorized) {
        return { ok: false, message: 'Connect your Deriv Real account first to request a withdrawal email code.' };
      }
      try {
        const res = await sendRequest({
          verify_email: email.trim(),
          type: 'paymentagent_withdraw',
        });
        if (res.error) {
          return { ok: false, message: (res.error as { message?: string }).message || 'Verification email failed.' };
        }
        return { ok: true, message: `Verification code sent to ${email}. Check your inbox and paste the code below.` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Verification request failed.' };
      }
    },
    [isAuthorized, sendRequest]
  );

  const submitPaymentAgentWithdraw = useCallback(
    async (params: {
      agentLoginId: string;
      amount: number;
      verificationCode: string;
      description?: string;
    }): Promise<{ ok: boolean; message: string }> => {
      if (!isAuthorized || isVirtual) {
        return { ok: false, message: 'Payment Agent withdrawals require an authorized Real Deriv account (CR...).' };
      }
      try {
        const res = await sendRequest({
          paymentagent_withdraw: 1,
          paymentagent_loginid: params.agentLoginId.trim(),
          amount: params.amount,
          currency: activeCurrency || 'USD',
          verification_code: params.verificationCode.trim(),
          description: params.description || 'M-PesaFX withdrawal via NeoTrades',
        });
        if (res.error) {
          return { ok: false, message: (res.error as { message?: string }).message || 'Withdrawal rejected by Deriv.' };
        }
        const txId = (res as { transaction_id?: number }).transaction_id;
        addCashierRecord({
          type: 'withdraw',
          method: 'M-PesaFX',
          amountUsd: params.amount,
          amountKes: Number((params.amount * mpesaRates.withdrawRate).toFixed(0)),
          accountId: activeLoginId || 'CR',
          status: 'completed',
          note: `Agent ${params.agentLoginId} · Tx #${txId ?? 'confirmed'}`,
        });
        refreshAccountReports();
        return { ok: true, message: `Withdrawal submitted (Transaction #${txId ?? 'OK'}).` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Withdrawal request failed.' };
      }
    },
    [isAuthorized, isVirtual, activeCurrency, sendRequest, addCashierRecord, mpesaRates.withdrawRate, activeLoginId, refreshAccountReports]
  );

  const { sessionProfit, sessionWins, sessionLosses } = useMemo(() => {
    let profit = 0;
    let wins = 0;
    let losses = 0;
    for (const t of trades) {
      if (t.status === 'won') {
        wins++;
        profit += t.profit;
      } else if (t.status === 'lost') {
        losses++;
        profit += t.profit;
      }
    }
    return { sessionProfit: Number(profit.toFixed(2)), sessionWins: wins, sessionLosses: losses };
  }, [trades]);

  const value: DerivContextValue = {
    wsStatus,
    activeWsAppId,
    wsError,
    serverConfig,
    settings,
    updateSettings,
    markets,
    subscribeLiveTick,
    isAuthorized,
    isAuthorizing,
    authError,
    activeLoginId,
    activeCurrency,
    isVirtual,
    balance,
    paperBalance,
    resetPaperBalance,
    accountList,
    storedOAuthAccounts,
    profileSettings,
    accountStatus,
    authorizeWithToken: performAuthorize,
    switchAccount,
    openOAuthLogin,
    disconnectAccount,
    trades,
    executeTrade,
    clearSessionTrades,
    sessionProfit,
    sessionWins,
    sessionLosses,
    statementTxs,
    profitTable,
    refreshAccountReports,
    mpesaRates,
    cashierHistory,
    addCashierRecord,
    topUpVirtualAccount,
    requestWithdrawalVerificationEmail,
    submitPaymentAgentWithdraw,
    paymentAgents,
    registeredApps,
    markupSummary,
    reconnectWs,
  };

  return <DerivContext.Provider value={value}>{children}</DerivContext.Provider>;
};

export function useDeriv(): DerivContextValue {
  const ctx = useContext(DerivContext);
  if (!ctx) throw new Error('useDeriv must be used inside DerivProvider');
  return ctx;
}
