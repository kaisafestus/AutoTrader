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
} from '../types/deriv';

const DEFAULT_SETTINGS: BotSettings = {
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
}

interface DerivContextValue {
  wsStatus: WsStatus;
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
  profileSettings: DerivProfileSettings | null;
  accountStatus: DerivAccountStatus | null;
  switchAccount: (loginid: string) => Promise<boolean>;
  openOAuthLogin: () => void;
  disconnectAccount: () => Promise<void>;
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
    const parsed = JSON.parse(raw) as Partial<BotSettings> & Record<string, unknown>;
    return {
      tickWindow: typeof parsed.tickWindow === 'number' ? parsed.tickWindow : DEFAULT_SETTINGS.tickWindow,
      defaultStake: typeof parsed.defaultStake === 'number' ? parsed.defaultStake : DEFAULT_SETTINGS.defaultStake,
      defaultDuration: typeof parsed.defaultDuration === 'number' ? parsed.defaultDuration : DEFAULT_SETTINGS.defaultDuration,
      takeProfit: typeof parsed.takeProfit === 'number' ? parsed.takeProfit : DEFAULT_SETTINGS.takeProfit,
      stopLoss: typeof parsed.stopLoss === 'number' ? parsed.stopLoss : DEFAULT_SETTINGS.stopLoss,
      martingaleMultiplier: typeof parsed.martingaleMultiplier === 'number' ? parsed.martingaleMultiplier : DEFAULT_SETTINGS.martingaleMultiplier,
      cooldownTicks: typeof parsed.cooldownTicks === 'number' ? parsed.cooldownTicks : DEFAULT_SETTINGS.cooldownTicks,
      soundAlerts: typeof parsed.soundAlerts === 'boolean' ? parsed.soundAlerts : DEFAULT_SETTINGS.soundAlerts,
    };
  } catch {
    return DEFAULT_SETTINGS;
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
    appName: 'NeoTrades',
  });

  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');
  const [wsError, setWsError] = useState<string | null>(null);
  const [markets, setMarkets] = useState<Record<string, MarketTickState>>(createInitialMarkets);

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
  const activeLoginIdRef = useRef<string | null>(activeLoginId);
  const isAuthorizedRef = useRef<boolean>(isAuthorized);
  const liveDigitsRef = useRef<Record<string, { digits: number[]; tickCount: number }>>({});
  const tickListenersRef = useRef<Set<(ev: LiveTickEvent) => void>>(new Set());
  const preferTwoStepBuyRef = useRef<boolean>(false);
  const [connectNonce, setConnectNonce] = useState(0);

  soundRef.current = settings.soundAlerts;
  activeLoginIdRef.current = activeLoginId;
  isAuthorizedRef.current = isAuthorized;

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

  // Remove any legacy stored OAuth tokens from browser storage & load public display config
  useEffect(() => {
    try {
      localStorage.removeItem('neotrades_active_token');
      localStorage.removeItem('neotrades_oauth_accounts');
    } catch {
      // ignore
    }

    fetch('/api/deriv/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.appName) {
          setServerConfig({ appName: String(data.appName) });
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

  const openAuthSocketForAccount = useCallback(
    async (accountId: string, isVirtualAcct: boolean) => {
      try {
        const otpResp = await fetch('/api/deriv/session/otp', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'NeoTrades',
          },
          body: JSON.stringify({ accountId }),
        });
        if (!otpResp.ok) return false;

        const otpJson = (await otpResp.json()) as {
          mode?: 'otp' | 'legacy';
          otp?: string | null;
          url?: string | null;
          token?: string;
        };

        if (otpJson.mode === 'legacy' && otpJson.token) {
          const res = await sendRequest({ authorize: otpJson.token });
          if (res.error) return false;
          const auth = res.authorize as {
            loginid: string;
            currency: string;
            is_virtual: number;
            balance: number;
            country?: string;
          };
          setIsAuthorized(true);
          setActiveLoginId(auth.loginid);
          setActiveCurrency(auth.currency || 'USD');
          setIsVirtual(Boolean(auth.is_virtual));
          setBalance(Number(auth.balance ?? 0));
          wsRef.current?.send(JSON.stringify({ balance: 1, subscribe: 1 }));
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
          refreshAccountReports();
          return true;
        }

        const otpUrl =
          otpJson.url ||
          (otpJson.otp
            ? `wss://api.derivws.com/trading/v1/options/ws/${
                isVirtualAcct ? 'demo' : 'real'
              }?otp=${encodeURIComponent(otpJson.otp)}`
            : null);

        if (!otpUrl) return false;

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
            if (isAuthorizedRef.current && activeLoginIdRef.current) {
              const reconnectAcct = activeLoginIdRef.current;
              window.setTimeout(() => {
                if (!authWsRef.current && isAuthorizedRef.current && activeLoginIdRef.current === reconnectAcct) {
                  void openAuthSocketForAccount(reconnectAcct, isVirtualAcct);
                }
              }, 1800);
            }
          }
        };

        return true;
      } catch {
        return false;
      }
    },
    [refreshAccountReports, sendRequest]
  );

  const loadSessionAccounts = useCallback(
    async (preferredAccountId?: string): Promise<boolean> => {
      setIsAuthorizing(true);
      setAuthError(null);
      try {
        const resp = await fetch('/api/deriv/session/accounts', {
          method: 'GET',
          credentials: 'include',
        });
        if (!resp.ok) {
          setIsAuthorizing(false);
          return false;
        }
        const data = (await resp.json()) as {
          authenticated?: boolean;
          accounts?: Array<{
            account_id?: string;
            currency?: string;
            balance?: number;
            account_type?: string;
            group?: string;
            is_virtual?: boolean | number;
          }>;
        };

        if (!data.authenticated || !Array.isArray(data.accounts) || data.accounts.length === 0) {
          setIsAuthorized(false);
          setIsAuthorizing(false);
          return false;
        }

        const normalized: DerivAccountSummary[] = data.accounts.map((a) => {
          const id = String(a.account_id || '');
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
            landing_company_name: 'Deriv',
          };
        });

        const chosenRaw =
          (preferredAccountId
            ? data.accounts.find((a) => String(a.account_id) === preferredAccountId)
            : undefined) || data.accounts[0];
        const chosenId = String(chosenRaw.account_id || '');
        const chosenMeta = normalized.find((n) => n.loginid === chosenId) || normalized[0];
        const parsedBal = Number(chosenRaw.balance ?? 0);

        setIsAuthorized(true);
        setActiveLoginId(chosenId);
        setActiveCurrency(chosenMeta.currency);
        setIsVirtual(chosenMeta.is_virtual);
        setBalance(Number.isFinite(parsedBal) ? parsedBal : 0);
        setAccountList(normalized);
        isAuthorizedRef.current = true;
        activeLoginIdRef.current = chosenId;

        await openAuthSocketForAccount(chosenId, chosenMeta.is_virtual);
        setIsAuthorizing(false);
        return true;
      } catch {
        setIsAuthorizing(false);
        return false;
      }
    },
    [openAuthSocketForAccount]
  );

  // Restore active Deriv OAuth session on startup (including after full-page mobile redirect)
  useEffect(() => {
    void loadSessionAccounts();
  }, [loadSessionAccounts]);

  // Listen for OAuth popup completion strictly from same origin (no tokens in postMessage)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;

      if (event.data?.type === 'DERIV_OAUTH_ERROR') {
        setAuthError(
          typeof event.data.error === 'string' && event.data.error
            ? event.data.error
            : 'Deriv sign-in could not be completed. Please try again.'
        );
        return;
      }

      if (event.data?.type === 'DERIV_OAUTH_READY') {
        void loadSessionAccounts();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadSessionAccounts]);

  // Connect & maintain Deriv public market tick stream
  useEffect(() => {
    let closedByEffect = false;
    let triedFallback = false;

    const resolveInitialAppId = () => '1089';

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
  }, [connectNonce]);

  const reconnectWs = useCallback(() => {
    setConnectNonce((n) => n + 1);
  }, []);

  const switchAccount = useCallback(
    async (loginid: string): Promise<boolean> => {
      return loadSessionAccounts(loginid);
    },
    [loadSessionAccounts]
  );

  // Reset authorizing spinner if mobile browser restores page from bfcache (e.g., user taps Back during Deriv login)
  useEffect(() => {
    const handlePageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted) {
        setIsAuthorizing(false);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const openOAuthLogin = useCallback(() => {
    setAuthError(null);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setAuthError('You appear to be offline. Reconnect to the internet and try again.');
      return;
    }

    setIsAuthorizing(true);

    let inIframe = false;
    try {
      inIframe = window.self !== window.top;
    } catch {
      inIframe = true;
    }

    if (inIframe) {
      const popup = window.open('about:blank', 'deriv_oauth_popup', 'width=560,height=720');
      if (!popup) {
        setIsAuthorizing(false);
        setAuthError(
          'Popup was blocked by your browser. Allow popups for this site and click Continue to Deriv again.'
        );
        return;
      }

      fetch('/api/deriv/oauth-url', { cache: 'no-store', credentials: 'include' })
        .then(async (r) => {
          if (r.status === 404) {
            try {
              popup.close();
            } catch {
              // ignore
            }
            setIsAuthorizing(false);
            setAuthError(
              'Sign-in service is unavailable on this static preview. Open the live app URL to connect your Deriv account.'
            );
            return;
          }
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (r.ok && ct.includes('application/json')) {
            const data = (await r.json()) as { url?: string };
            if (data?.url && data.url.startsWith('https://')) {
              popup.location.href = data.url;
              setIsAuthorizing(false);
              return;
            }
          }
          // Proxy redirect (/ __cookie_check.html) or non-JSON response: let top-level popup navigate directly
          popup.location.href = '/api/deriv/oauth-start';
          setIsAuthorizing(false);
        })
        .catch(() => {
          // CORS redirect or transient fetch block inside iframe: top-level popup navigation handles it natively
          try {
            popup.location.href = '/api/deriv/oauth-start';
            setIsAuthorizing(false);
          } catch {
            try {
              popup.close();
            } catch {
              // ignore
            }
            setIsAuthorizing(false);
            setAuthError('Unable to reach authentication server. Please try again.');
          }
        });
      return;
    }

    // Mobile browser / standalone PWA: fetch direct Deriv OAuth URL with credentials and safe navigation fallback
    fetch('/api/deriv/oauth-url', { cache: 'no-store', credentials: 'include' })
      .then(async (r) => {
        if (r.status === 404) {
          setIsAuthorizing(false);
          setAuthError(
            'Sign-in service is unavailable on this static preview. Open the live app URL to connect your Deriv account.'
          );
          return;
        }
        const ct = (r.headers.get('content-type') || '').toLowerCase();
        if (r.ok && ct.includes('application/json')) {
          const data = (await r.json()) as { url?: string };
          if (data?.url && data.url.startsWith('https://')) {
            window.location.assign(data.url);
            return;
          }
        }
        // Proxy HTML redirect (e.g. /__cookie_check.html) or upstream gateway check: full-page navigation resolves it
        window.location.assign('/api/deriv/oauth-start');
      })
      .catch(() => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setIsAuthorizing(false);
          setAuthError('You appear to be offline. Reconnect to the internet and try again.');
          return;
        }
        // Fallback for CORS proxy redirects on fetch() — full-page navigation handles auth proxy redirects cleanly
        window.location.assign('/api/deriv/oauth-start');
      });
  }, []);

  const disconnectAccount = useCallback(async () => {
    setIsAuthorized(false);
    isAuthorizedRef.current = false;
    activeLoginIdRef.current = null;
    setActiveLoginId(null);
    setBalance(0);
    setAccountList([]);
    setProfileSettings(null);
    setAccountStatus(null);
    setStatementTxs([]);
    setProfitTable([]);
    setAuthError(null);
    try {
      await fetch('/api/deriv/session/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'NeoTrades' },
      });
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
    profileSettings,
    accountStatus,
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
    reconnectWs,
  };

  return <DerivContext.Provider value={value}>{children}</DerivContext.Provider>;
};

export function useDeriv(): DerivContextValue {
  const ctx = useContext(DerivContext);
  if (!ctx) throw new Error('useDeriv must be used inside DerivProvider');
  return ctx;
}
