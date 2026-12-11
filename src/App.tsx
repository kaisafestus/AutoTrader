import React, { useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Binary,
  Bot,
  LayoutDashboard,
  Menu,
  Radar,
  Settings,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { DerivProvider, useDeriv } from './context/DerivContext';
import { DashboardPanel } from './panels/DashboardPanel';
import { EvenOddPanel } from './panels/EvenOddPanel';
import { AutoTraderPanel } from './panels/AutoTraderPanel';
import { AISignalsPanel } from './panels/AISignalsPanel';
import { OverUnderPanel } from './panels/OverUnderPanel';
import { SettingsPanel } from './panels/SettingsPanel';
import { ActivityPanel } from './panels/ActivityPanel';
import { ProfilePanel } from './panels/ProfilePanel';
import { CashierModal } from './components/CashierModal';
import { ConnectModal } from './components/ConnectModal';
import { ActivityDrawer } from './components/ActivityDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';
import type { NavTab, OverUnderMode } from './types/deriv';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'even-odd', label: 'Even / Odd', icon: Binary },
  { id: 'auto-trader', label: 'Auto Trader', icon: Bot },
  { id: 'ai-signals', label: 'AI Signals', icon: Radar },
  { id: 'over-under', label: 'Over / Under', icon: ArrowUpDown },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'profile', label: 'Profile', icon: User },
];

const MOBILE_BAR_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'even-odd', label: 'Even/Odd', icon: Binary },
  { id: 'auto-trader', label: 'Auto', icon: Bot },
  { id: 'over-under', label: 'O/U', icon: ArrowUpDown },
  { id: 'ai-signals', label: 'Signals', icon: Radar },
];

const NeoTradesShell: React.FC = () => {
  const {
    wsStatus,
    isAuthorized,
    isVirtual,
    activeLoginId,
    activeCurrency,
    balance,
    paperBalance,
  } = useDeriv();

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('1HZ10V');
  const [evenOddSide, setEvenOddSide] = useState<'even' | 'odd' | 'switch'>('even');
  const [overUnderMode, setOverUnderMode] = useState<OverUnderMode>('over1');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [cashierOpen, setCashierOpen] = useState(false);
  const [cashierMode, setCashierMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [connectOpen, setConnectOpen] = useState(false);
  const [activityDrawerOpen, setActivityDrawerOpen] = useState(false);

  const handleNavigate = (
    tab: NavTab,
    opts?: { symbol?: string; evenOddSide?: 'even' | 'odd' | 'switch'; overUnderMode?: OverUnderMode }
  ) => {
    if (opts?.symbol) setSelectedSymbol(opts.symbol);
    if (opts?.evenOddSide) setEvenOddSide(opts.evenOddSide);
    if (opts?.overUnderMode) setOverUnderMode(opts.overUnderMode);
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const openCashier = (mode: 'deposit' | 'withdraw') => {
    setCashierMode(mode);
    setCashierOpen(true);
  };

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab)!;
  const shownBalance = isAuthorized ? balance : paperBalance;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#050706] text-white flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-[#070A08] border-r border-[#1A241E] z-30">
        {/* Brand */}
        <div className="h-16 flex items-center px-5 border-b border-[#1A241E]">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-sm bg-[#00C853] text-black font-display font-black text-base flex items-center justify-center">
              N
            </span>
            <span className="font-display font-black text-xl tracking-tight text-white">
              Neo<span className="text-[#00C853]">Trades</span>
            </span>
          </button>
        </div>

        {/* 8 Navigation Items */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#00C853] text-black font-black'
                    : 'text-zinc-300 font-bold hover:bg-[#111914] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Compact Deriv Connection Block */}
        <div className="p-3 border-t border-[#1A241E] space-y-2">
          <div className="px-2 py-1 text-[11px] flex items-center justify-between text-zinc-400 font-mono">
            <span>Deriv Feed</span>
            <span
              className={`font-black ${
                wsStatus === 'connected' ? 'text-[#00C853]' : 'text-[#FACC15]'
              }`}
            >
              {wsStatus === 'connected' ? 'LIVE' : wsStatus.toUpperCase()}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className="w-full py-2.5 px-3 bg-[#0E1511] hover:bg-[#15211A] border border-[#243329] rounded-md text-xs font-black text-white truncate transition-colors"
          >
            {isAuthorized
              ? `${isVirtual ? 'DEMO' : 'REAL'} · ${activeLoginId}`
              : 'Connect Deriv Account'}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Out Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#070A08] border-r border-[#1A241E] flex flex-col z-10">
            <div className="h-14 flex items-center justify-between px-4 border-b border-[#1A241E]">
              <span className="font-display font-black text-lg text-white">
                Neo<span className="text-[#00C853]">Trades</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-zinc-400 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-3 text-sm rounded-md whitespace-nowrap ${
                      active
                        ? 'bg-[#00C853] text-black font-black'
                        : 'text-zinc-300 font-bold hover:bg-[#111914]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#1A241E]">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setConnectOpen(true);
                }}
                className="w-full py-2.5 bg-[#00C853] text-black text-xs font-black rounded-md"
              >
                {isAuthorized ? activeLoginId : 'Connect Deriv'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Single-Row Top Bar */}
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-[#070A08]/95 backdrop-blur-sm border-b border-[#1A241E] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1.5 text-zinc-300 hover:text-white rounded-md"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-xl font-black tracking-tight text-white truncate">
              {activeNavMeta.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {/* Clean unboxed balance readout */}
            <button
              type="button"
              onClick={() => setConnectOpen(true)}
              className="text-right leading-tight whitespace-nowrap shrink-0 hover:opacity-90 py-1"
            >
              <p className="font-mono tabular-nums text-xs sm:text-base font-black text-white">
                {shownBalance.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-[#00C853]">{activeCurrency}</span>
              </p>
              <p className="text-[10px] font-bold text-zinc-400">
                {!isAuthorized ? 'Paper Mode' : isVirtual ? 'Demo' : 'Real'}
              </p>
            </button>

            {/* Deriv-style Activity Drawer Button */}
            <button
              type="button"
              onClick={() => setActivityDrawerOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 sm:px-3.5 py-2 bg-[#0F1612] hover:bg-[#16221B] border border-[#243329] hover:border-[#00C853] text-white text-xs font-black rounded-md transition-colors whitespace-nowrap shrink-0"
              aria-label="Open Activity"
            >
              <Activity className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#00C853]" />
              <span className="hidden sm:inline">Activity</span>
            </button>

            {/* Primary Action Button */}
            <button
              type="button"
              onClick={() => openCashier('deposit')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 sm:px-4 py-2 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Cashier</span>
            </button>
          </div>
        </header>

        {/* Active Panel Content */}
        <main className="flex-1 p-3 sm:p-6 pb-24 lg:pb-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardPanel
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              onNavigate={handleNavigate}
              onOpenCashier={openCashier}
              onOpenConnect={() => setConnectOpen(true)}
            />
          )}
          {activeTab === 'even-odd' && (
            <EvenOddPanel
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              initialSide={evenOddSide}
            />
          )}
          {activeTab === 'auto-trader' && (
            <AutoTraderPanel
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
            />
          )}
          {activeTab === 'ai-signals' && <AISignalsPanel onNavigate={handleNavigate} />}
          {activeTab === 'over-under' && (
            <OverUnderPanel
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              initialMode={overUnderMode}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsPanel onOpenConnect={() => setConnectOpen(true)} />
          )}
          {activeTab === 'activity' && <ActivityPanel />}
          {activeTab === 'profile' && (
            <ProfilePanel
              onOpenConnect={() => setConnectOpen(true)}
              onOpenCashier={openCashier}
            />
          )}
        </main>
      </div>

      {/* Mobile Sticky Bottom Tab Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#070A08]/95 backdrop-blur-md border-t border-[#1A241E] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-6 h-14">
          {MOBILE_BAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-black transition-colors ${
                  active ? 'text-[#00C853]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full px-0.5">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-black transition-colors ${
              activeTab === 'settings' || activeTab === 'activity' || activeTab === 'profile'
                ? 'text-[#00C853]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Modals & Drawers */}
      <ActivityDrawer
        open={activityDrawerOpen}
        onClose={() => setActivityDrawerOpen(false)}
      />
      <CashierModal
        open={cashierOpen}
        initialMode={cashierMode}
        onClose={() => setCashierOpen(false)}
      />
      <ConnectModal open={connectOpen} onClose={() => setConnectOpen(false)} />
      <OfflineIndicator />
    </div>
  );
};

export default function App() {
  return (
    <DerivProvider>
      <NeoTradesShell />
    </DerivProvider>
  );
}
