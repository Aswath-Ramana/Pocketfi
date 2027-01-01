import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileUp,
  Plus,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { OnboardingChecklistStep, QuickFixItem, TimeRange } from '../types';
import {
  formatDateShort,
  formatINR,
  formatINRCompact,
  formatMonthShort,
  formatPercent,
  getMonthKey,
} from '../utils/format';
import { Button, Card, ErrorState, KpiCard, LoadingSkeleton, SegmentedTabs } from '../components/ui';

const CATEGORY_COLORS = [
  '#059669',
  '#18181b',
  '#52525b',
  '#0284c7',
  '#d97706',
  '#71717a',
  '#a1a1aa',
  '#dc2626',
];

function rangeToMonths(range: TimeRange): string[] {
  const all = [
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
    '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
  ];
  if (range === '1M') return all.slice(-1);
  if (range === '3M') return all.slice(-3);
  if (range === '6M') return all.slice(-6);
  return all;
}

export function OverviewPage() {
  const {
    state,
    dataViewMode,
    setDataViewMode,
    navigate,
    setGlobalModal,
    toggleWeeklyQuest,
  } = usePocketFi();

  const [range, setRange] = useState<TimeRange>('6M');
  const [customFrom, setCustomFrom] = useState('2026-07');
  const [customTo, setCustomTo] = useState('2026-12');
  const [useCustom, setUseCustom] = useState(false);
  const [selectedSlice, setSelectedSlice] = useState<string | null>(null);
  const [checklistCollapsed, setChecklistCollapsed] = useState(false);
  const [checklistDismissed, setChecklistDismissed] = useState(() => {
    try {
      return window.localStorage.getItem('pf_onboarding_checklist_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [netWorthReviewed, setNetWorthReviewed] = useState(() => {
    try {
      return window.localStorage.getItem('pf_net_worth_reviewed') === '1';
    } catch {
      return false;
    }
  });

  const masked = state.profile.privacyMasked;

  const activeMonths = useMemo(() => {
    if (useCustom && customFrom && customTo && customFrom <= customTo) {
      return [
        '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
        '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
      ].filter((m) => m >= customFrom && m <= customTo);
    }
    return rangeToMonths(range);
  }, [range, useCustom, customFrom, customTo]);

  const filteredTxs = useMemo(
    () =>
      state.transactions.filter(
        (t) => !t.exempt && activeMonths.includes(getMonthKey(t.date))
      ),
    [state.transactions, activeMonths]
  );

  const totals = useMemo(() => {
    const income = filteredTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expense = filteredTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const net = income - expense;
    const monthsCount = Math.max(1, activeMonths.length);
    const savingsRate = income > 0 ? (net / income) * 100 : null;
    return {
      income,
      expense,
      net,
      avgMonthlyIncome: income / monthsCount,
      avgMonthlyExpense: expense / monthsCount,
      savingsRate,
    };
  }, [filteredTxs, activeMonths.length]);

  const totalAssets = useMemo(
    () => state.assets.reduce((s, a) => s + a.currentValue, 0),
    [state.assets]
  );
  const totalInvested = useMemo(
    () => state.assets.reduce((s, a) => s + a.investedValue, 0),
    [state.assets]
  );
  const totalLiabilities = useMemo(
    () => state.liabilities.reduce((s, l) => s + l.outstandingBalance, 0),
    [state.liabilities]
  );
  const netWorth = totalAssets - totalLiabilities;
  const avgMonthlyCashflow = totals.net / Math.max(1, activeMonths.length);

  // 4-step Onboarding Checklist (auto-computed from workspace state)
  const onboardingSteps = useMemo<OnboardingChecklistStep[]>(() => {
    const hasAccountOrImport = state.accounts.length > 0 || state.imports.length > 0;
    const hasInvestmentOrLiability = state.assets.length > 0 || state.liabilities.length > 0;
    const hasReviewedNetWorth =
      netWorthReviewed || (hasAccountOrImport && hasInvestmentOrLiability && state.onboardingComplete);
    const hasAskedArthur = state.arthurMessages.some((m) => m.role === 'user');
    return [
      {
        id: 'onb_account',
        stepNumber: 1,
        title: 'Add or import an account',
        description: 'Connect bank, card, or wallet balances manually or via statement CSV/PDF.',
        completed: hasAccountOrImport,
        route: '/app/assets',
        routeHash: 'accounts',
        actionLabel: 'Add account',
      },
      {
        id: 'onb_holdings',
        stepNumber: 2,
        title: 'Add investments & liabilities',
        description: 'Record mutual funds, stocks, SGB, SSY, crypto, FDs, and active loans.',
        completed: hasInvestmentOrLiability,
        route: '/app/assets',
        routeHash: 'assets',
        actionLabel: 'Add holdings',
      },
      {
        id: 'onb_networth',
        stepNumber: 3,
        title: 'Review net worth',
        description: 'Confirm your assets minus liabilities and verify debt-to-asset ratio.',
        completed: hasReviewedNetWorth,
        route: '/app/assets',
        routeHash: 'assets',
        actionLabel: 'Mark reviewed',
      },
      {
        id: 'onb_arthur',
        stepNumber: 4,
        title: 'Ask Arthur AI',
        description: 'Get grounded cashflow insights, SIP ideas, and reviewable proposals.',
        completed: hasAskedArthur,
        route: '/app/arthur',
        actionLabel: 'Open Arthur',
      },
    ];
  }, [
    state.accounts.length,
    state.imports.length,
    state.assets.length,
    state.liabilities.length,
    state.onboardingComplete,
    state.arthurMessages,
    netWorthReviewed,
  ]);

  const onboardingDoneCount = onboardingSteps.filter((s) => s.completed).length;

  // Quick Fixes detector from live workspace data
  const quickFixes = useMemo<QuickFixItem[]>(() => {
    const items: QuickFixItem[] = [];
    const todayMs = new Date('2026-12-27T00:00:00').getTime();
    const accountIds = new Set(state.accounts.map((a) => a.id));

    // 1. Double-count suspect transactions (same date + amount + type)
    const txBuckets = new Map<string, number>();
    state.transactions.forEach((t) => {
      const key = `${t.date}|${t.type}|${Math.round(t.amount * 100)}`;
      txBuckets.set(key, (txBuckets.get(key) ?? 0) + 1);
    });
    const duplicateGroups = Array.from(txBuckets.values()).filter((c) => c > 1).length;
    if (duplicateGroups > 0) {
      items.push({
        id: 'qf_double_count',
        kind: 'double_count',
        title: 'Potential duplicate transactions',
        description: `${duplicateGroups} group${duplicateGroups === 1 ? '' : 's'} share the same date, type, and amount.`,
        severity: 'high',
        count: duplicateGroups,
        route: '/app/ledger',
        actionLabel: 'Inspect ledger',
      });
    }

    // 2. Stale-priced assets (priceStatus === 'stale' or pricedAt/snapshotDate > 30 days old)
    const staleAssets = state.assets.filter((a) => {
      if (a.priceStatus === 'stale') return true;
      const ref = a.pricedAt ?? a.snapshotDate;
      if (!ref) return true;
      const ts = new Date(ref.includes('T') ? ref : `${ref}T00:00:00`).getTime();
      if (Number.isNaN(ts)) return false;
      return (todayMs - ts) / (1000 * 60 * 60 * 24) > 30;
    });
    if (staleAssets.length > 0) {
      items.push({
        id: 'qf_stale_prices',
        kind: 'stale_price',
        title: 'Stale-priced holdings',
        description: `${staleAssets.length} asset${staleAssets.length === 1 ? '' : 's'} need updated pricing or NAV refresh.`,
        severity: 'medium',
        count: staleAssets.length,
        route: '/app/assets',
        routeHash: 'assets',
        actionLabel: 'Update prices',
      });
    }

    // 3. Uncategorized transactions
    const uncategorized = state.transactions.filter((t) => {
      const cat = (t.category ?? '').trim().toLowerCase();
      return !cat || cat === 'uncategorized' || cat === 'other';
    });
    if (uncategorized.length > 0) {
      items.push({
        id: 'qf_uncategorized',
        kind: 'uncategorized',
        title: 'Uncategorized transactions',
        description: `${uncategorized.length} entr${uncategorized.length === 1 ? 'y is' : 'ies are'} missing a specific category.`,
        severity: 'medium',
        count: uncategorized.length,
        route: '/app/ledger',
        actionLabel: 'Categorize',
      });
    }

    // 4. Unlinked assets
    const unlinkedAssets = state.assets.filter((a) => !a.accountId || !accountIds.has(a.accountId));
    if (unlinkedAssets.length > 0) {
      items.push({
        id: 'qf_unlinked_assets',
        kind: 'unlinked_asset',
        title: 'Unlinked holdings',
        description: `${unlinkedAssets.length} asset${unlinkedAssets.length === 1 ? ' is' : 's are'} not linked to an active account.`,
        severity: 'low',
        count: unlinkedAssets.length,
        route: '/app/assets',
        routeHash: 'assets',
        actionLabel: 'Link accounts',
      });
    }

    // 5. Stale loan balances (nextDueDate in the past)
    const staleLoans = state.liabilities.filter((l) => {
      if (!l.nextDueDate) return true;
      const dueTs = new Date(`${l.nextDueDate}T00:00:00`).getTime();
      return !Number.isNaN(dueTs) && dueTs < todayMs;
    });
    if (staleLoans.length > 0) {
      items.push({
        id: 'qf_stale_loans',
        kind: 'stale_loan',
        title: 'Stale loan balances',
        description: `${staleLoans.length} liabilit${staleLoans.length === 1 ? 'y has' : 'ies have'} a past-due update date.`,
        severity: 'high',
        count: staleLoans.length,
        route: '/app/assets',
        routeHash: 'liabilities',
        actionLabel: 'Update loans',
      });
    }

    return items;
  }, [state.transactions, state.assets, state.accounts, state.liabilities]);

  const monthlySeries = useMemo(() => {
    return activeMonths.map((ym) => {
      const mTxs = filteredTxs.filter((t) => getMonthKey(t.date) === ym);
      const inc = mTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const exp = mTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      return {
        month: formatMonthShort(`${ym}-01`),
        income: inc,
        expense: exp,
        net: inc - exp,
      };
    });
  }, [activeMonths, filteredTxs]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    filteredTxs
      .filter((t) => t.type === 'expense')
      .forEach((t) => map.set(t.category, (map.get(t.category) ?? 0) + t.amount));
    const list = Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
    const top = list.slice(0, 6);
    const rest = list.slice(6).reduce((s, r) => s + r.value, 0);
    if (rest > 0) top.push({ name: 'Other', value: rest });
    return top;
  }, [filteredTxs]);

  const topCategoriesForArea = useMemo(
    () => categoryBreakdown.slice(0, 4).map((c) => c.name),
    [categoryBreakdown]
  );

  const stackedAreaData = useMemo(() => {
    return activeMonths.map((ym) => {
      const row: Record<string, string | number> = {
        month: formatMonthShort(`${ym}-01`),
      };
      topCategoriesForArea.forEach((cat) => {
        row[cat] = filteredTxs
          .filter((t) => t.type === 'expense' && getMonthKey(t.date) === ym && t.category === cat)
          .reduce((s, t) => s + t.amount, 0);
      });
      return row;
    });
  }, [activeMonths, filteredTxs, topCategoriesForArea]);

  const pendingProposals = useMemo(
    () =>
      state.arthurMessages.reduce(
        (count, msg) => count + (msg.proposals?.filter((p) => p.status === 'pending').length ?? 0),
        0
      ),
    [state.arthurMessages]
  );

  const donutTotal = useMemo(
    () => categoryBreakdown.reduce((s, c) => s + c.value, 0),
    [categoryBreakdown]
  );

  const activeDonutItem = selectedSlice
    ? categoryBreakdown.find((c) => c.name === selectedSlice)
    : null;

  if (dataViewMode === 'loading') return <LoadingSkeleton />;
  if (dataViewMode === 'error') {
    return (
      <ErrorState
        title="Unable to compute overview snapshot"
        onRetry={() => setDataViewMode('ready')}
      />
    );
  }

  // Onboarding Hero / Empty State when no data exists or previewed
  const noData =
    dataViewMode === 'empty' ||
    (state.transactions.length === 0 && state.assets.length === 0 && state.accounts.length === 0);

  if (noData) {
    return (
      <div className="space-y-6">
        <Card className="p-8 sm:p-12">
          <div className="max-w-2xl space-y-4">
            <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Welcome to PocketFi
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Set up your personal ledger in three quick steps
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Add manual bank or demat accounts, import a CSV statement, or log your first transaction to unlock live cash-flow charts, envelope budgets, and Monte Carlo FIRE projections.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button onClick={() => navigate('/app/onboarding')}>
                Start Onboarding Wizard
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button variant="secondary" onClick={() => setGlobalModal('add_tx')}>
                <Plus className="h-4 w-4" />
                Log First Transaction
              </Button>
              <Button variant="ghost" onClick={() => navigate('/app/import')}>
                <FileUp className="h-4 w-4" />
                Import CSV Statement
              </Button>
            </div>
          </div>
          <div className="mt-8 pt-6 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div>
              <div className="font-mono text-xs text-zinc-400">01</div>
              <div className="mt-1 text-sm font-semibold">Add Accounts</div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Track bank balances, credit cards, UPI wallets, and investment accounts manually.
              </p>
            </div>
            <div>
              <div className="font-mono text-xs text-zinc-400">02</div>
              <div className="mt-1 text-sm font-semibold">Record or Import</div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Upload CSV statements or paste bank SMS alerts to populate your ledger.
              </p>
            </div>
            <div>
              <div className="font-mono text-xs text-zinc-400">03</div>
              <div className="mt-1 text-sm font-semibold">Plan Goals & FIRE</div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Model required SIPs and stress-test retirement survival probabilities.
              </p>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const quests = [
    { id: 'review_txs', label: 'Review December ledger entries', route: '/app/ledger' as const },
    { id: 'check_budget', label: 'Inspect Food → Dining envelope variance', route: '/app/budget' as const },
    { id: 'run_fire', label: 'Stress-test FIRE Monte Carlo plan', route: '/app/fire' as const },
    { id: 'ask_arthur', label: 'Review pending Arthur proposals', route: '/app/arthur' as const },
  ];

  const completedQuests = quests.filter((q) => state.weeklyQuestDone[q.id]).length;

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      {/* Header toolbar: range filter + custom period + primary add CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs<TimeRange>
            tabs={[
              { value: '1M', label: '1M' },
              { value: '3M', label: '3M' },
              { value: '6M', label: '6M' },
              { value: '1Y', label: '1Y' },
              { value: 'ALL', label: 'ALL' },
            ]}
            value={range}
            onChange={(val) => {
              setRange(val);
              setUseCustom(false);
            }}
          />
          <button
            type="button"
            onClick={() => setUseCustom((u) => !u)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              useCustom
                ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            Custom
          </button>
          {useCustom && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="month"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 font-mono"
              />
              <span className="text-zinc-400">to</span>
              <input
                type="month"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 font-mono"
              />
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/import')}>
            <FileUp className="h-3.5 w-3.5" />
            Import CSV
          </Button>
          <Button size="sm" onClick={() => setGlobalModal('add_tx')}>
            <Plus className="h-3.5 w-3.5" />
            Add Entry
          </Button>
        </div>
      </div>

      {/* 4 Headline KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Net Worth"
          value={formatINRCompact(netWorth, { masked })}
          delta={formatINR(netWorth, { masked })}
          deltaTone={netWorth >= 0 ? 'positive' : 'negative'}
          sublabel="assets minus debt"
        />
        <KpiCard
          label="Monthly Cashflow"
          value={formatINRCompact(avgMonthlyCashflow, { showPlus: true, masked })}
          delta={formatPercent(totals.savingsRate, { digits: 1 })}
          deltaTone={avgMonthlyCashflow >= 0 ? 'positive' : 'negative'}
          sublabel={`savings rate (${activeMonths.length}M)`}
        />
        <KpiCard
          label="Investments"
          value={formatINRCompact(totalAssets, { masked })}
          delta={
            totalInvested > 0
              ? formatPercent(((totalAssets - totalInvested) / totalInvested) * 100, { showPlus: true })
              : '—'
          }
          deltaTone={totalAssets - totalInvested >= 0 ? 'positive' : 'negative'}
          sublabel="vs invested cost"
        />
        <KpiCard
          label="Liabilities"
          value={formatINRCompact(totalLiabilities, { masked })}
          delta={`${state.liabilities.length} active`}
          deltaTone="neutral"
          sublabel="outstanding debt"
        />
      </div>

      {/* Onboarding Checklist & Quick Fixes */}
      {(!checklistDismissed || quickFixes.length > 0) && (
        <div
          className={`grid grid-cols-1 ${
            !checklistDismissed && quickFixes.length > 0 ? 'lg:grid-cols-2' : ''
          } gap-4 items-stretch`}
        >
          {!checklistDismissed && (
            <Card className="p-[var(--card-pad,1.25rem)] flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Onboarding Checklist
                    </h2>
                    <span className="font-mono tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                      {onboardingDoneCount}/{onboardingSteps.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Auto-tracked setup steps from your workspace
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={checklistCollapsed ? 'Expand checklist' : 'Collapse checklist'}
                    onClick={() => setChecklistCollapsed((v) => !v)}
                    className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    {checklistCollapsed ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronUp className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss onboarding checklist"
                    onClick={() => {
                      setChecklistDismissed(true);
                      try {
                        window.localStorage.setItem('pf_onboarding_checklist_dismissed', '1');
                      } catch {
                        // ignore storage errors
                      }
                    }}
                    className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-3 h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${(onboardingDoneCount / onboardingSteps.length) * 100}%` }}
                />
              </div>

              {!checklistCollapsed && (
                <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
                  {onboardingSteps.map((step) => (
                    <div
                      key={step.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`mt-0.5 h-5 w-5 rounded-full flex items-center justify-center shrink-0 text-[11px] font-mono tabular-nums ${
                            step.completed
                              ? 'bg-emerald-600 text-white'
                              : 'border border-zinc-300 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {step.completed ? <Check className="h-3 w-3" /> : step.stepNumber}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-medium truncate ${
                              step.completed
                                ? 'line-through text-zinc-400 dark:text-zinc-500'
                                : 'text-zinc-900 dark:text-zinc-100'
                            }`}
                          >
                            {step.title}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {step.description}
                          </div>
                        </div>
                      </div>
                      {!step.completed && (
                        <button
                          type="button"
                          onClick={() => {
                            if (step.id === 'onb_networth') {
                              setNetWorthReviewed(true);
                              try {
                                window.localStorage.setItem('pf_net_worth_reviewed', '1');
                              } catch {
                                // ignore storage errors
                              }
                            } else {
                              navigate(step.route, step.routeHash);
                            }
                          }}
                          className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {step.actionLabel}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {quickFixes.length > 0 && (
            <Card className="p-[var(--card-pad,1.25rem)] flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Wrench className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Quick Fixes
                    </h2>
                    <span className="font-mono tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
                      {quickFixes.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Actionable data quality checks detected in your workspace
                  </p>
                </div>
              </div>

              <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800 flex-1">
                {quickFixes.map((fix) => (
                  <div
                    key={fix.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          fix.severity === 'high'
                            ? 'text-red-500'
                            : fix.severity === 'medium'
                              ? 'text-amber-500'
                              : 'text-zinc-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {fix.title}
                          </span>
                          <span
                            className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                              fix.severity === 'high'
                                ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-400 dark:border-red-800/60'
                                : fix.severity === 'medium'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60'
                                  : 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700'
                            }`}
                          >
                            {fix.count}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {fix.description}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(fix.route, fix.routeHash)}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {fix.actionLabel}
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}
          {checklistDismissed && quickFixes.length === 0 && (
            <Card className="p-4 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              All workspace checks look healthy.
            </Card>
          )}
        </div>
      )}

      {/* Arthur Insights Strip */}
      <Card id="insights" className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Arthur Decision Support
              <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                · {pendingProposals} pending proposal{pendingProposals === 1 ? '' : 's'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Food → Dining is trending ahead of the ₹5,500 cap in December, while your surplus supports a +₹10,000/mo FIRE SIP step-up. Review before anything changes.
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate('/app/arthur')}>
          Review Proposals
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </Card>

      {/* Main Chart Row: Income vs Expenses + Category Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <Card className="lg:col-span-2 p-[var(--card-pad,1.25rem)] flex flex-col min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Income vs. Expenses
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Monthly cash inflows, outflows, and net surplus curve
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">
                in {formatINRCompact(totals.income, { masked })}
              </span>
              <span className="text-zinc-400">·</span>
              <span className="text-zinc-700 dark:text-zinc-300">
                out {formatINRCompact(totals.expense, { masked })}
              </span>
              <span className="text-zinc-400">·</span>
              <span className={totals.net >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                net {formatINRCompact(totals.net, { showPlus: true, masked })}
              </span>
            </div>
          </div>

          <div className="h-[260px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (masked ? '••' : `${Math.round(v / 1000)}k`)}
                  width={42}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    formatINR(Number(value), { masked }),
                    name === 'income' ? 'Income' : name === 'expense' ? 'Expenses' : 'Net Flow',
                  ]}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e4e4e7',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                />
                <Bar dataKey="income" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar dataKey="expense" fill="#52525b" radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Line
                  type="monotone"
                  dataKey="net"
                  stroke="#0284c7"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#0284c7' }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Interactive Category Spending Donut */}
        <Card className="p-[var(--card-pad,1.25rem)] flex flex-col min-w-0">
          <div className="mb-2">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Category Spending
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Click a slice or category to isolate its total
            </p>
          </div>

          <div className="relative h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryBreakdown}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={54}
                  outerRadius={78}
                  paddingAngle={2}
                  onClick={(entry) => {
                    const name = typeof entry?.name === 'string' ? entry.name : null;
                    setSelectedSlice((prev) => (prev === name ? null : name));
                  }}
                  className="cursor-pointer outline-none"
                >
                  {categoryBreakdown.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]}
                      opacity={!selectedSlice || selectedSlice === entry.name ? 1 : 0.28}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: unknown) => formatINR(Number(value), { masked })}
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e4e4e7', fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[96px]">
                {activeDonutItem ? activeDonutItem.name : 'Total Spend'}
              </span>
              <span className="font-mono tabular-nums text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {formatINRCompact(activeDonutItem ? activeDonutItem.value : donutTotal, { masked })}
              </span>
            </div>
          </div>

          <div className="mt-2 space-y-1.5 flex-1">
            {categoryBreakdown.map((item, idx) => {
              const pct = donutTotal > 0 ? (item.value / donutTotal) * 100 : 0;
              const isActive = selectedSlice === item.name;
              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => setSelectedSlice((prev) => (prev === item.name ? null : item.name))}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: CATEGORY_COLORS[idx % CATEGORY_COLORS.length] }}
                    />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0 text-zinc-800 dark:text-zinc-200">
                    {formatINRCompact(item.value, { masked })} · {Math.round(pct)}%
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Spending Trajectory Stacked Area + Wealth Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <Card className="lg:col-span-2 p-[var(--card-pad,1.25rem)] min-w-0">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Spending Trajectory by Category
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Stacked monthly trend for your top 4 expense categories
            </p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stackedAreaData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (masked ? '••' : `${Math.round(v / 1000)}k`)}
                  width={42}
                />
                <Tooltip
                  formatter={(value: unknown) => formatINR(Number(value), { masked })}
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e4e4e7', fontSize: '12px' }}
                />
                {topCategoriesForArea.map((cat, idx) => (
                  <Area
                    key={cat}
                    type="monotone"
                    dataKey={cat}
                    stackId="1"
                    stroke={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]}
                    fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]}
                    fillOpacity={0.22}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Wealth Summary Card */}
        <Card className="p-[var(--card-pad,1.25rem)] flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Wealth Summary</h2>
              <button
                type="button"
                onClick={() => navigate('/app/assets', 'assets')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Open Portfolio
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-zinc-500 dark:text-zinc-400">Total Assets</span>
                  <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                    {formatINRCompact(totalAssets, { masked })}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-emerald-600 rounded-full" style={{ width: '100%' }} />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-zinc-500 dark:text-zinc-400">Total Liabilities</span>
                  <span className="font-mono tabular-nums font-medium text-red-600 dark:text-red-400">
                    {formatINRCompact(totalLiabilities, { masked })}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-zinc-500 rounded-full"
                    style={{
                      width: `${totalAssets > 0 ? Math.min(100, (totalLiabilities / totalAssets) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Debt-to-Asset Ratio</span>
              <span className="font-mono tabular-nums font-medium">
                {totalAssets > 0 ? formatPercent((totalLiabilities / totalAssets) * 100) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Accounts Tracked</span>
              <span className="font-mono tabular-nums font-medium">{state.accounts.length}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Liquid FIRE Corpus</span>
              <span className="font-mono tabular-nums font-medium">
                {formatINRCompact(state.fireFacts.currentCorpus, { masked })}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Goals Summary + Engagement Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <Card className="p-[var(--card-pad,1.25rem)] flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Goals Progress</h2>
            <button
              type="button"
              onClick={() => navigate('/app/goals')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Manage Goals
            </button>
          </div>
          <div className="space-y-4">
            {state.goals.slice(0, 4).map((g) => {
              const pct = g.targetAmount > 0 ? Math.min(100, (g.currentSaved / g.targetAmount) * 100) : 0;
              return (
                <div key={g.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{g.name}</span>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                      {formatINRCompact(g.currentSaved, { masked })} / {formatINRCompact(g.targetAmount, { masked })}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>{g.category} · Target {formatDateShort(g.targetDate)}</span>
                    <span className="font-mono tabular-nums">{Math.round(pct)}% funded</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Engagement Hub: Daily Quest & Weekly Recap */}
        <Card className="p-[var(--card-pad,1.25rem)] flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Weekly Rhythm & Recap
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {state.profile.dailyStreak} day check-in streak · {completedQuests} of {quests.length} complete
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {Math.round((completedQuests / quests.length) * 100)}%
              </span>
            </div>

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {quests.map((q) => {
                const done = Boolean(state.weeklyQuestDone[q.id]);
                return (
                  <div key={q.id} className="flex items-center justify-between gap-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleWeeklyQuest(q.id)}
                      className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                    >
                      <span
                        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                          done
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {done && <Check className="h-3 w-3" />}
                      </span>
                      <span
                        className={`text-xs truncate ${
                          done
                            ? 'line-through text-zinc-400 dark:text-zinc-500'
                            : 'text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        {q.label}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(q.route)}
                      className="text-xs text-zinc-500 hover:text-emerald-700 dark:hover:text-emerald-400 shrink-0 cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-3 gap-3 text-center">
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Lessons Done</div>
              <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                {state.completedLessons.length}/6
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Pending Recon</div>
              <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                {state.accounts.filter((a) => !a.reconciled).length}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">FIRE SIP</div>
              <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                {formatINRCompact(state.fireFacts.monthlySip, { masked })}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
