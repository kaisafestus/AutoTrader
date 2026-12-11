import crypto from 'crypto';
import express from 'express';
import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_DERIV_APP_ID = process.env.DERIV_APP_ID || '358oHW6rUJU5INrTucH9g';
const SESSION_COOKIE_NAME = 'neotrades_sid';
const PKCE_COOKIE_NAME = 'neotrades_pkce';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const PKCE_TTL_MS = 15 * 60 * 1000;

// In-memory key fallback for single-process runs when SESSION_SECRET env var is not configured
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getCipherKey(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_FALLBACK_KEY;
}

interface PkceEntry {
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

interface SealedPkcePayload {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  exp: number;
}

interface LegacyAccountEntry {
  loginid: string;
  token: string;
  currency: string;
}

interface SessionEntry {
  accessToken?: string;
  legacyAccounts?: LegacyAccountEntry[];
  createdAt: number;
}

interface SealedSessionPayload extends SessionEntry {
  exp: number;
}

// Short-lived in-memory PKCE & session caches (backed by encrypted HttpOnly cookies for serverless)
const pkceStore = new Map<string, PkceEntry>();
const sessionStore = new Map<string, SessionEntry>();

function pruneStores() {
  const pkceCutoff = Date.now() - PKCE_TTL_MS;
  for (const [k, v] of pkceStore.entries()) {
    if (v.createdAt < pkceCutoff) pkceStore.delete(k);
  }
  const sessionCutoff = Date.now() - SESSION_TTL_MS;
  for (const [k, v] of sessionStore.entries()) {
    if (v.createdAt < sessionCutoff) sessionStore.delete(k);
  }
}

function base64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function sealPayload(payload: object): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${base64Url(iv)}.${base64Url(tag)}.${base64Url(encrypted)}`;
}

function unsealPayload<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', getCipherKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as T;
  } catch {
    return null;
  }
}

function getCallbackUrl(req?: express.Request): string {
  if (req) {
    const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();
    if (
      forwardedHost &&
      !forwardedHost.startsWith('localhost') &&
      !forwardedHost.startsWith('127.0.0.1')
    ) {
      const proto = String(req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'https'))
        .split(',')[0]
        .trim();
      return `${proto}://${forwardedHost}/callback`;
    }
  }
  const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
  return appUrl ? `${appUrl}/callback` : 'http://localhost:3000/callback';
}

function parseCookies(req: express.Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: express.Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (forwardedProto.includes('https')) return true;
  const sock = (req.socket ||
    (req as unknown as { connection?: { encrypted?: boolean } }).connection) as
    | { encrypted?: boolean }
    | undefined;
  return Boolean(sock?.encrypted);
}

function appendCookie(
  req: express.Request,
  res: express.Response,
  name: string,
  value: string,
  maxAgeSeconds: number
) {
  const base = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly`;
  if (isHttpsRequest(req)) {
    res.append('Set-Cookie', `${base}; Secure; SameSite=None; Partitioned`);
  } else {
    res.append('Set-Cookie', `${base}; SameSite=Lax`);
  }
}

function setSessionCookie(req: express.Request, res: express.Response, sidOrSealed: string) {
  appendCookie(req, res, SESSION_COOKIE_NAME, sidOrSealed, 86400);
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  appendCookie(req, res, SESSION_COOKIE_NAME, '', 0);
}

function setPkceCookie(req: express.Request, res: express.Response, payload: SealedPkcePayload) {
  appendCookie(req, res, PKCE_COOKIE_NAME, sealPayload(payload), 900);
}

function clearPkceCookie(req: express.Request, res: express.Response) {
  appendCookie(req, res, PKCE_COOKIE_NAME, '', 0);
}

function issueSession(req: express.Request, res: express.Response, entry: SessionEntry) {
  const sid = crypto.randomBytes(32).toString('hex');
  sessionStore.set(sid, entry);
  const sealed = sealPayload({ ...entry, exp: Date.now() + SESSION_TTL_MS });
  // Prefer stateless sealed cookie when within browser 4KB header limit; fall back to opaque SID
  const cookieValue = encodeURIComponent(sealed).length <= 3600 ? sealed : sid;
  setSessionCookie(req, res, cookieValue);
}

function getSessionFromReq(req: express.Request): { sid: string; session: SessionEntry } | null {
  pruneStores();
  const cookies = parseCookies(req);
  const rawSid = cookies[SESSION_COOKIE_NAME];
  if (!rawSid) return null;

  const memSession = sessionStore.get(rawSid);
  if (memSession) {
    return { sid: rawSid, session: memSession };
  }

  const unsealed = unsealPayload<SealedSessionPayload>(rawSid);
  if (unsealed && typeof unsealed.exp === 'number' && unsealed.exp > Date.now()) {
    if (
      (typeof unsealed.accessToken === 'string' && unsealed.accessToken.length > 0) ||
      (Array.isArray(unsealed.legacyAccounts) && unsealed.legacyAccounts.length > 0)
    ) {
      return {
        sid: rawSid,
        session: {
          accessToken: unsealed.accessToken,
          legacyAccounts: unsealed.legacyAccounts,
          createdAt: unsealed.createdAt || Date.now(),
        },
      };
    }
  }
  return null;
}

function verifySameOrigin(req: express.Request): boolean {
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim()) {
    try {
      const parsed = new URL(origin);
      return parsed.host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }
  return req.headers['x-requested-with'] === 'NeoTrades';
}

function buildDerivOAuthUrl(req: express.Request, res: express.Response): string {
  pruneStores();
  const isNumeric = /^\d+$/.test(DEFAULT_DERIV_APP_ID);

  if (isNumeric) {
    const params = new URLSearchParams({
      app_id: DEFAULT_DERIV_APP_ID,
      l: 'EN',
      brand: 'deriv',
    });
    return `https://oauth.deriv.com/oauth2/authorize?${params.toString()}`;
  }

  const redirectUri = getCallbackUrl(req);
  const state = crypto.randomBytes(16).toString('hex');
  const codeVerifier = base64Url(crypto.randomBytes(48));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const now = Date.now();

  pkceStore.set(state, {
    codeVerifier,
    redirectUri,
    createdAt: now,
  });

  setPkceCookie(req, res, {
    state,
    codeVerifier,
    redirectUri,
    exp: now + PKCE_TTL_MS,
  });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: DEFAULT_DERIV_APP_ID,
    redirect_uri: redirectUri,
    scope: 'trade',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  return `https://auth.deriv.com/oauth2/auth?${params.toString()}`;
}

async function fetchDerivOptionsAccounts(bearerToken: string, appId: string) {
  const response = await fetch('https://api.derivws.com/trading/v1/options/accounts', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      'Deriv-App-ID': appId,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { ok: response.ok, status: response.status, data: json };
}

export function createApiApp(options?: { enableTickRelay?: boolean }): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Minimal public metadata (never exposes App IDs, scopes, markup, or callback URIs)
  app.get('/api/deriv/config', (_req, res) => {
    res.json({
      appName: 'NeoTrades',
      ready: true,
    });
  });

  // Direct OAuth entry point: redirects user directly to Deriv login & authorization
  app.get('/api/deriv/oauth-start', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const url = buildDerivOAuthUrl(req, res);
    res.redirect(url);
  });

  app.get('/api/deriv/oauth-url', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url: buildDerivOAuthUrl(req, res) });
  });

  // Retrieve safe account summaries for the current HttpOnly Deriv session
  app.get('/api/deriv/session/accounts', async (req, res) => {
    const found = getSessionFromReq(req);
    if (!found) {
      res.json({ authenticated: false, accounts: [] });
      return;
    }

    if (found.session.accessToken) {
      try {
        const result = await fetchDerivOptionsAccounts(found.session.accessToken, DEFAULT_DERIV_APP_ID);
        if (!result.ok) {
          if (result.status === 401 || result.status === 403) {
            sessionStore.delete(found.sid);
            clearSessionCookie(req, res);
            res.json({ authenticated: false, accounts: [] });
            return;
          }
          res.status(502).json({ error: 'Unable to load Deriv accounts.' });
          return;
        }
        const payload = result.data as {
          data?: Array<Record<string, unknown>>;
          accounts?: Array<Record<string, unknown>>;
        };
        const rawList = Array.isArray(payload)
          ? (payload as Array<Record<string, unknown>>)
          : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.accounts)
          ? payload.accounts
          : [];

        const safeAccounts = rawList.map((a) => ({
          account_id: String(a.account_id || a.loginid || ''),
          currency: String(a.currency || 'USD'),
          balance: Number(a.balance ?? 0),
          account_type: typeof a.account_type === 'string' ? a.account_type : undefined,
          group: typeof a.group === 'string' ? a.group : undefined,
          is_virtual: a.is_virtual,
        }));
        res.json({ authenticated: true, mode: 'bearer', accounts: safeAccounts });
        return;
      } catch {
        res.status(502).json({ error: 'Unable to reach Deriv account service.' });
        return;
      }
    }

    if (found.session.legacyAccounts && found.session.legacyAccounts.length > 0) {
      const safeAccounts = found.session.legacyAccounts.map((a) => ({
        account_id: a.loginid,
        currency: a.currency,
        is_virtual: a.loginid.toUpperCase().startsWith('VR'),
      }));
      res.json({ authenticated: true, mode: 'legacy', accounts: safeAccounts });
      return;
    }

    res.json({ authenticated: false, accounts: [] });
  });

  // Exchange active server session for a short-lived WebSocket OTP for a chosen account
  app.post('/api/deriv/session/otp', async (req, res) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    const found = getSessionFromReq(req);
    if (!found) {
      res.status(401).json({ error: 'Session expired. Please connect your Deriv account again.' });
      return;
    }

    const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : '';
    if (!accountId || !/^[A-Za-z0-9_-]{2,40}$/.test(accountId)) {
      res.status(400).json({ error: 'Invalid account identifier.' });
      return;
    }

    if (found.session.accessToken) {
      try {
        const response = await fetch(
          `https://api.derivws.com/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${found.session.accessToken}`,
              'Deriv-App-ID': DEFAULT_DERIV_APP_ID,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (!response.ok) {
          res.status(response.status).json({ error: 'Unable to open authenticated trading stream.' });
          return;
        }
        const otpJson = (await response.json()) as {
          data?: { otp?: string; url?: string };
          otp?: string;
          url?: string;
        };
        const otpVal = otpJson?.data?.otp || otpJson?.otp;
        const otpUrl = otpJson?.data?.url || otpJson?.url || null;
        res.json({ mode: 'otp', otp: otpVal || null, url: otpUrl });
        return;
      } catch {
        res.status(502).json({ error: 'Unable to reach Deriv trading socket gateway.' });
        return;
      }
    }

    if (found.session.legacyAccounts) {
      const matched =
        found.session.legacyAccounts.find((a) => a.loginid === accountId) ||
        found.session.legacyAccounts[0];
      if (matched) {
        res.json({ mode: 'legacy', token: matched.token });
        return;
      }
    }

    res.status(401).json({ error: 'No active Deriv authorization found.' });
  });

  // Store legacy hash-fragment callback accounts server-side inside HttpOnly session
  app.post('/api/deriv/session/legacy', (req, res) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }
    const rawAccounts = Array.isArray(req.body?.accounts) ? req.body.accounts : [];
    const cleaned: LegacyAccountEntry[] = rawAccounts
      .filter(
        (a: unknown): a is LegacyAccountEntry =>
          typeof a === 'object' &&
          a !== null &&
          typeof (a as LegacyAccountEntry).loginid === 'string' &&
          typeof (a as LegacyAccountEntry).token === 'string'
      )
      .slice(0, 20)
      .map((a: LegacyAccountEntry) => ({
        loginid: a.loginid.trim(),
        token: a.token.trim(),
        currency: typeof a.currency === 'string' && a.currency.trim() ? a.currency.trim() : 'USD',
      }))
      .filter((a: LegacyAccountEntry) => a.loginid.length > 0 && a.token.length > 0);

    if (cleaned.length === 0) {
      res.status(400).json({ error: 'No accounts provided.' });
      return;
    }

    issueSession(req, res, { legacyAccounts: cleaned, createdAt: Date.now() });
    res.json({ ok: true });
  });

  app.post('/api/deriv/session/logout', (req, res) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }
    const found = getSessionFromReq(req);
    if (found) {
      sessionStore.delete(found.sid);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Live USD/KES exchange rate helper for M-PesaFX cashier estimates
  app.get('/api/mpesafx/rates', async (_req, res) => {
    try {
      const response = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: AbortSignal.timeout(4000),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          rates?: { KES?: number };
          time_last_update_utc?: string;
        };
        const midRate = data?.rates?.KES;
        if (typeof midRate === 'number' && midRate > 50 && midRate < 500) {
          const depositRate = Number((midRate * 1.022).toFixed(2));
          const withdrawRate = Number((midRate * 0.975).toFixed(2));
          res.json({
            source: 'live-fx',
            midRate: Number(midRate.toFixed(2)),
            depositRate,
            withdrawRate,
            minUsd: 1,
            maxUsd: 2000,
            updatedAt: data.time_last_update_utc || new Date().toISOString(),
          });
          return;
        }
      }
    } catch {
      // Fall through to reference rate if upstream FX host is unreachable
    }

    res.json({
      source: 'reference',
      midRate: 129.2,
      depositRate: 132.0,
      withdrawRate: 126.0,
      minUsd: 1,
      maxUsd: 2000,
      updatedAt: new Date().toISOString(),
    });
  });

  // Shared server-side Deriv public tick hub (available on long-running Node host)
  if (options?.enableTickRelay !== false) {
    const RELAY_SYMBOLS = [
      '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V',
      'R_10', 'R_25', 'R_50', 'R_75', 'R_100',
      'JD10', 'JD25', 'JD50', 'JD75', 'JD100',
      'RDBULL', 'RDBEAR',
    ];
    const sseClients = new Set<express.Response>();
    const historyCache = new Map<string, string>();
    let relayWs: WebSocket | null = null;
    let relayPingTimer: NodeJS.Timeout | null = null;
    let relayReconnectTimer: NodeJS.Timeout | null = null;

    const stopRelayIfIdle = () => {
      if (sseClients.size > 0) return;
      if (relayPingTimer) {
        clearInterval(relayPingTimer);
        relayPingTimer = null;
      }
      if (relayReconnectTimer) {
        clearTimeout(relayReconnectTimer);
        relayReconnectTimer = null;
      }
      if (relayWs) {
        try {
          relayWs.close();
        } catch {
          // ignore
        }
        relayWs = null;
      }
    };

    const ensureRelayWs = () => {
      if (relayWs && (relayWs.readyState === WebSocket.OPEN || relayWs.readyState === WebSocket.CONNECTING)) {
        return;
      }
      const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
      relayWs = ws;

      ws.onopen = () => {
        for (const client of sseClients) {
          client.write(`event: status\ndata: {"status":"connected"}\n\n`);
        }
        RELAY_SYMBOLS.forEach((sym, i) => {
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  ticks_history: sym,
                  adjust_start_time: 1,
                  count: 500,
                  end: 'latest',
                  style: 'ticks',
                  subscribe: 1,
                })
              );
            }
          }, i * 55);
        });
        if (relayPingTimer) clearInterval(relayPingTimer);
        relayPingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ ping: 1 }));
          }
        }, 25000);
      };

      ws.onmessage = (ev) => {
        const raw = typeof ev.data === 'string' ? ev.data : String(ev.data);
        try {
          const parsed = JSON.parse(raw) as { msg_type?: string; echo_req?: { ticks_history?: string } };
          if (parsed.msg_type === 'history' && parsed.echo_req?.ticks_history) {
            historyCache.set(parsed.echo_req.ticks_history, raw);
          }
          if (parsed.msg_type === 'history' || parsed.msg_type === 'tick') {
            const frame = `data: ${raw}\n\n`;
            for (const client of sseClients) {
              client.write(frame);
            }
          }
        } catch {
          // ignore non-JSON frames
        }
      };

      ws.onclose = () => {
        if (relayPingTimer) {
          clearInterval(relayPingTimer);
          relayPingTimer = null;
        }
        relayWs = null;
        if (sseClients.size > 0) {
          for (const client of sseClients) {
            client.write(`event: status\ndata: {"status":"reconnecting"}\n\n`);
          }
          relayReconnectTimer = setTimeout(ensureRelayWs, 2000);
        }
      };
    };

    app.get('/api/deriv/ticks/stream', (req, res) => {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      sseClients.add(res);
      for (const cached of historyCache.values()) {
        res.write(`data: ${cached}\n\n`);
      }
      if (relayWs?.readyState === WebSocket.OPEN) {
        res.write(`event: status\ndata: {"status":"connected"}\n\n`);
      }
      ensureRelayWs();

      const keepAlive = setInterval(() => {
        res.write(': keepalive\n\n');
      }, 20000);

      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
        setTimeout(stopRelayIfIdle, 10000);
      });
    });
  } else {
    app.get('/api/deriv/ticks/stream', (_req, res) => {
      res.status(204).end();
    });
  }

  // Unified OAuth callback handler supporting PKCE (?code=...&state=...), legacy query, and hash fragments
  const handleDerivCallback: express.RequestHandler = async (req, res) => {
    const legacyAccounts: LegacyAccountEntry[] = [];
    for (let i = 1; i <= 20; i++) {
      const loginid = req.query[`acct${i}`];
      const token = req.query[`token${i}`];
      const currency = req.query[`cur${i}`];
      if (typeof loginid === 'string' && typeof token === 'string') {
        legacyAccounts.push({
          loginid,
          token,
          currency: typeof currency === 'string' ? currency : 'USD',
        });
      }
    }

    let oauthError =
      typeof req.query.error_description === 'string'
        ? req.query.error_description
        : typeof req.query.error === 'string'
        ? req.query.error
        : null;
    const oauthCode = typeof req.query.code === 'string' ? req.query.code : null;
    const state = typeof req.query.state === 'string' ? req.query.state : null;

    let accessToken: string | null = null;

    if (oauthCode && !oauthError) {
      let entry: PkceEntry | undefined = state ? pkceStore.get(state) : undefined;
      if (state) pkceStore.delete(state);

      // Stateless serverless fallback: read & verify encrypted neotrades_pkce HttpOnly cookie
      const cookies = parseCookies(req);
      const rawPkceCookie = cookies[PKCE_COOKIE_NAME];
      clearPkceCookie(req, res);

      if (!entry && state && rawPkceCookie) {
        const unsealed = unsealPayload<SealedPkcePayload>(rawPkceCookie);
        if (
          unsealed &&
          typeof unsealed.state === 'string' &&
          typeof unsealed.exp === 'number' &&
          unsealed.exp > Date.now() &&
          unsealed.state.length === state.length &&
          crypto.timingSafeEqual(Buffer.from(unsealed.state), Buffer.from(state))
        ) {
          entry = {
            codeVerifier: unsealed.codeVerifier,
            redirectUri: unsealed.redirectUri,
            createdAt: unsealed.exp - PKCE_TTL_MS,
          };
        }
      }

      if (!entry) {
        oauthError = 'Authorization session expired. Please continue to Deriv again.';
      } else {
        try {
          const body = new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: DEFAULT_DERIV_APP_ID,
            code: oauthCode,
            code_verifier: entry.codeVerifier,
            redirect_uri: entry.redirectUri,
          });
          const tokenResp = await fetch('https://auth.deriv.com/oauth2/token', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
            },
            body: body.toString(),
            signal: AbortSignal.timeout(10000),
          });
          const tokenJson = (await tokenResp.json()) as {
            access_token?: string;
            error_description?: string;
            error?: string;
          };
          if (tokenResp.ok && tokenJson.access_token) {
            accessToken = tokenJson.access_token;
          } else {
            oauthError =
              tokenJson.error_description ||
              tokenJson.error ||
              'Deriv authorization could not be completed.';
          }
        } catch {
          oauthError = 'Unable to complete Deriv authorization. Please try again.';
        }
      }
    }

    let sessionReady = false;
    if (!oauthError && accessToken) {
      issueSession(req, res, { accessToken, createdAt: Date.now() });
      sessionReady = true;
    } else if (!oauthError && legacyAccounts.length > 0) {
      issueSession(req, res, { legacyAccounts, createdAt: Date.now() });
      sessionReady = true;
    }

    const payload = oauthError
      ? { type: 'DERIV_OAUTH_ERROR', error: oauthError }
      : { type: 'DERIV_OAUTH_READY', ready: sessionReady };

    const safePayload = JSON.stringify(payload).replace(/</g, '\\u003c');
    const titleText = oauthError ? 'Authorization Failed' : 'Connected to NeoTrades';
    const bodyText = oauthError
      ? oauthError
      : 'Authorization complete. Returning you to NeoTrades...';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NeoTrades — Authorization</title>
    <style>
      body {
        margin: 0;
        background: #050706;
        color: #f4f7f5;
        font-family: system-ui, -apple-system, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 100vh;
        text-align: center;
      }
      .box {
        border: 1px solid #1e2a22;
        background: #0c110e;
        padding: 32px;
        border-radius: 8px;
        max-width: 420px;
      }
      h1 { color: ${oauthError ? '#ef4444' : '#00c853'}; font-size: 20px; font-weight: 900; margin: 0 0 8px; }
      p { color: #a1b0a6; font-size: 14px; margin: 0; line-height: 1.5; }
      a { display: inline-block; margin-top: 16px; color: #00c853; font-weight: 700; font-size: 13px; text-decoration: none; }
    </style>
  </head>
  <body>
    <div class="box">
      <h1>${titleText.replace(/</g, '&lt;')}</h1>
      <p>${bodyText.replace(/</g, '&lt;')}</p>
      <a href="/">Return to NeoTrades</a>
    </div>
    <script>
      (function() {
        var payload = ${safePayload};
        function finish() {
          if (window.opener) {
            window.opener.postMessage(payload, window.location.origin);
            setTimeout(function() { window.close(); }, ${oauthError ? '2000' : '400'});
          } else if (payload.type === 'DERIV_OAUTH_READY') {
            window.location.replace('/');
          }
        }
        if (payload.type === 'DERIV_OAUTH_READY' && !payload.ready && window.location.hash) {
          var hp = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          var hashAccounts = [];
          for (var i = 1; i <= 20; i++) {
            var a = hp.get('acct' + i);
            var t = hp.get('token' + i);
            var c = hp.get('cur' + i) || 'USD';
            if (a && t) hashAccounts.push({ loginid: a, token: t, currency: c });
          }
          if (hashAccounts.length > 0) {
            fetch('/api/deriv/session/legacy', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'NeoTrades' },
              body: JSON.stringify({ accounts: hashAccounts })
            })
              .then(function(r) { payload.ready = r.ok; finish(); })
              .catch(function() { finish(); });
            return;
          }
        }
        finish();
      })();
    </script>
  </body>
</html>`);
  };

  app.get(['/callback', '/callback/', '/auth/callback', '/auth/callback/'], handleDerivCallback);

  // Android Trusted Web Activity (TWA) Digital Asset Links for hosted .apk builds
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const packageName = (process.env.ANDROID_PACKAGE_NAME || '').trim();
    const fingerprints = (process.env.ANDROID_SHA256_FINGERPRINT || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-cache');

    if (!packageName || fingerprints.length === 0) {
      res.json([]);
      return;
    }

    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  return app;
}
