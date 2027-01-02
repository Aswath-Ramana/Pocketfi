import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  Compass,
  FileUp,
  Flame,
  GraduationCap,
  LayoutDashboard,
  MessageSquareText,
  PieChart,
  Plus,
  Receipt,
  Search,
  Settings,
  Shield,
  Sparkles,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { DataViewMode, RoutePath } from '../types';

export function ToastViewport() {
  const { toasts, dismissToast } = usePocketFi();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-3 shadow-lg"
        >
          <div className="min-w-0">
            <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{t.title}</div>
            {t.detail && <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">{t.detail}</div>}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

interface CommandItem {
  id: string;
  label: string;
  group: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    navigate,
    setDataViewMode,
    setGlobalModal,
    setTheme,
    state,
  } = usePocketFi();
  const [query, setQuery] = useState('');

  const items = useMemo<CommandItem[]>(() => {
    const close = (fn: () => void) => () => {
      setCommandOpen(false);
      setQuery('');
      fn();
    };
    const base: CommandItem[] = [
      { id: 'n_ov', label: 'Overview', group: 'Navigate', hint: '/app/overview', icon: LayoutDashboard, action: close(() => navigate('/app/overview')) },
      { id: 'n_tx', label: 'Transactions / Ledger', group: 'Navigate', hint: '/app/ledger', icon: Receipt, action: close(() => navigate('/app/ledger')) },
      { id: 'n_bg', label: 'Budget & Envelopes', group: 'Navigate', hint: '/app/budget', icon: Wallet, action: close(() => navigate('/app/budget')) },
      { id: 'n_pf', label: 'Portfolio (Assets & Liabilities)', group: 'Navigate', hint: '/app/assets', icon: PieChart, action: close(() => navigate('/app/assets', 'accounts')) },
      { id: 'n_gl', label: 'Goals', group: 'Navigate', hint: '/app/goals', icon: Target, action: close(() => navigate('/app/goals')) },
      { id: 'n_fi', label: 'FIRE Planner (Monte Carlo)', group: 'Navigate', hint: '/app/fire', icon: Flame, action: close(() => navigate('/app/fire')) },
      { id: 'n_ar', label: 'Arthur AI Assistant', group: 'Navigate', hint: '/app/arthur', icon: Sparkles, action: close(() => navigate('/app/arthur')) },
      { id: 'n_im', label: 'Statement Import Wizard', group: 'Navigate', hint: '/app/import', icon: FileUp, action: close(() => navigate('/app/import')) },
      { id: 'n_ca', label: 'Financial Calculators (10)', group: 'Navigate', hint: '/app/calculators', icon: Calculator, action: close(() => navigate('/app/calculators')) },
      { id: 'n_le', label: 'Learning Academy', group: 'Navigate', hint: '/app/learning', icon: GraduationCap, action: close(() => navigate('/app/learning')) },
      { id: 'n_st', label: 'Settings', group: 'Navigate', hint: '/app/settings', icon: Settings, action: close(() => navigate('/app/settings')) },
      { id: 'a_tx', label: 'Add Transaction', group: 'Actions', icon: Plus, action: close(() => setGlobalModal('add_tx')) },
      { id: 'a_sms', label: 'Parse Bank / UPI SMS', group: 'Actions', icon: MessageSquareText, action: close(() => setGlobalModal('sms_parser')) },
      {
        id: 'a_theme',
        label: state.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        group: 'Actions',
        icon: Compass,
        action: close(() => setTheme(state.theme === 'dark' ? 'light' : 'dark')),
      },
      ...(import.meta.env.DEV
        ? [
            { id: 'v_ready', label: 'Preview State: Normal (Ready)', group: 'Preview Views', icon: CheckCircle2, action: close(() => setDataViewMode('ready' as DataViewMode)) },
            { id: 'v_load', label: 'Preview State: Loading Skeleton', group: 'Preview Views', icon: ArrowRight, action: close(() => setDataViewMode('loading' as DataViewMode)) },
            { id: 'v_empty', label: 'Preview State: Empty State', group: 'Preview Views', icon: ArrowRight, action: close(() => setDataViewMode('empty' as DataViewMode)) },
            { id: 'v_err', label: 'Preview State: Error State', group: 'Preview Views', icon: ArrowRight, action: close(() => setDataViewMode('error' as DataViewMode)) },
            { id: 'p_bs', label: 'Billing Result: Success', group: 'Auth & Billing', hint: '/app/billing/success', icon: CheckCircle2, action: close(() => navigate('/app/billing/success' as RoutePath)) },
            { id: 'p_bf', label: 'Billing Result: Failure', group: 'Auth & Billing', hint: '/app/billing/failure', icon: ArrowRight, action: close(() => navigate('/app/billing/failure' as RoutePath)) },
            { id: 'p_bp', label: 'Billing Result: Pending', group: 'Auth & Billing', hint: '/app/billing/pending', icon: ArrowRight, action: close(() => navigate('/app/billing/pending' as RoutePath)) },
          ]
        : []),
      { id: 'p_login', label: 'Open Login Screen', group: 'Auth & Billing', hint: '/app/login', icon: Shield, action: close(() => navigate('/app/login' as RoutePath)) },
      { id: 'p_signup', label: 'Open Signup Screen', group: 'Auth & Billing', hint: '/app/signup', icon: Shield, action: close(() => navigate('/app/signup' as RoutePath)) },
      { id: 'p_onb', label: 'Open Onboarding Wizard', group: 'Auth & Billing', hint: '/app/onboarding', icon: Compass, action: close(() => navigate('/app/onboarding' as RoutePath)) },
    ];
    if (state.profile.role === 'admin') {
      base.push({ id: 'n_ad', label: 'Admin Dashboard', group: 'Navigate', hint: '/app/admin', icon: Shield, action: close(() => navigate('/app/admin')) });
    }
    return base;
  }, [navigate, setCommandOpen, setDataViewMode, setGlobalModal, setTheme, state.profile.role, state.theme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q) || (i.hint ?? '').toLowerCase().includes(q)
    );
  }, [items, query]);

  if (!commandOpen) return null;

  const groups = Array.from(new Set(filtered.map((i) => i.group)));

  return (
    <div
      className="fixed inset-0 z-[55] flex items-start justify-center bg-black/50 backdrop-blur-[2px] pt-[12vh] px-4"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
          <Search className="h-4 w-4 text-zinc-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page, run an action, or preview a view state..."
            className="w-full bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandOpen(false)}
            className="text-xs font-mono text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
          >
            Esc
          </button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">No matching commands.</div>
          ) : (
            groups.map((group) => (
              <div key={group} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">{group}</div>
                {filtered
                  .filter((i) => i.group === group)
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.action}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 text-zinc-400 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.hint && (
                          <span className="text-xs font-mono text-zinc-400 shrink-0 hidden sm:inline">
                            {item.hint}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function QuickAddSheet() {
  const { quickAddOpen, setQuickAddOpen, setGlobalModal, navigate } = usePocketFi();
  if (!quickAddOpen) return null;

  const actions = [
    { label: 'Add Transaction', detail: 'Expense, income, or transfer', icon: Receipt, onClick: () => setGlobalModal('add_tx') },
    { label: 'Parse Bank SMS', detail: 'Paste UPI / card alert', icon: MessageSquareText, onClick: () => setGlobalModal('sms_parser') },
    { label: 'Import Statement CSV', detail: '7-step bulk wizard', icon: FileUp, onClick: () => navigate('/app/import') },
    { label: 'Ask Arthur AI', detail: 'Get proposal review cards', icon: Sparkles, onClick: () => navigate('/app/arthur') },
    { label: 'Add Asset / Holding', detail: 'Equity, MF, FD, gold, EPF', icon: PieChart, onClick: () => navigate('/app/assets', 'assets') },
    { label: 'Add Goal', detail: 'Target & monthly SIP', icon: Target, onClick: () => navigate('/app/goals') },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={() => setQuickAddOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-t-2xl border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 pb-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mb-4" />
        <div className="flex items-center justify-between mb-3 px-1">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Quick Actions</h3>
          <button
            type="button"
            onClick={() => setQuickAddOpen(false)}
            className="text-zinc-500 p-1 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {actions.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  setQuickAddOpen(false);
                  a.onClick();
                }}
                className="flex items-center gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-left cursor-pointer min-h-[52px]"
              >
                <div className="h-9 w-9 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-300 shrink-0">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{a.label}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">{a.detail}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
