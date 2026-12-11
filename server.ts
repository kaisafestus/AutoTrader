import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DERIV_APP_ID = process.env.DERIV_APP_ID || '358oHW6rUJU5INrTucH9g';
const PORT = 3000;

interface PkceEntry {
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  createdAt: number;
}

// Short-lived in-memory PKCE verifier store keyed by OAuth state
const pkceStore = new Map<string, PkceEntry>();

function prunePkceStore() {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of pkceStore.entries()) {
    if (v.createdAt < cutoff) pkceStore.delete(k);
  }
}

function base64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function getCallbackUrl(): string {
  const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
  return appUrl ? `${appUrl}/callback` : `http://localhost:${PORT}/callback`;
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

async function startServer() {
  const app = express();
  app.use(express.json());

  // Health & config endpoint returning safe public Deriv OAuth configuration
  app.get('/api/deriv/config', (_req, res) => {
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const callbackUrl = getCallbackUrl();

    res.json({
      appName: 'DeriDesk',
      appId: DEFAULT_DERIV_APP_ID,
      publicTickAppId: '1089',
      markupPct: 3,
      scopes: ['Trade', 'Account management', 'Application insights', 'Payments'],
      callbackUrl,
      localCallbackUrl: 'http://localhost:5173/callback',
      appUrl: appUrl || null,
    });
  });

  // Construct Deriv OAuth URL (OAuth 2.0 + PKCE for new alphanumeric developers.deriv.com apps,
  // or legacy oauth.deriv.com for numeric app_ids)
  app.get('/api/deriv/oauth-url', (req, res) => {
    prunePkceStore();
    const requestedAppId =
      typeof req.query.app_id === 'string' && req.query.app_id.trim()
        ? req.query.app_id.trim()
        : DEFAULT_DERIV_APP_ID;
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'auto';
    const isNumeric = /^\d+$/.test(requestedAppId);
    const useLegacy = mode === 'legacy' || (mode === 'auto' && isNumeric);

    if (useLegacy) {
      const params = new URLSearchParams({
        app_id: requestedAppId,
        l: 'EN',
        brand: 'deriv',
      });
      res.json({
        flow: 'legacy',
        url: `https://oauth.deriv.com/oauth2/authorize?${params.toString()}`,
        appId: requestedAppId,
        redirectUri: getCallbackUrl(),
      });
      return;
    }

    // New Deriv Developer Portal OAuth 2.0 + PKCE (auth.deriv.com/oauth2/auth)
    const redirectUri = getCallbackUrl();
    const state = crypto.randomBytes(16).toString('hex');
    const codeVerifier = base64Url(crypto.randomBytes(48));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

    pkceStore.set(state, {
      codeVerifier,
      clientId: requestedAppId,
      redirectUri,
      createdAt: Date.now(),
    });

    const requestedScope =
      typeof req.query.scope === 'string' && req.query.scope.trim()
        ? req.query.scope.trim()
        : 'trade';

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: requestedAppId,
      redirect_uri: redirectUri,
      scope: requestedScope,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    res.json({
      flow: 'pkce',
      url: `https://auth.deriv.com/oauth2/auth?${params.toString()}`,
      appId: requestedAppId,
      redirectUri,
    });
  });

  // Server-side proxy for Deriv Options API accounts list (supports pat_ and ory_at_ tokens without CORS issues)
  app.post('/api/deriv/options/accounts', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const appId =
      typeof req.body?.appId === 'string' && req.body.appId.trim()
        ? req.body.appId.trim()
        : DEFAULT_DERIV_APP_ID;

    if (!bearer) {
      res.status(400).json({ error: 'Missing Authorization Bearer token.' });
      return;
    }

    try {
      const result = await fetchDerivOptionsAccounts(bearer, appId);
      res.status(result.status).json(result.data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach api.derivws.com.',
      });
    }
  });

  // Server-side proxy to generate a short-lived WebSocket OTP for a specific Deriv Options account
  app.post('/api/deriv/options/otp', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : '';
    const appId =
      typeof req.body?.appId === 'string' && req.body.appId.trim()
        ? req.body.appId.trim()
        : DEFAULT_DERIV_APP_ID;

    if (!bearer || !accountId) {
      res.status(400).json({ error: 'Missing Bearer token or accountId.' });
      return;
    }

    try {
      const response = await fetch(
        `https://api.derivws.com/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Deriv-App-ID': appId,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        }
      );
      const text = await response.text();
      let data: unknown = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
      res.status(response.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate Deriv WebSocket OTP.',
      });
    }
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

  // Shared server-side Deriv public tick hub (SSE fallback if browser blocks direct WSS)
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
    // Replay cached history snapshots immediately for instant UI load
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

  // Unified OAuth callback handler supporting:
  // 1) New Deriv OAuth 2.0 + PKCE (?code=...&state=...)
  // 2) Legacy Deriv OAuth (?acct1=...&token1=...&cur1=...)
  // 3) Hash fragment tokens (#acct1=...&token1=...)
  const handleDerivCallback: express.RequestHandler = async (req, res) => {
    const legacyAccounts: Array<{ loginid: string; token: string; currency: string }> = [];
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
    let exchangedAppId: string = DEFAULT_DERIV_APP_ID;

    // Perform PKCE token exchange if Deriv returned ?code=...
    if (oauthCode && !oauthError) {
      const entry = state ? pkceStore.get(state) : undefined;
      if (state) pkceStore.delete(state);

      if (!entry) {
        oauthError = 'OAuth session expired or state mismatch. Please click Sign in via Deriv again.';
      } else {
        exchangedAppId = entry.clientId;
        try {
          const body = new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: entry.clientId,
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
              `Deriv token exchange failed (HTTP ${tokenResp.status}).`;
          }
        } catch (err) {
          oauthError =
            err instanceof Error ? err.message : 'Failed to exchange Deriv authorization code.';
        }
      }
    }

    const payload = oauthError
      ? { type: 'DERIV_OAUTH_ERROR', error: oauthError }
      : accessToken
      ? { type: 'DERIV_OAUTH_BEARER', accessToken, appId: exchangedAppId }
      : { type: 'DERIV_OAUTH_SUCCESS', accounts: legacyAccounts };

    const safePayload = JSON.stringify(payload).replace(/</g, '\\u003c');

    const titleText = oauthError
      ? 'Authorization Failed'
      : accessToken
      ? 'DeriDesk Connected'
      : legacyAccounts.length > 0
      ? 'Deriv Connected'
      : 'Completing Sign-In';

    const bodyText = oauthError
      ? oauthError
      : accessToken
      ? 'OAuth 2.0 PKCE token received. Returning to NeoTrades...'
      : legacyAccounts.length > 0
      ? `Received ${legacyAccounts.length} Deriv account(s). Returning to NeoTrades...`
      : 'Finalizing authorization and returning to NeoTrades...';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NeoTrades — Deriv Authorization</title>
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
    </style>
  </head>
  <body>
    <div class="box">
      <h1>${titleText.replace(/</g, '&lt;')}</h1>
      <p>${bodyText.replace(/</g, '&lt;')}</p>
    </div>
    <script>
      (function() {
        var payload = ${safePayload};
        if (payload.type === 'DERIV_OAUTH_SUCCESS' && (!payload.accounts || payload.accounts.length === 0) && window.location.hash) {
          var hp = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          var hashAccounts = [];
          for (var i = 1; i <= 20; i++) {
            var a = hp.get('acct' + i);
            var t = hp.get('token' + i);
            var c = hp.get('cur' + i) || 'USD';
            if (a && t) hashAccounts.push({ loginid: a, token: t, currency: c });
          }
          if (hashAccounts.length > 0) {
            payload.accounts = hashAccounts;
          }
        }
        try {
          if (payload.type === 'DERIV_OAUTH_BEARER' && payload.accessToken) {
            localStorage.setItem('neotrades_active_token', payload.accessToken);
          } else if (payload.type === 'DERIV_OAUTH_SUCCESS' && payload.accounts && payload.accounts.length > 0) {
            localStorage.setItem('neotrades_oauth_accounts', JSON.stringify(payload.accounts));
            localStorage.setItem('neotrades_active_token', payload.accounts[0].token);
          }
        } catch (e) {}

        if (window.opener) {
          window.opener.postMessage(payload, '*');
          setTimeout(function() { window.close(); }, ${oauthError ? '2400' : '600'});
        } else {
          window.location.href = '/';
        }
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

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NeoTrades server running on http://localhost:${PORT}`);
  });
}

startServer();
