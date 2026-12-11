import React from 'react';
import { ArrowDownLeft, ArrowUpRight, ExternalLink, Link2, ShieldCheck, User } from 'lucide-react';
import { useDeriv } from '../context/DerivContext';

interface ProfilePanelProps {
  onOpenConnect: () => void;
  onOpenCashier: (mode: 'deposit' | 'withdraw') => void;
}

export const ProfilePanel: React.FC<ProfilePanelProps> = ({
  onOpenConnect,
  onOpenCashier,
}) => {
  const {
    isAuthorized,
    activeLoginId,
    activeCurrency,
    isVirtual,
    balance,
    accountList,
    switchAccount,
    profileSettings,
    accountStatus,
    disconnectAccount,
  } = useDeriv();

  if (!isAuthorized) {
    return (
      <div className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-8 sm:p-12 max-w-2xl text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-lg bg-[#0F2417] border border-[#1F4A2F] flex items-center justify-center">
          <User className="w-7 h-7 text-[#00C853]" />
        </div>
        <h2 className="text-2xl font-black text-white">Deriv Profile Not Connected</h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          Continue to Deriv to authorize your account and view your live identity, linked Real/Demo accounts, and verification status.
        </p>
        <button
          type="button"
          onClick={onOpenConnect}
          className="inline-flex items-center gap-2 px-6 py-3 bg-[#00C853] hover:bg-[#16A34A] text-black text-sm font-black rounded-md"
        >
          <Link2 className="w-4 h-4" />
          Connect Deriv Account
        </button>
      </div>
    );
  }

  const fullName =
    [profileSettings?.first_name, profileSettings?.last_name].filter(Boolean).join(' ') ||
    activeLoginId ||
    'Deriv Trader';

  const dob = profileSettings?.date_of_birth
    ? new Date(profileSettings.date_of_birth * 1000).toLocaleDateString()
    : '—';

  const idStatus = accountStatus?.authentication?.identity?.status || 'none';
  const docStatus = accountStatus?.authentication?.document?.status || 'none';

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header Profile Card */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 sm:gap-5">
        <div className="flex items-center gap-3.5 sm:gap-4">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg bg-[#00C853] text-black font-display font-black text-xl sm:text-2xl flex items-center justify-center shrink-0">
            {fullName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-black text-white truncate">{fullName}</h2>
            <p className="text-xs font-mono text-zinc-400 mt-0.5 break-all">
              {activeLoginId} · {isVirtual ? 'Deriv Demo Account' : 'Deriv Real Account'} ·{' '}
              <span className="text-[#00C853] font-black">
                {balance.toFixed(2)} {activeCurrency}
              </span>
            </p>
            <p className="text-xs text-zinc-500 mt-0.5 truncate">{profileSettings?.email || 'Email hidden'}</p>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenCashier('deposit')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            Deposit
          </button>
          <button
            type="button"
            onClick={() => onOpenCashier('withdraw')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#121D16] hover:bg-[#192A20] border border-[#24362A] text-white text-xs font-black rounded-md"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            Withdraw
          </button>
          <button
            type="button"
            onClick={disconnectAccount}
            className="px-3.5 py-2 bg-[#1F1010] border border-[#442222] text-xs font-black text-[#FCA5A5] rounded-md"
          >
            Log Out
          </button>
        </div>
      </section>

      {/* Personal Details from Deriv get_settings */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#1A241E]">
          <h3 className="text-base font-black text-white">Personal Details</h3>
          <a
            href="https://app.deriv.com/account/personal-details"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-black text-[#00C853] hover:underline"
          >
            Edit on Deriv
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {[
            ['Full Name', fullName],
            ['Email Address', profileSettings?.email || '—'],
            ['Phone', profileSettings?.phone || '—'],
            ['Date of Birth', dob],
            ['Country of Residence', profileSettings?.country || '—'],
            ['Citizenship', profileSettings?.citizen || profileSettings?.country_code?.toUpperCase() || '—'],
            ['Address', profileSettings?.address_line_1 || '—'],
            ['City', profileSettings?.address_city || '—'],
            ['Account Purpose', profileSettings?.account_opening_reason || '—'],
          ].map(([label, val]) => (
            <div key={label} className="bg-[#050706] border border-[#1A241E] rounded-md p-3">
              <dt className="text-zinc-500 font-bold">{label}</dt>
              <dd className="text-white font-bold mt-1 break-words">{val}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Verification & Security Status */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#1A241E]">
          <h3 className="text-base font-black text-white inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#00C853]" />
            Verification Status
          </h3>
          <a
            href="https://app.deriv.com/account/proof-of-identity"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-black text-[#00C853] hover:underline"
          >
            Verify on Deriv
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-4 flex items-center justify-between">
            <span className="font-bold text-zinc-300">Proof of Identity (POI)</span>
            <span
              className={`font-mono font-black uppercase ${
                idStatus === 'verified' ? 'text-[#00C853]' : 'text-[#FACC15]'
              }`}
            >
              {idStatus}
            </span>
          </div>
          <div className="bg-[#050706] border border-[#1A241E] rounded-md p-4 flex items-center justify-between">
            <span className="font-bold text-zinc-300">Proof of Address (POA)</span>
            <span
              className={`font-mono font-black uppercase ${
                docStatus === 'verified' ? 'text-[#00C853]' : 'text-[#FACC15]'
              }`}
            >
              {docStatus}
            </span>
          </div>
        </div>
      </section>

      {/* Linked Deriv Accounts */}
      <section className="bg-[#0B100D] border border-[#1E2A22] rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1A241E]">
          <h3 className="text-base font-black text-white">Linked Deriv Accounts ({accountList.length})</h3>
        </div>
        <div className="divide-y divide-[#17201A]">
          {accountList.map((acct) => {
            const isCurrent = acct.loginid === activeLoginId;
            return (
              <div
                key={acct.loginid}
                className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 text-xs"
              >
                <div>
                  <p className="font-mono font-black text-white">
                    {acct.loginid} · {acct.currency}
                  </p>
                  <p className="text-zinc-500 mt-0.5">
                    {acct.is_virtual ? 'Demo (Virtual)' : 'Real'} ·{' '}
                    {acct.landing_company_name || 'Deriv'}
                  </p>
                </div>
                {isCurrent ? (
                  <span className="font-mono font-black text-[#00C853]">ACTIVE</span>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await switchAccount(acct.loginid);
                      if (!ok) onOpenConnect();
                    }}
                    className="px-3 py-1.5 bg-[#121D16] hover:bg-[#00C853] hover:text-black border border-[#24362A] text-white font-black rounded-md transition-colors"
                  >
                    Switch
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
