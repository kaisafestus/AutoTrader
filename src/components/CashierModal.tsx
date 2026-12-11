import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ExternalLink, RefreshCw, X } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';

interface CashierModalProps {
  open: boolean;
  initialMode: 'deposit' | 'withdraw';
  onClose: () => void;
}

export const CashierModal: React.FC<CashierModalProps> = ({ open, initialMode, onClose }) => {
  const {
    isAuthorized,
    isVirtual,
    activeLoginId,
    activeCurrency,
    balance,
    paperBalance,
    profileSettings,
    mpesaRates,
    cashierHistory,
    addCashierRecord,
    topUpVirtualAccount,
    requestWithdrawalVerificationEmail,
    submitPaymentAgentWithdraw,
    paymentAgents,
  } = useDeriv();

  const [mode, setMode] = useState<'deposit' | 'withdraw'>(initialMode);
  const [amountUsd, setAmountUsd] = useState<string>('10');
  const [mpesaPhone, setMpesaPhone] = useState<string>('2547');
  const [agentLoginId, setAgentLoginId] = useState<string>('');
  const [verificationCode, setVerificationCode] = useState<string>('');
  const [emailInput, setEmailInput] = useState<string>(profileSettings?.email || '');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    setMode(initialMode);
    setStatusMsg(null);
  }, [initialMode, open]);

  React.useEffect(() => {
    if (profileSettings?.email && !emailInput) {
      setEmailInput(profileSettings.email);
    }
  }, [profileSettings?.email, emailInput]);

  if (!open) return null;

  const usdNum = Math.max(0, Number.parseFloat(amountUsd) || 0);
  const kesEstimate =
    mode === 'deposit'
      ? Math.round(usdNum * mpesaRates.depositRate)
      : Math.round(usdNum * mpesaRates.withdrawRate);

  const handleDemoTopUp = async () => {
    setBusy(true);
    setStatusMsg(null);
    const res = await topUpVirtualAccount();
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(false);
  };

  const handleMpesaDepositLaunch = () => {
    if (usdNum < mpesaRates.minUsd) {
      setStatusMsg({ ok: false, text: `Minimum deposit is $${mpesaRates.minUsd} USD.` });
      return;
    }
    addCashierRecord({
      type: 'deposit',
      method: 'M-PesaFX',
      amountUsd: usdNum,
      amountKes: kesEstimate,
      phone: mpesaPhone.trim(),
      accountId: activeLoginId || 'CR-UNLINKED',
      status: 'initiated',
      note: `Opened M-PesaFX portal · Est. KES ${kesEstimate.toLocaleString()} @ ${mpesaRates.depositRate}`,
    });
    setStatusMsg({
      ok: true,
      text: `Deposit intent logged for $${usdNum.toFixed(2)} USD (≈ KES ${kesEstimate.toLocaleString()}). Complete the M-Pesa STK Push securely on M-PesaFX.`,
    });
  };

  const handleSendVerifyEmail = async () => {
    if (!emailInput.trim()) {
      setStatusMsg({ ok: false, text: 'Enter the email address registered on your Deriv account.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const res = await requestWithdrawalVerificationEmail(emailInput);
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(false);
  };

  const handlePaymentAgentWithdraw = async () => {
    if (usdNum < 1) {
      setStatusMsg({ ok: false, text: 'Enter a valid withdrawal amount in USD.' });
      return;
    }
    if (!agentLoginId.trim() || !verificationCode.trim()) {
      setStatusMsg({
        ok: false,
        text: 'Select or enter the Payment Agent CR ID and the email verification code from Deriv.',
      });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const res = await submitPaymentAgentWithdraw({
      agentLoginId,
      amount: usdNum,
      verificationCode,
      description: `M-Pesa ${mpesaPhone}`,
    });
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="NeoTrades Cashier"
    >
      <div className="bg-[#0B100D] border border-[#243329] rounded-lg w-full max-w-2xl max-h-[92dvh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#1A241E]">
          <div>
            <h2 className="text-lg font-black text-white tracking-tight">Wallet & Cashier</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {isAuthorized
                ? `${activeLoginId} · ${isVirtual ? 'Deriv Demo' : 'Deriv Real'} · ${balance.toFixed(2)} ${activeCurrency}`
                : `Paper Mode · $${paperBalance.toFixed(2)} USD`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-[#141D17]"
            aria-label="Close cashier"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="p-5 space-y-5">
          <div className="grid grid-cols-2 gap-2 bg-[#050706] p-1 border border-[#1E2A22] rounded-md">
            <button
              type="button"
              onClick={() => {
                setMode('deposit');
                setStatusMsg(null);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 text-sm font-black rounded-sm transition-colors ${
                mode === 'deposit'
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              Deposit
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('withdraw');
                setStatusMsg(null);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 text-sm font-black rounded-sm transition-colors ${
                mode === 'withdraw'
                  ? 'bg-[#00C853] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              Withdraw
            </button>
          </div>

          {/* Exchange rate bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-300 bg-[#050706] border border-[#1A241E] rounded-md px-3.5 py-2.5">
            <span>
              M-PesaFX Deposit: <strong className="text-[#00C853]">KES {mpesaRates.depositRate}/USD</strong>
            </span>
            <span>
              Withdraw: <strong className="text-white">KES {mpesaRates.withdrawRate}/USD</strong>
            </span>
            <span className="text-zinc-500">
              {mpesaRates.source === 'live-fx' ? 'Live FX ref' : 'Indicative ref'}
            </span>
          </div>

          {/* Demo Top-Up Shortcut */}
          {(!isAuthorized || isVirtual) && mode === 'deposit' && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0F1B14] border border-[#1F3A2A] rounded-md p-4">
              <div>
                <p className="text-sm font-black text-white">
                  {isAuthorized ? 'Reset Deriv Demo Balance' : 'Reset Paper Testing Balance'}
                </p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {isAuthorized
                    ? 'Calls Deriv topup_virtual to restore your VRTC balance to $10,000 (available when under $1,000).'
                    : 'Instantly restores your local paper simulation wallet to $10,000.00 USD.'}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleDemoTopUp}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                Top Up $10,000
              </button>
            </div>
          )}

          {/* M-PesaFX Deposit Form */}
          {mode === 'deposit' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Deposit Amount (USD)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    step="1"
                    value={amountUsd}
                    onChange={(e) => setAmountUsd(e.target.value)}
                    className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2.5 font-mono text-base font-black text-white focus:outline-none focus:border-[#00C853]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    M-Pesa Phone (254...)
                  </label>
                  <input
                    type="tel"
                    placeholder="254712345678"
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2.5 font-mono text-base font-bold text-white focus:outline-none focus:border-[#00C853]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-sm bg-[#050706] border border-[#1E2A22] rounded-md px-4 py-3">
                <span className="text-zinc-400 font-semibold">Estimated M-Pesa Charge</span>
                <span className="font-mono tabular-nums text-lg font-black text-[#00C853]">
                  KES {kesEstimate.toLocaleString()}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href="https://mpesafx.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleMpesaDepositLaunch}
                  className="inline-flex items-center justify-center gap-2 flex-1 min-w-[200px] px-4 py-3 bg-[#00C853] hover:bg-[#16A34A] text-black text-sm font-black rounded-md transition-colors"
                >
                  Continue to M-PesaFX Deposit
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://app.deriv.com/cashier/deposit"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#111914] hover:bg-[#19241D] border border-[#26352B] text-white text-sm font-bold rounded-md transition-colors"
                >
                  Deriv Cashier
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <p className="text-xs text-zinc-500">
                M-PesaFX is an independent payment agent bridging M-Pesa and Deriv. STK Push authentication is completed directly on mpesafx.com to protect your M-Pesa PIN.
              </p>
            </div>
          ) : (
            /* Withdraw Form (Real Deriv Payment Agent API + M-PesaFX Portal) */
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Withdraw Amount (USD)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    step="1"
                    value={amountUsd}
                    onChange={(e) => setAmountUsd(e.target.value)}
                    className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2.5 font-mono text-base font-black text-white focus:outline-none focus:border-[#00C853]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Recipient M-Pesa Phone
                  </label>
                  <input
                    type="tel"
                    placeholder="254712345678"
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    className="w-full bg-[#050706] border border-[#243329] rounded-md px-3 py-2.5 font-mono text-base font-bold text-white focus:outline-none focus:border-[#00C853]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-sm bg-[#050706] border border-[#1E2A22] rounded-md px-4 py-3">
                <span className="text-zinc-400 font-semibold">Estimated M-Pesa Payout</span>
                <span className="font-mono tabular-nums text-lg font-black text-[#00C853]">
                  KES {kesEstimate.toLocaleString()}
                </span>
              </div>

              {/* Direct Deriv Payment Agent Withdraw (requires Real account + email verification code) */}
              <div className="border-t border-[#1A241E] pt-4 space-y-3">
                <p className="text-xs font-black text-zinc-300">
                  Direct Deriv Payment Agent Withdrawal (Real Account)
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    placeholder="Your Deriv account email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="flex-1 min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 text-base sm:text-sm text-white focus:outline-none focus:border-[#00C853]"
                  />
                  <button
                    type="button"
                    disabled={busy || !isAuthorized}
                    onClick={handleSendVerifyEmail}
                    className="min-h-[42px] sm:min-h-0 px-3.5 py-2 bg-[#141E17] border border-[#2A3C30] hover:border-[#00C853] text-xs font-black text-white rounded-md whitespace-nowrap disabled:opacity-40"
                  >
                    Send Code
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-400 mb-1">
                      Payment Agent CR ID
                    </label>
                    {paymentAgents.length > 0 ? (
                      <select
                        value={agentLoginId}
                        onChange={(e) => setAgentLoginId(e.target.value)}
                        className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 text-base sm:text-sm text-white focus:outline-none focus:border-[#00C853]"
                      >
                        <option value="">Select verified agent...</option>
                        {paymentAgents.map((pa) => (
                          <option key={pa.paymentagent_loginid} value={pa.paymentagent_loginid}>
                            {pa.name} ({pa.paymentagent_loginid})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        placeholder="e.g. CR1234567"
                        value={agentLoginId}
                        onChange={(e) => setAgentLoginId(e.target.value)}
                        className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm text-white focus:outline-none focus:border-[#00C853]"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-400 mb-1">
                      Email Verification Code
                    </label>
                    <input
                      type="text"
                      placeholder="Paste code from Deriv email"
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-0 bg-[#050706] border border-[#243329] rounded-md px-3 py-2 font-mono text-base sm:text-sm text-white focus:outline-none focus:border-[#00C853]"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={busy || !isAuthorized || isVirtual}
                    onClick={handlePaymentAgentWithdraw}
                    className="w-full sm:w-auto px-4 py-2.5 bg-[#00C853] hover:bg-[#16A34A] text-black text-sm font-black rounded-md disabled:opacity-40"
                  >
                    Submit Agent Withdrawal
                  </button>
                  <a
                    href="https://mpesafx.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111914] hover:bg-[#19241D] border border-[#26352B] text-white text-sm font-bold rounded-md"
                  >
                    Open M-PesaFX Portal
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href="https://app.deriv.com/cashier/withdrawal"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111914] hover:bg-[#19241D] border border-[#26352B] text-white text-sm font-bold rounded-md"
                  >
                    Deriv Cashier
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          )}

          {statusMsg && (
            <div
              className={`text-xs font-bold px-3.5 py-2.5 rounded-md border ${
                statusMsg.ok
                  ? 'bg-[#0D1E13] border-[#00C853]/50 text-[#4ADE80]'
                  : 'bg-[#1F1010] border-[#EF4444]/50 text-[#FCA5A5]'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {/* Recent Cashier History */}
          {cashierHistory.length > 0 && (
            <div className="border-t border-[#1A241E] pt-4">
              <p className="text-xs font-black text-zinc-400 mb-2">Recent Cashier Actions</p>
              <div className="divide-y divide-[#17201A] border border-[#1A241E] rounded-md overflow-hidden">
                {cashierHistory.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 bg-[#050706] text-xs"
                  >
                    <div>
                      <span className="font-black text-white">
                        {item.type === 'deposit' ? 'Deposit' : 'Withdraw'} · {item.method}
                      </span>
                      <p className="text-zinc-500">{item.note}</p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`font-black ${
                          item.type === 'deposit' ? 'text-[#00C853]' : 'text-white'
                        }`}
                      >
                        {item.type === 'deposit' ? '+' : '-'}${item.amountUsd.toFixed(2)}
                      </span>
                      <p className="text-[10px] text-zinc-500">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
