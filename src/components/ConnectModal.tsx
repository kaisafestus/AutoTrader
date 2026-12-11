import React from 'react';
import { ArrowRight, ShieldCheck, X } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';

interface ConnectModalProps {
  open: boolean;
  onClose: () => void;
}

export const ConnectModal: React.FC<ConnectModalProps> = ({ open, onClose }) => {
  const {
    isAuthorized,
    isAuthorizing,
    authError,
    activeLoginId,
    activeCurrency,
    isVirtual,
    accountList,
    switchAccount,
    openOAuthLogin,
    disconnectAccount,
  } = useDeriv();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Deriv Account"
    >
      <div className="bg-[#0B100D] border border-[#243329] rounded-lg w-full max-w-md max-h-[92dvh] overflow-y-auto">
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
          {isAuthorized ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-[#0F1B14] border border-[#00C853]/40 rounded-md p-3.5">
                <div>
                  <p className="text-sm font-black text-white font-mono">
                    {activeLoginId} · {activeCurrency}
                  </p>
                  <p className="text-xs text-[#4ADE80] font-semibold mt-0.5">
                    Connected · {isVirtual ? 'Demo Account' : 'Real Account'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void disconnectAccount()}
                  className="px-3 py-1.5 bg-[#1D1111] border border-[#442222] text-xs font-black text-[#FCA5A5] rounded-md hover:bg-[#2A1515]"
                >
                  Disconnect
                </button>
              </div>

              {accountList.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-400">Switch Linked Account</p>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {accountList.map((acct) => {
                      const active = acct.loginid === activeLoginId;
                      return (
                        <button
                          key={acct.loginid}
                          type="button"
                          disabled={active || isAuthorizing}
                          onClick={async () => {
                            const ok = await switchAccount(acct.loginid);
                            if (ok) onClose();
                          }}
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-md border text-xs font-mono transition-colors ${
                            active
                              ? 'bg-[#081A10] border-[#00C853] text-[#4ADE80] font-black'
                              : 'bg-[#050706] border-[#1E2A22] text-zinc-200 hover:border-[#00C853]'
                          }`}
                        >
                          <span>
                            {acct.is_virtual ? 'DEMO' : 'REAL'} · {acct.loginid}
                          </span>
                          <span className="font-bold">{acct.currency}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={openOAuthLogin}
                className="w-full py-2.5 bg-[#121D16] hover:bg-[#192A20] border border-[#24362A] text-white text-xs font-black rounded-md transition-colors"
              >
                Switch / Re-authorize on Deriv
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-[#050706] border border-[#1A241E] rounded-md p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#00C853] shrink-0 mt-0.5" />
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Sign in directly on Deriv to authorize trading access. Once approved, you will be redirected straight back into your account.
                </p>
              </div>

              <button
                type="button"
                disabled={isAuthorizing}
                onClick={openOAuthLogin}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3.5 bg-[#00C853] hover:bg-[#16A34A] text-black text-sm font-black rounded-md transition-colors disabled:opacity-50"
              >
                {isAuthorizing ? 'Connecting...' : 'Continue to Deriv'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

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
