import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Calculator,
  CalendarCheck,
  Check,
  Eye,
  EyeOff,
  FileUp,
  Flame,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PieChart,
  Plus,
  Receipt,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { RoutePath } from '../types';
import { formatDateShort, formatPlanLabel } from '../utils/format';
import {
  DesktopQuickActionsFab,
  MobileArthurWidget,
  OfflineSyncBanner,
} from './GlobalFloatingWidgets';
import { PinLockModal } from './PinLockModal';
import { apiRequest } from '../services/api/client';

interface NavEntry {
  label: string;
  path: RoutePath;
  hash?: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (path: RoutePath, hash: string) => boolean;
}

const SIDEBAR_SECTIONS: { heading: string; items: NavEntry[] }[] = [
  {
    heading: 'Track',
    items: [
      {
        label: 'Overview',
        path: '/app/overview',
        icon: LayoutDashboard,
        match: (p) => p === '/app/overview',
      },
      {
        label: 'Transactions',
        path: '/app/ledger',
        icon: Receipt,
        match: (p) => p === '/app/ledger',
      },
      {
        label: 'Budget',
        path: '/app/budget',
        icon: Wallet,
        match: (p) => p === '/app/budget',
      },
    ],
  },
  {
    heading: 'Grow',
    items: [
      {
        label: 'Portfolio',
        path: '/app/assets',
        hash: 'accounts',
        icon: PieChart,
        match: (p) => p === '/app/assets',
      },
      {
        label: 'Goals',
        path: '/app/goals',
        icon: Target,
        match: (p) => p === '/app/goals' || p === '/app/fire',
      },
    ],
  },
  {
    heading: 'Intelligence',
    items: [
      {
        label: 'Arthur AI',
        path: '/app/arthur',
        icon: Sparkles,
        match: (p) => p === '/app/arthur',
      },
      {
        label: 'Calculators',
        path: '/app/calculators',
        icon: Calculator,
        match: (p) => p === '/app/calculators',
      },
      {
        label: 'Import',
        path: '/app/import',
        icon: FileUp,
        match: (p) => p === '/app/import',
      },
    ],
  },
  {
    heading: 'Workspace',
    items: [
      {
        label: 'Learning',
        path: '/app/learning',
        icon: GraduationCap,
        match: (p) => p === '/app/learning',
      },
      {
        label: 'Help Center',
        path: '/app/help',
        icon: HelpCircle,
        match: (p) => p === '/app/help',
      },
      {
        label: 'Feedback',
        path: '/app/feedback',
        icon: MessageSquare,
        match: (p) => p === '/app/feedback',
      },
      {
        label: 'Settings',
        path: '/app/settings',
        icon: Settings,
        match: (p) => p === '/app/settings',
      },
    ],
  },
];

const PAGE_TITLES: Partial<Record<RoutePath, string>> = {
  '/app/overview': 'Overview',
  '/app/assets': 'Portfolio',
  '/app/ledger': 'Transactions',
  '/app/budget': 'Budget',
  '/app/goals': 'Goals & FIRE Planner',
  '/app/fire': 'FIRE Planner',
  '/app/arthur': 'Arthur AI',
  '/app/import': 'Statement Import',
  '/app/calculators': 'Calculators',
  '/app/learning': 'Learning Academy',
  '/app/settings': 'Settings',
  '/app/feedback': 'Feedback',
  '/app/admin': 'Admin Console',
  '/app/login': 'Sign In',
  '/app/signup': 'Create Account',
  '/app/onboarding': 'Workspace Setup',
  '/app/sso/callback': 'Verifying Sign-In',
  '/app/billing/success': 'Payment Confirmed',
  '/app/billing/failure': 'Payment Failed',
  '/app/billing/pending': 'Payment Pending',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    state,
    route,
    navigate,
    commandOpen,
    setCommandOpen,
    setGlobalModal,
    setQuickAddOpen,
    setTheme,
    togglePrivacyMask,
    markNotificationRead,
    markAllNotificationsRead,
    completeDailyCheckIn,
    setAuthenticated,
    betaAssessment,
    runBetaMigration,
    dismissBetaMigration,
    isDemoPreview,
    setDemoPreview,
    pushToast,
  } = usePocketFi();

  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<'checkin' | 'notif' | 'profile' | null>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pinLocked, setPinLocked] = useState(false);
  const [pinTimeoutMs, setPinTimeoutMs] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem('pf_pin_timeout_ms');
      return raw ? Number(raw) : 300_000;
    } catch {
      return 300_000;
    }
  });

  // Shift+P global balance privacy toggle + PIN config sync
  useEffect(() => {
    const onShiftP = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        togglePrivacyMask();
      }
    };
    window.addEventListener('keydown', onShiftP);
    return () => window.removeEventListener('keydown', onShiftP);
  }, [togglePrivacyMask]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ enabled: boolean }>('/auth/pin/status')
      .then((res) => {
        if (!cancelled) setPinEnabled(Boolean(res?.enabled));
      })
      .catch(() => {});
    const onPinCfg = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean; timeoutMs?: number }>).detail;
      if (typeof detail?.enabled === 'boolean') setPinEnabled(detail.enabled);
      if (typeof detail?.timeoutMs === 'number') setPinTimeoutMs(detail.timeoutMs);
    };
    window.addEventListener('pocketfi:pin-config', onPinCfg);
    return () => {
      cancelled = true;
      window.removeEventListener('pocketfi:pin-config', onPinCfg);
    };
  }, []);

  useEffect(() => {
    if (commandOpen) {
      setOpenMenu(null);
    }
  }, [commandOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMoreOpen(false);
        setCommandOpen(false);
        setQuickAddOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setOpenMenu(null);
        setGlobalModal('add_tx');
      } else if (e.key === '/') {
        e.preventDefault();
        setOpenMenu(null);
        if (route.path === '/app/assets') {
          const el = document.querySelector<HTMLInputElement>('[data-pf-search="portfolio"], input[type="search"]');
          el?.focus();
        } else {
          if (route.path !== '/app/ledger') navigate('/app/ledger');
          setTimeout(() => {
            const el = document.querySelector<HTMLInputElement>('[data-pf-search="ledger"], input[type="search"], input[placeholder*="Search" i]');
            el?.focus();
          }, 80);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, route.path, setCommandOpen, setGlobalModal, setQuickAddOpen]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const unreadCount = state.notifications.filter((n) => !n.read).length;
  const pageTitle = PAGE_TITLES[route.path] ?? 'PocketFi';

  const initials = state.profile.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const moreGridItems: { label: string; path: RoutePath; hash?: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean }[] = [
    { label: 'Portfolio', path: '/app/assets', hash: 'assets', icon: PieChart },
    { label: 'Budgets & Envelopes', path: '/app/budget', icon: Wallet },
    { label: 'Goals & FIRE', path: '/app/goals', icon: Target },
    { label: 'Arthur AI', path: '/app/arthur', icon: Sparkles },
    { label: 'Calculators', path: '/app/calculators', icon: Calculator },
    { label: 'Academy', path: '/app/learning', icon: GraduationCap },
    { label: 'Help Center', path: '/app/help', icon: HelpCircle },
    { label: 'Statement Import', path: '/app/import', icon: FileUp },
    { label: 'Feedback', path: '/app/feedback', icon: MessageSquare },
    { label: 'Settings', path: '/app/settings', icon: Settings },
    { label: 'Admin', path: '/app/admin', icon: Shield, adminOnly: true },
  ];

  const isDark =
    state.theme === 'dark' ||
    (state.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div
      className={`min-h-screen flex bg-[#f8f9fa] dark:bg-[#090d12] text-zinc-900 dark:text-zinc-100 ${
        state.density === 'compact' ? 'density-compact' : 'density-cozy'
      }`}
    >
      {/* Fixed full-height collapsible desktop sidebar */}
      <aside
        className={`hidden lg:flex flex-col fixed top-0 left-0 bottom-0 z-30 border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {/* Brand row */}
        <div className="h-14 flex items-center justify-between px-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/app/overview')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
          >
            <span className="h-7 w-7 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center font-display font-bold text-sm shrink-0">
              P
            </span>
            {!collapsed && (
              <span className="font-display font-semibold text-base tracking-tight whitespace-nowrap truncate">
                PocketFi
              </span>
            )}
          </button>
        </div>

        {/* Navigation sections */}
        <nav className="flex-1 overflow-y-auto no-scrollbar px-2.5 py-3 space-y-4">
          {SIDEBAR_SECTIONS.map((section) => (
            <div key={section.heading}>
              {!collapsed && (
                <div className="px-2.5 mb-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                  {section.heading}
                </div>
              )}
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.match(route.path, route.hash);
                  return (
                    <button
                      key={`${item.path}_${item.label}`}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => navigate(item.path, item.hash ?? '')}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors duration-75'
                      } ${collapsed ? 'justify-center' : ''}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Footer: Admin only (Feedback & Settings live in Workspace group) */}
        {state.profile.role === 'admin' && (
          <div className="border-t border-zinc-200 dark:border-white/[0.07] px-2.5 py-2.5 shrink-0">
            <button
              type="button"
              title={collapsed ? 'Admin' : undefined}
              onClick={() => navigate('/app/admin')}
              className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium cursor-pointer whitespace-nowrap ${
                route.path === '/app/admin'
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.05] hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors duration-75'
              } ${collapsed ? 'justify-center' : ''}`}
            >
              <Shield className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">Admin</span>}
            </button>
          </div>
        )}
      </aside>

      {/* Single vertical scroll container beside sidebar */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[margin-left] duration-200 ${
          collapsed ? 'lg:ml-[68px]' : 'lg:ml-[248px]'
        }`}
      >
        {/* Sticky compact top bar */}
        <header
          ref={headerRef}
          className="sticky top-0 z-20 h-14 flex items-center justify-between gap-3 px-4 lg:px-6 border-b border-zinc-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md"
        >
          {/* Left: collapse toggle + page title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Toggle sidebar"
              onClick={() => setCollapsed((c) => !c)}
              className="hidden lg:flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMoreOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 truncate whitespace-nowrap">
              {pageTitle}
            </h1>
          </div>

          {/* Right: search trigger, check-in, notifications, profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            <button
              type="button"
              title="Command palette (⌘K) · Press N to add entry · / to search"
              onClick={() => setCommandOpen(true)}
              className="hidden sm:flex items-center gap-2 h-8 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#090d12] text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Search</span>
              <span className="hidden md:inline-flex font-mono text-[10px] text-zinc-400 ml-2 px-1 py-0.5 rounded border border-zinc-200 dark:border-white/[0.1]">⌘K</span>
            </button>
            <button
              type="button"
              title="Add transaction (N)"
              onClick={() => setGlobalModal('add_tx')}
              className="hidden md:flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
              <span className="font-mono text-[10px] bg-white/15 px-1 rounded">N</span>
            </button>
            <button
              type="button"
              aria-label="Search commands"
              onClick={() => setCommandOpen(true)}
              className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label={state.profile.privacyMasked ? 'Show amounts (Shift+P)' : 'Hide amounts (Shift+P)'}
              title={state.profile.privacyMasked ? 'Show amounts (Shift+P)' : 'Hide amounts (Shift+P)'}
              onClick={togglePrivacyMask}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              {state.profile.privacyMasked ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>

            {/* Daily check-in popover trigger */}
            <button
              type="button"
              aria-label="Daily check-in"
              onClick={() => setOpenMenu((m) => (m === 'checkin' ? null : 'checkin'))}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              <CalendarCheck className="h-4 w-4" />
            </button>

            {/* Notifications popover trigger */}
            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setOpenMenu((m) => (m === 'notif' ? null : 'notif'))}
              className="relative h-8 w-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-600" />
              )}
            </button>

            {/* Profile menu trigger */}
            <button
              type="button"
              aria-label="Profile menu"
              onClick={() => setOpenMenu((m) => (m === 'profile' ? null : 'profile'))}
              className="h-8 w-8 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold flex items-center justify-center cursor-pointer ml-1"
            >
              {initials}
            </button>

            {/* Daily Check-in Popover */}
            {openMenu === 'checkin' && (
              <div className="absolute right-0 top-11 w-72 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg p-4 space-y-3 z-40">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Daily Check-In</span>
                  <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {state.profile.dailyStreak} day streak
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Review today’s entries, verify un-reconciled cards, and keep your savings rhythm steady.
                </p>
                <button
                  type="button"
                  disabled={state.hasSeenCheckInToday}
                  onClick={() => {
                    completeDailyCheckIn();
                    setOpenMenu(null);
                  }}
                  className="w-full py-2 px-3 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-500 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="h-3.5 w-3.5" />
                  {state.hasSeenCheckInToday ? 'Checked in today' : 'Complete Check-In'}
                </button>
              </div>
            )}

            {/* Notifications Popover */}
            {openMenu === 'notif' && (
              <div className="absolute right-0 top-11 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg overflow-hidden z-40">
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
                  <span className="text-sm font-semibold">Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
                  {state.notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">All caught up</div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                        Budget alerts, bill reminders, and updates will appear here.
                      </div>
                    </div>
                  ) : (
                    state.notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          markNotificationRead(n.id);
                          setOpenMenu(null);
                          if (n.route) navigate(n.route);
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 cursor-pointer ${
                          n.read ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">{n.title}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{n.detail}</div>
                        <div className="text-[11px] font-mono text-zinc-400 mt-1">{formatDateShort(n.date)}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Profile & Quick Switcher Menu */}
            {openMenu === 'profile' && (
              <div className="absolute right-0 top-11 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg p-2 z-40">
                <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 mb-1">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {state.profile.name}
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    {state.profile.email} · {formatPlanLabel(state.profile.planTier)}
                  </div>
                </div>

                {/* Quick links */}
                <div className="space-y-0.5 mb-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigate('/app/settings');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Settings & Billing
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigate('/app/help');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    Help Center
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigate('/app/feedback');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Send Feedback
                  </button>
                </div>

                {/* Theme quick toggle */}
                <button
                  type="button"
                  onClick={() => setTheme(isDark ? 'light' : 'dark')}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                    Appearance
                  </span>
                  <span className="text-zinc-500 capitalize">{state.theme}</span>
                </button>

                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-1 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setAuthenticated(false);
                      navigate('/app/login');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-600 dark:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <OfflineSyncBanner />

        {state.profile.role === 'admin' && isDemoPreview && (
          <div className="px-4 lg:px-6 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3 text-xs">
            <span className="text-amber-900 dark:text-amber-200 font-medium">
              Admin Demo Workspace Active — displaying isolated sample data (live backend writes disabled).
            </span>
            <button
              type="button"
              onClick={() => setDemoPreview(false)}
              className="px-2.5 py-1 rounded-md bg-amber-600 text-white font-medium hover:bg-amber-700 cursor-pointer"
            >
              Return to Live
            </button>
          </div>
        )}

        {betaAssessment?.hasBetaData && !betaAssessment.alreadyMigrated && (
          <div className="px-4 lg:px-6 py-2.5 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-emerald-900 dark:text-emerald-100">
              Found previous beta local data ({betaAssessment.counts.accounts} accounts,{' '}
              {betaAssessment.counts.transactions} transactions, {betaAssessment.counts.goals} goals). A backup was
              saved locally.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void runBetaMigration()}
                className="px-2.5 py-1 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700 cursor-pointer"
              >
                Import to Account
              </button>
              <button
                type="button"
                onClick={dismissBetaMigration}
                className="px-2.5 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Scrollable main page canvas */}
        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 lg:px-6 pt-5 pb-24 md:pb-8">
          {children}
        </main>
      </div>

      <MobileArthurWidget />
      <PinLockModal
        isOpen={pinLocked}
        mode="verify"
        backgroundTimeoutMs={pinEnabled && pinTimeoutMs > 0 ? pinTimeoutMs : 0}
        onTimeoutLock={() => {
          if (pinEnabled && pinTimeoutMs > 0) setPinLocked(true);
        }}
        onSubmitPin={async (enteredPin) => {
          try {
            const res = await apiRequest<{ verified: boolean }>('/auth/pin/verify', {
              method: 'POST',
              body: { pin: enteredPin },
            });
            if (res?.verified) {
              setPinLocked(false);
              return true;
            }
            return false;
          } catch {
            return false;
          }
        }}
      />
      <DesktopQuickActionsFab />

      {/* Mobile 5-slot sticky bottom bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 grid grid-cols-5 items-center border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => navigate('/app/overview')}
          className={`flex flex-col items-center justify-center gap-0.5 h-full cursor-pointer ${
            route.path === '/app/overview' ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <LayoutDashboard className="h-5 w-5" />
          <span className="text-[10px] font-medium">Overview</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/app/ledger')}
          className={`flex flex-col items-center justify-center gap-0.5 h-full cursor-pointer ${
            route.path === '/app/ledger' ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Receipt className="h-5 w-5" />
          <span className="text-[10px] font-medium">Ledger</span>
        </button>

        <button
          type="button"
          aria-label="Quick Add"
          onClick={() => setQuickAddOpen(true)}
          className="flex items-center justify-center h-full cursor-pointer"
        >
          <span className="h-10 w-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <Plus className="h-5 w-5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/app/fire')}
          className={`flex flex-col items-center justify-center gap-0.5 h-full cursor-pointer ${
            route.path === '/app/fire' || route.path === '/app/goals'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Flame className="h-5 w-5" />
          <span className="text-[10px] font-medium">FIRE</span>
        </button>

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 h-full cursor-pointer ${
            moreOpen ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <MoreHorizontal className="h-5 w-5" />
          <span className="text-[10px] font-medium">More</span>
        </button>
      </nav>

      {/* Mobile More Grid Sheet */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 pb-8 max-h-[82vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mb-3" />
            <div className="flex items-center justify-between mb-4 px-1">
              <h3 className="text-base font-semibold">All Sections</h3>
              <button
                type="button"
                aria-label="Close sections sheet"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {moreGridItems
                .filter((i) => !i.adminOnly || state.profile.role === 'admin')
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        navigate(item.path, item.hash ?? '');
                      }}
                      className="flex flex-col items-center justify-center gap-2 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 min-h-[76px] cursor-pointer text-center"
                    >
                      <Icon className="h-5 w-5 text-zinc-700 dark:text-zinc-300" />
                      <span className="text-[11px] font-medium leading-tight text-zinc-700 dark:text-zinc-300">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
