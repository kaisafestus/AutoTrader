import React from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';
import { TICK_WINDOW_OPTIONS } from '../lib/markets';

interface SettingsPanelProps {
  onOpenConnect: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ onOpenConnect }) => {
  const {
    settings,
    updateSettings,
    wsStatus,
    wsError,
    reconnectWs,
    isAuthorized,
    activeLoginId,
    isVirtual,
    profileSettings,
    disconnectAccount,
    resetPaperBalance,
  } = useDeriv();

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Account & Feed Status */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1A241E]">
          <div>
            <h2 className="text-lg font-black text-white">Account &amp; Market Feed</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Live Feed:{' '}
              <strong
                className={
                  wsStatus === 'connected' ? 'text-[#00C853]' : 'text-[#FACC15]'
                }
              >
                {wsStatus.toUpperCase()}
              </strong>
              {' · '}
              {isAuthorized
                ? `${activeLoginId} (${isVirtual ? 'Demo' : 'Real'})`
                : 'Paper Testing Mode'}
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

        {wsError && <p className="text-xs font-bold text-[#FACC15]">{wsError}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenConnect}
            className="px-4 py-2.5 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md transition-colors"
          >
            {isAuthorized ? `Manage Account (${activeLoginId})` : 'Connect Deriv Account'}
          </button>
          {isAuthorized && (
            <button
              type="button"
              onClick={() => void disconnectAccount()}
              className="px-4 py-2.5 bg-[#1F1010] hover:bg-[#2C1515] border border-[#442222] text-[#FCA5A5] text-xs font-black rounded-md"
            >
              Sign Out
            </button>
          )}
        </div>
      </section>

      {/* Bot Risk Management Defaults */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="pb-4 border-b border-[#1A241E]">
          <h2 className="text-lg font-black text-white">Default Risk &amp; Bot Parameters</h2>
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
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-400 mb-1.5">Digit Analysis Window</label>
            <select
              value={settings.tickWindow}
              onChange={(e) => updateSettings({ tickWindow: Number(e.target.value) })}
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
              className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm font-black text-white focus:outline-none focus:border-[#00C853]"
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
            Connect your Deriv account to view account details.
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
