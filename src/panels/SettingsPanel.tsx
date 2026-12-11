import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, RefreshCw, Smartphone } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { TICK_WINDOW_OPTIONS } from '../lib/markets';

interface SettingsPanelProps {
  onOpenConnect: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ onOpenConnect }) => {
  const {
    settings,
    updateSettings,
    serverConfig,
    wsStatus,
    activeWsAppId,
    wsError,
    reconnectWs,
    isAuthorized,
    activeLoginId,
    isVirtual,
    profileSettings,
    disconnectAccount,
    resetPaperBalance,
    registeredApps,
    markupSummary,
  } = useDeriv();

  const [appIdDraft, setAppIdDraft] = useState(settings.appId);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [swActive, setSwActive] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          setSwActive(regs.length > 0 || !!navigator.serviceWorker.controller);
        })
        .catch(() => {});
    }
  }, []);

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleSaveConnection = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({ appId: appIdDraft.trim() || serverConfig.appId });
    reconnectWs();
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleInstallApp = async () => {
    if (isInstallable) {
      const ok = await install();
      setInstallFeedback(
        ok
          ? 'NeoTrades is installing onto your device.'
          : 'Install prompt dismissed — use your browser menu or PWABuilder below.'
      );
      return;
    }
    setInstallFeedback(
      isIOS
        ? 'In Safari, tap Share → Add to Home Screen.'
        : 'Open the Hosted App URL in Android Chrome and tap Menu (⋮) → Install app, or generate a hosted .apk on pwabuilder.com.'
    );
  };

  const isNumericAppId = /^\d+$/.test(settings.appId.trim());
  const hostedAppUrl =
    serverConfig.appUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const assetLinksUrl = hostedAppUrl ? `${hostedAppUrl.replace(/\/$/, '')}/.well-known/assetlinks.json` : '/.well-known/assetlinks.json';

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Mobile App & Hosted APK (Android TWA / WebAPK / iOS) */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1A241E]">
          <div>
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#00C853]" />
              Mobile App &amp; Hosted Android APK
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Run NeoTrades directly on your phone as an installed app or packaged hosted <span className="font-mono text-zinc-200">.apk</span> synced live with this server.
            </p>
          </div>
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallApp}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {isInstallable ? 'Install App Now' : isIOS ? 'iOS Install Guide' : 'Install / Get APK'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
            <p className="text-zinc-500 font-bold">Web Manifest</p>
            <p className="text-[#00C853] font-black mt-1">READY</p>
          </div>
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
            <p className="text-zinc-500 font-bold">Service Worker</p>
            <p className={`font-black mt-1 ${swActive ? 'text-[#00C853]' : 'text-[#FACC15]'}`}>
              {swActive ? 'ACTIVE' : 'REGISTERING'}
            </p>
          </div>
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
            <p className="text-zinc-500 font-bold">Display Mode</p>
            <p className="text-white font-black mt-1">
              {isInstalled ? 'STANDALONE APP' : 'BROWSER'}
            </p>
          </div>
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
            <p className="text-zinc-500 font-bold">TWA Asset Links</p>
            <p className="text-[#00C853] font-black mt-1">ENABLED</p>
          </div>
        </div>

        {installFeedback && (
          <p className="text-xs font-bold text-[#00C853] bg-[#050706] border border-[#1A241E] rounded-md px-3.5 py-2.5">
            {installFeedback}
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#050706] border border-[#1A241E] rounded-md p-4 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-black text-zinc-300">Hosted App URL (for Chrome &amp; PWABuilder)</span>
              <button
                type="button"
                onClick={() => copy('app-url', hostedAppUrl)}
                className="inline-flex items-center gap-1 text-[#00C853] font-bold hover:underline"
              >
                {copiedKey === 'app-url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'app-url' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="font-mono text-[11px] text-zinc-400 break-all">{hostedAppUrl}</p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-black text-zinc-300">Android Digital Asset Links</span>
              <button
                type="button"
                onClick={() => copy('assetlinks', assetLinksUrl)}
                className="inline-flex items-center gap-1 text-[#00C853] font-bold hover:underline"
              >
                {copiedKey === 'assetlinks' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'assetlinks' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="font-mono text-[11px] text-zinc-400 break-all">{assetLinksUrl}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-zinc-300">
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-4 space-y-1.5">
            <p className="font-black text-white">1. Instant Android Install (WebAPK)</p>
            <p className="text-zinc-400 leading-relaxed">
              Open your <strong className="text-zinc-200">Hosted App URL</strong> in Google Chrome on Android and tap{' '}
              <strong className="text-[#00C853]">Install App</strong> (or Chrome menu <strong className="text-white">⋮ → Install app</strong>). Android installs a full-screen launcher icon with no address bar.
            </p>
          </div>
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-black text-white">2. Downloadable Hosted .APK File</p>
              <a
                href="https://www.pwabuilder.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#00C853] font-black hover:underline shrink-0"
              >
                PWABuilder
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Paste your <strong className="text-zinc-200">Hosted App URL</strong> into PWABuilder, click{' '}
              <strong className="text-white">Package for Stores → Android</strong>, and download the signed{' '}
              <strong className="text-[#00C853]">.apk</strong>. Every trade strategy &amp; update stays synced live from your hosted server.
            </p>
          </div>
        </div>
      </section>

      {/* Deriv API & OAuth Connection Settings */}
      <form
        onSubmit={handleSaveConnection}
        className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1A241E]">
          <div>
            <h2 className="text-lg font-black text-white">
              Deriv Connection — {serverConfig.appName}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Feed:{' '}
              <strong
                className={
                  wsStatus === 'connected' ? 'text-[#00C853]' : 'text-[#FACC15]'
                }
              >
                {wsStatus.toUpperCase()}
              </strong>{' '}
              · Active WS App ID: <span className="font-mono text-zinc-200">{activeWsAppId}</span> · Markup:{' '}
              <strong className="text-[#00C853] font-mono">{serverConfig.markupPct}%</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={reconnectWs}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#121D16] hover:bg-[#192A20] border border-[#24362A] text-xs font-black text-white rounded-md"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reconnect Feed
          </button>
        </div>

        <div className="text-xs text-zinc-400 bg-[#050706] border border-[#1A241E] rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span>
            Scopes:{' '}
            <strong className="text-zinc-200">{serverConfig.scopes.join(' · ')}</strong>
          </span>
          {!isNumericAppId && (
            <span className="text-[#FACC15] font-bold">
              Paste your numeric DeriDesk App ID after saving on Deriv to activate 3% markup on live trades.
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-black text-zinc-300 mb-1.5">
              Registered Deriv App ID ({serverConfig.appName})
            </label>
            <input
              type="text"
              value={appIdDraft}
              onChange={(e) => setAppIdDraft(e.target.value)}
              placeholder="e.g. 64123 or 358oHW6rUJU5INrTucH9g"
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2.5 font-mono text-sm font-bold text-white focus:outline-none focus:border-[#00C853]"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Configured: <span className="font-mono">{serverConfig.appId}</span>. Use a numeric App ID so `ws.derivws.com` attributes trades and 3% markup to DeriDesk.
            </p>
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer pt-5">
              <input
                type="checkbox"
                checked={settings.usePublicTickFallback}
                onChange={(e) => updateSettings({ usePublicTickFallback: e.target.checked })}
                className="accent-[#00C853] w-4 h-4 mt-0.5"
              />
              <span className="text-xs text-zinc-300 leading-relaxed">
                <strong className="text-white block">Stable Public Tick Feed Fallback (1089)</strong>
                Keeps real-time Deriv digits streaming if a non-numeric App ID is rejected by `ws.derivws.com`.
              </span>
            </label>
          </div>
        </div>

        {/* Callback URLs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#050706] border border-[#1A241E] rounded-md p-4 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-black text-zinc-300">Active Hosted Redirect URL</span>
              <button
                type="button"
                onClick={() => copy('hosted', serverConfig.callbackUrl)}
                className="inline-flex items-center gap-1 text-[#00C853] font-bold hover:underline"
              >
                {copiedKey === 'hosted' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'hosted' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="font-mono text-[11px] text-zinc-400 break-all">
              {serverConfig.callbackUrl}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-black text-zinc-300">Local Development Callback</span>
              <button
                type="button"
                onClick={() => copy('local', serverConfig.localCallbackUrl)}
                className="inline-flex items-center gap-1 text-[#00C853] font-bold hover:underline"
              >
                {copiedKey === 'local' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'local' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="font-mono text-[11px] text-zinc-400 break-all">
              {serverConfig.localCallbackUrl}
            </p>
          </div>
        </div>

        {wsError && (
          <p className="text-xs font-bold text-[#FACC15]">{wsError}</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md"
          >
            {savedNotice ? 'Saved & Reconnecting' : 'Save Connection Settings'}
          </button>
          <button
            type="button"
            onClick={onOpenConnect}
            className="px-4 py-2.5 bg-[#121D16] hover:bg-[#192A20] border border-[#24362A] text-white text-xs font-black rounded-md"
          >
            {isAuthorized ? `Connected (${activeLoginId})` : 'Authorize Deriv Account'}
          </button>
          {isAuthorized && (
            <button
              type="button"
              onClick={disconnectAccount}
              className="px-4 py-2.5 bg-[#1F1010] hover:bg-[#2C1515] border border-[#442222] text-[#FCA5A5] text-xs font-black rounded-md"
            >
              Sign Out
            </button>
          )}
        </div>
      </form>

      {/* Application Insights & Registered Apps (from Application insights scope) */}
      {isAuthorized && (registeredApps.length > 0 || markupSummary) && (
        <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1A241E]">
            <h2 className="text-lg font-black text-white">Application Insights & Markup</h2>
            {markupSummary && (
              <span className="text-xs font-mono tabular-nums text-[#00C853] font-black">
                {markupSummary.monthLabel}: ${markupSummary.totalAppMarkupUsd.toFixed(2)} USD ({markupSummary.totalTransactions} tx)
              </span>
            )}
          </div>
          {registeredApps.length > 0 && (
            <div className="divide-y divide-[#17201A] border border-[#1A241E] rounded-md overflow-hidden">
              {registeredApps.map((app) => (
                <div
                  key={app.app_id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#050706] text-xs"
                >
                  <div>
                    <p className="font-black text-white">
                      {app.name}{' '}
                      <span className="font-mono text-[#00C853]">#{app.app_id}</span>
                    </p>
                    <p className="text-zinc-500 mt-0.5 font-mono text-[11px] truncate max-w-md">
                      {app.redirect_uri || 'No redirect URI'} · Markup {app.app_markup_percentage ?? 0}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const idStr = String(app.app_id);
                      setAppIdDraft(idStr);
                      updateSettings({ appId: idStr });
                      reconnectWs();
                    }}
                    className="px-3 py-1.5 bg-[#121D16] hover:bg-[#00C853] hover:text-black border border-[#24362A] text-white font-black rounded-md transition-colors"
                  >
                    Use App ID
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Bot Risk Management Defaults */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="pb-4 border-b border-[#1A241E]">
          <h2 className="text-lg font-black text-white">Default Risk & Bot Parameters</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Applied automatically across Even / Odd, Auto Trader, and Over / Under panels.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Default Stake ($)</label>
            <input
              type="number"
              min={0.35}
              step={0.5}
              value={settings.defaultStake}
              onChange={(e) => updateSettings({ defaultStake: Math.max(0.35, Number(e.target.value) || 1) })}
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Default Duration (ticks)</label>
            <input
              type="number"
              min={1}
              max={10}
              value={settings.defaultDuration}
              onChange={(e) =>
                updateSettings({ defaultDuration: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })
              }
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Digit Analysis Window</label>
            <select
              value={settings.tickWindow}
              onChange={(e) => updateSettings({ tickWindow: Number(e.target.value) })}
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            >
              {TICK_WINDOW_OPTIONS.map((w) => (
                <option key={w} value={w}>
                  Last {w} ticks
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Take Profit ($)</label>
            <input
              type="number"
              min={0}
              step={1}
              value={settings.takeProfit}
              onChange={(e) => updateSettings({ takeProfit: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Stop Loss ($)</label>
            <input
              type="number"
              min={0}
              step={1}
              value={settings.stopLoss}
              onChange={(e) => updateSettings({ stopLoss: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Cooldown Ticks After Trade</label>
            <input
              type="number"
              min={0}
              max={10}
              value={settings.cooldownTicks}
              onChange={(e) =>
                updateSettings({ cooldownTicks: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })
              }
              className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#1A241E]">
          <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.soundAlerts}
              onChange={(e) => updateSettings({ soundAlerts: e.target.checked })}
              className="accent-[#00C853] w-4 h-4"
            />
            Play win/loss audio chime when contracts settle
          </label>

          <button
            type="button"
            onClick={resetPaperBalance}
            className="text-xs font-black text-zinc-300 hover:text-[#00C853] underline"
          >
            Reset Paper Wallet ($10,000)
          </button>
        </div>
      </section>

      {/* Deriv Account Settings Snapshot */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#1A241E]">
          <h2 className="text-lg font-black text-white">Deriv Account Preferences</h2>
          <a
            href="https://app.deriv.com/account/personal-details"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-black text-[#00C853] hover:underline"
          >
            Manage on Deriv
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {!isAuthorized ? (
          <p className="text-sm text-zinc-500 pt-4">
            Authorize your Deriv account to load live account preferences (`get_settings`).
          </p>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 text-xs">
            <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
              <dt className="text-zinc-500 font-bold">Active Login ID</dt>
              <dd className="text-white font-mono font-black mt-1">
                {activeLoginId} ({isVirtual ? 'Demo' : 'Real'})
              </dd>
            </div>
            <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
              <dt className="text-zinc-500 font-bold">Email</dt>
              <dd className="text-white font-bold mt-1">{profileSettings?.email || '—'}</dd>
            </div>
            <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
              <dt className="text-zinc-500 font-bold">Country / Residence</dt>
              <dd className="text-white font-bold mt-1">{profileSettings?.country || '—'}</dd>
            </div>
            <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
              <dt className="text-zinc-500 font-bold">Preferred Language</dt>
              <dd className="text-white font-mono font-bold mt-1">
                {profileSettings?.preferred_language || 'EN'}
              </dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
};
