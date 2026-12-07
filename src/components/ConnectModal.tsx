import React, { useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, X } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';

interface ConnectModalProps {
  open: boolean;
  onClose: () => void;
}

export const ConnectModal: React.FC<ConnectModalProps> = ({ open, onClose }) => {
  const {
    settings,
    updateSettings,
    serverConfig,
    isAuthorized,
    isAuthorizing,
    authError,
    activeLoginId,
    isVirtual,
    authorizeWithToken,
    openOAuthLogin,
    disconnectAccount,
    reconnectWs,
  } = useDeriv();

  const [tokenInput, setTokenInput] = useState('');
  const [appIdInput, setAppIdInput] = useState(settings.appId);
  const [copied, setCopied] = useState<string | null>(null);

  if (!open) return null;

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(key);
    window.setTimeout(() => setCopied(null), 1600);
  };

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    const ok = await authorizeWithToken(tokenInput);
    if (ok) {
      setTokenInput('');
      onClose();
    }
  };

  const handleSaveAppId = () => {
    updateSettings({ appId: appIdInput.trim() || serverConfig.appId });
    reconnectWs();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Deriv Account"
    >
      <div className="bg-[#0B100D] border border-[#243329] rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1A241E]">
          <h2 className="text-lg font-black text-white">Connect Deriv Account</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-[#141D17]"
            aria-label="Close connect modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {isAuthorized && (
            <div className="flex items-center justify-between bg-[#0F1B14] border border-[#00C853]/40 rounded-md p-3.5">
              <div>
                <p className="text-sm font-black text-white">{activeLoginId}</p>
                <p className="text-xs text-[#4ADE80] font-semibold">
                  Authorized · {isVirtual ? 'Demo Account' : 'Real Account'}
                </p>
              </div>
              <button
                type="button"
                onClick={disconnectAccount}
                className="px-3 py-1.5 bg-[#1D1111] border border-[#442222] text-xs font-black text-[#FCA5A5] rounded-md hover:bg-[#2A1515]"
              >
                Disconnect
              </button>
            </div>
          )}

          {/* Option 1: Deriv OAuth Popup */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-white">1. Connect with Deriv OAuth</h3>
              <span className="text-[11px] font-mono text-[#00C853] font-bold">
                {/^\d+$/.test(appIdInput.trim()) ? 'Legacy OAuth' : 'OAuth 2.0 PKCE'}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={appIdInput}
                onChange={(e) => setAppIdInput(e.target.value)}
                placeholder="Deriv App ID"
                className="flex-1 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-xs font-bold text-white focus:outline-none focus:border-[#00C853]"
              />
              <button
                type="button"
                onClick={handleSaveAppId}
                className="px-3 py-2 bg-[#141E17] border border-[#2A3C30] text-xs font-black text-white rounded-md hover:border-[#00C853]"
              >
                Save ID
              </button>
            </div>

            <button
              type="button"
              onClick={openOAuthLogin}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#00C853] hover:bg-[#16A34A] text-black text-sm font-black rounded-md transition-colors"
            >
              Sign in via Deriv ({serverConfig.appName})
              <ExternalLink className="w-4 h-4" />
            </button>

            <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400 font-semibold">Exact Redirect URL</span>
                <button
                  type="button"
                  onClick={() => copyText('hosted', serverConfig.callbackUrl)}
                  className="inline-flex items-center gap-1 text-[#00C853] font-bold hover:underline"
                >
                  {copied === 'hosted' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied === 'hosted' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="font-mono text-[11px] text-zinc-300 break-all">{serverConfig.callbackUrl}</p>
              <p className="text-[11px] text-zinc-500">
                Uses <span className="font-mono">auth.deriv.com/oauth2/auth</span> (PKCE) for alphanumeric App IDs and exchanges the code automatically on <span className="font-mono">/callback</span>.
              </p>
            </div>
          </div>

          {/* Option 2: Direct API Token / PAT */}
          <form onSubmit={handleTokenSubmit} className="space-y-3 border-t border-[#1A241E] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">2. Personal Access Token (pat_ / API)</h3>
              <a
                href="https://developers.deriv.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-bold text-[#00C853] hover:underline inline-flex items-center gap-1"
              >
                Deriv Portal
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <p className="text-xs text-zinc-400">
              Supports new <span className="font-mono text-zinc-200">pat_...</span> Personal Access Tokens (via <span className="font-mono">api.derivws.com</span>) and legacy Deriv API tokens.
            </p>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste Deriv API token..."
                  className="w-full bg-[#050706] border border-[#243329] rounded-md pl-9 pr-3 py-2.5 font-mono text-sm text-white focus:outline-none focus:border-[#00C853]"
                />
              </div>
              <button
                type="submit"
                disabled={isAuthorizing || !tokenInput.trim()}
                className="px-4 py-2.5 bg-white hover:bg-zinc-200 text-black text-sm font-black rounded-md disabled:opacity-40 whitespace-nowrap"
              >
                {isAuthorizing ? 'Linking...' : 'Authorize'}
              </button>
            </div>
          </form>

          {authError && (
            <div className="text-xs font-bold px-3.5 py-2.5 rounded-md bg-[#1F1010] border border-[#EF4444]/50 text-[#FCA5A5]">
              {authError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
