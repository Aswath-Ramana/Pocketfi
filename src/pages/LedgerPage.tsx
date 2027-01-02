import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
import { Check, ChevronDown, Edit3, FileUp, MessageSquareText, Plus, Search, Trash2 } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { LedgerTab, Transaction } from '../types';
import {
  formatDateShort,
  formatINR,
  formatINRCompact,
  formatMonthShort,
  formatPercent,
  getMonthKey,
} from '../utils/format';
import {
  Button,
  Card,
  ConfirmDialog,
  Input,
  KpiCard,
  SegmentedTabs,
  Select,
  ViewStateGate,
} from '../components/ui';
import { SmsParserModal, TransactionModal } from '../components/TransactionModal';

const PARENT_PALETTES: Record<string, string[]> = {
  Housing: ['#047857', '#10b981', '#34d399', '#6ee7b7'],
  Food: ['#0369a1', '#0ea5e9', '#38bdf8', '#7dd3fc'],
  'Debt & EMIs': ['#52525b', '#71717a', '#a1a1aa', '#d4d4d8'],
  Lifestyle: ['#b45309', '#d97706', '#f59e0b', '#fcd34d'],
  Transport: ['#0f766e', '#14b8a6', '#2dd4bf', '#5eead4'],
  'Health & Protection': ['#4338ca', '#6366f1', '#818cf8', '#a5b4fc'],
};

const FALLBACK_FAMILIES: string[][] = [
  ['#be123c', '#f43f5e', '#fb7185', '#fda4af'],
  ['#6d28d9', '#8b5cf6', '#a78bfa', '#c4b5fd'],
  ['#15803d', '#22c55e', '#4ade80', '#86efac'],
  ['#44403c', '#78716c', '#a8a29e', '#d6d3d1'],
];

interface SubSeriesItem {
  key: string;
  parent: string;
  name: string;
  value: number;
  share: number;
  color: string;
}

interface StackedCategoryRow {
  category: string;
  total: number;
  share: number;
  color: string;
  subItems: SubSeriesItem[];
  [subKey: string]: string | number | SubSeriesItem[];
}

function makeSubKey(category: string, subCategory: string): string {
  return `sub__${encodeURIComponent(category)}__${encodeURIComponent(subCategory)}`;
}

export function LedgerPage() {
  const {
    state,
    route,
    dataViewMode,
    setDataViewMode,
    navigate,
    deleteTransaction,
    reviewedTxIds,
    toggleTransactionReviewed,
    markTransactionsReviewed,
    pushToast,
  } = usePocketFi();

  const [tab, setTab] = useState<LedgerTab>(() =>
    route.hash === 'needs_review' ? 'needs_review' : route.hash === 'recurring' ? 'recurring' : route.hash === 'charts' ? 'charts' : 'all'
  );

  React.useEffect(() => {
    if (route.hash === 'needs_review' || route.hash === 'recurring' || route.hash === 'charts') {
      setTab(route.hash);
    }
  }, [route.hash]);
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [subCategoryFilter, setSubCategoryFilter] = useState('ALL');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [chartStyle, setChartStyle] = useState<'stacked' | 'donut'>('stacked');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [activeSubKey, setActiveSubKey] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<10 | 20>(() => {
    try {
      return localStorage.getItem('pf_ledger_page_size') === '20' ? 20 : 10;
    } catch {
      return 10;
    }
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [modalTx, setModalTx] = useState<Partial<Transaction> | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [delTx, setDelTx] = useState<Transaction | null>(null);

  const masked = state.profile.privacyMasked;

  const accountMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a.name])),
    [state.accounts]
  );

  const uniquePeriods = useMemo(() => {
    const s = new Set(state.transactions.map((t) => getMonthKey(t.date)));
    return Array.from(s).sort((a, b) => (a < b ? 1 : -1));
  }, [state.transactions]);

  const uniqueCategories = useMemo(() => {
    const s = new Set<string>([
      ...state.categories.map((c) => c.name),
      ...state.transactions.map((t) => t.category),
    ]);
    return Array.from(s).sort();
  }, [state.categories, state.transactions]);

  const subCategoryOptions = useMemo(() => {
    const s = new Set<string>();
    if (categoryFilter === 'ALL') {
      state.categories.forEach((c) => c.subCategories.forEach((sc) => s.add(sc)));
      state.transactions.forEach((t) => {
        if (t.subCategory) s.add(t.subCategory);
      });
    } else {
      const parentDef = state.categories.find((c) => c.name === categoryFilter);
      parentDef?.subCategories.forEach((sc) => s.add(sc));
      state.transactions
        .filter((t) => t.category === categoryFilter && t.subCategory)
        .forEach((t) => s.add(t.subCategory!));
    }
    return Array.from(s).sort();
  }, [state.categories, state.transactions, categoryFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.transactions.filter((t) => {
      if (tab === 'income' && t.type !== 'income') return false;
      if (tab === 'expense' && t.type !== 'expense') return false;
      if (tab === 'needs_review' && reviewedTxIds.has(t.id)) return false;
      if (tab === 'recurring' && !t.recurringId) return false;
      if (tab === 'transfer' && t.type !== 'transfer') return false;
      if (period !== 'ALL' && getMonthKey(t.date) !== period) return false;
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
      if (subCategoryFilter !== 'ALL' && (t.subCategory ?? '') !== subCategoryFilter) return false;
      if (accountFilter !== 'ALL' && t.accountId !== accountFilter && t.toAccountId !== accountFilter) return false;
      if (q) {
        const hay = `${t.merchant} ${t.category} ${t.subCategory ?? ''} ${t.notes ?? ''} ${accountMap.get(t.accountId) ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.transactions, tab, period, categoryFilter, subCategoryFilter, accountFilter, search, accountMap, reviewedTxIds]);

  const unreviewedTotalCount = useMemo(
    () => state.transactions.filter((t) => !reviewedTxIds.has(t.id)).length,
    [state.transactions, reviewedTxIds]
  );

  React.useEffect(() => {
    setCurrentPage(1);
  }, [tab, period, categoryFilter, subCategoryFilter, accountFilter, search, pageSize]);

  React.useEffect(() => {
    try {
      localStorage.setItem('pf_ledger_page_size', String(pageSize));
    } catch {
      // Non-fatal
    }
  }, [pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, filtered.length);
  const pagedTransactions = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageStart, pageSize]
  );

  const summary = useMemo(() => {
    const inc = filtered.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const exp = filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    return { inc, exp, net: inc - exp };
  }, [filtered]);

  const expenseBreakdown = useMemo(() => {
    const expenses = filtered.filter((t) => t.type === 'expense');
    const totalExp = expenses.reduce((s, t) => s + t.amount, 0);

    const grouped = new Map<string, { total: number; subs: Map<string, number> }>();
    expenses.forEach((t) => {
      const subName = t.subCategory?.trim() || 'General';
      const entry = grouped.get(t.category) ?? { total: 0, subs: new Map<string, number>() };
      entry.total += t.amount;
      entry.subs.set(subName, (entry.subs.get(subName) ?? 0) + t.amount);
      grouped.set(t.category, entry);
    });

    const sortedParents = Array.from(grouped.entries()).sort((a, b) => b[1].total - a[1].total);

    const allSubSeries: SubSeriesItem[] = [];
    const stackedRows: StackedCategoryRow[] = [];
    let fallbackIdx = 0;

    sortedParents.forEach(([category, { total, subs }]) => {
      const palette =
        PARENT_PALETTES[category] ?? FALLBACK_FAMILIES[fallbackIdx++ % FALLBACK_FAMILIES.length];
      const sortedSubs = Array.from(subs.entries()).sort((a, b) => b[1] - a[1]);

      const row: StackedCategoryRow = {
        category,
        total,
        share: totalExp > 0 ? (total / totalExp) * 100 : 0,
        color: palette[0],
        subItems: [],
      };

      sortedSubs.forEach(([subName, val], sIdx) => {
        const key = makeSubKey(category, subName);
        const color = palette[sIdx % palette.length];
        const item: SubSeriesItem = {
          key,
          parent: category,
          name: subName,
          value: val,
          share: totalExp > 0 ? (val / totalExp) * 100 : 0,
          color,
        };
        row[key] = val;
        row.subItems.push(item);
        allSubSeries.push(item);
      });

      stackedRows.push(row);
    });

    return { totalExp, stackedRows, allSubSeries };
  }, [filtered]);

  const effectiveActiveSubKey =
    activeSubKey && expenseBreakdown.allSubSeries.some((s) => s.key === activeSubKey)
      ? activeSubKey
      : null;

  const effectiveActiveCategory =
    !effectiveActiveSubKey &&
    activeCategory &&
    expenseBreakdown.stackedRows.some((r) => r.category === activeCategory)
      ? activeCategory
      : null;

  const hasHighlight = Boolean(effectiveActiveSubKey || effectiveActiveCategory);

  const toggleSubHighlight = (key: string) => {
    setActiveCategory(null);
    setActiveSubKey((prev) => (prev === key ? null : key));
  };

  const toggleCategoryHighlight = (category: string) => {
    setActiveSubKey(null);
    setActiveCategory((prev) => (prev === category ? null : category));
  };

  const clearHighlight = () => {
    setActiveSubKey(null);
    setActiveCategory(null);
  };

  const openNew = (draft?: Partial<Transaction>) => {
    setModalTx(draft ?? null);
    setModalOpen(true);
  };

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      {/* Sub-tabs & Action bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <SegmentedTabs<LedgerTab>
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'needs_review', label: 'Needs Review', count: unreviewedTotalCount > 0 ? unreviewedTotalCount : undefined },
            { value: 'recurring', label: 'Recurring' },
            { value: 'income', label: 'Income' },
            { value: 'expense', label: 'Expense' },
            { value: 'transfer', label: 'Transfer' },
            { value: 'charts', label: 'Charts' },
          ]}
          value={tab}
          onChange={setTab}
        />

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'needs_review' && filtered.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                markTransactionsReviewed(filtered.map((t) => t.id));
                pushToast('All visible marked reviewed', `${filtered.length} transactions triaged.`, 'success');
              }}
            >
              <Check className="h-3.5 w-3.5" />
              Mark all visible reviewed
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setSmsOpen(true)}>
            <MessageSquareText className="h-3.5 w-3.5" />
            SMS Parser
          </Button>
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/import')}>
            <FileUp className="h-3.5 w-3.5" />
            Import
          </Button>
          <Button size="sm" onClick={() => openNew()}>
            <Plus className="h-3.5 w-3.5" />
            Add Transaction
          </Button>
        </div>
      </div>

      {/* Filters including dependent Sub-Category picker */}
      <Card className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            data-pf-search="ledger"
            type="search"
            placeholder="Search ledger..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 md:pr-10"
          />
          <span className="hidden md:inline-flex pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-zinc-400 px-1 py-0.5 rounded border border-zinc-200 dark:border-white/[0.1]">
            /
          </span>
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <Input
            type="month"
            aria-label="Filter by month"
            value={period === 'ALL' ? '' : period}
            onChange={(e) => setPeriod(e.target.value || 'ALL')}
            className="flex-1 min-w-0 font-mono text-xs"
          />
          {period !== 'ALL' && (
            <button
              type="button"
              onClick={() => setPeriod('ALL')}
              className="px-2 py-2 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] whitespace-nowrap cursor-pointer shrink-0"
            >
              All
            </button>
          )}
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setSubCategoryFilter('ALL');
          }}
        >
          <option value="ALL">All Categories</option>
          {uniqueCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Select
          value={subCategoryFilter}
          onChange={(e) => setSubCategoryFilter(e.target.value)}
        >
          <option value="ALL">All Sub-Categories</option>
          {subCategoryOptions.map((sc) => (
            <option key={sc} value={sc}>
              {sc}
            </option>
          ))}
        </Select>
        <Select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="col-span-2 md:col-span-1"
        >
          <option value="ALL">All Accounts</option>
          {state.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Card>

      <ViewStateGate
        mode={dataViewMode}
        isEmpty={state.transactions.length === 0}
        emptyTitle="No transactions recorded"
        emptyDescription="Add an entry manually, paste an Indian bank/UPI SMS alert, or import a CSV statement."
        emptyActionLabel="Add Transaction"
        onEmptyAction={() => openNew()}
        onRetry={() => setDataViewMode('ready')}
      >
        <div className="space-y-4">
          {/* Period totals strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiCard label="Filtered Income" value={formatINR(summary.inc, { masked })} deltaTone="positive" />
            <KpiCard label="Filtered Expenses" value={formatINR(summary.exp, { masked })} />
            <KpiCard
              label="Net Cash Flow"
              value={formatINR(summary.net, { showPlus: summary.net > 0, masked })}
              delta={`${filtered.length} entries`}
              deltaTone={summary.net >= 0 ? 'positive' : 'negative'}
            />
          </div>

          {tab === 'charts' ? (
            (() => {
              const activeSub = effectiveActiveSubKey
                ? expenseBreakdown.allSubSeries.find((s) => s.key === effectiveActiveSubKey) ?? null
                : null;
              const activeCatRow = effectiveActiveCategory
                ? expenseBreakdown.stackedRows.find((r) => r.category === effectiveActiveCategory) ?? null
                : null;

              const isSubLit = (sub: SubSeriesItem) =>
                !hasHighlight ||
                effectiveActiveSubKey === sub.key ||
                effectiveActiveCategory === sub.parent;

              const isCatLit = (category: string) =>
                !hasHighlight ||
                effectiveActiveCategory === category ||
                activeSub?.parent === category;

              const renderGroupedLegend = (gridClass: string) => (
                <div className="space-y-3 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Sub-Category Portions
                    </span>
                    <span className="text-[11px] text-zinc-400">Click category or sub-category</span>
                  </div>
                  <div className={`grid gap-3 ${gridClass}`}>
                    {expenseBreakdown.stackedRows.map((row) => {
                      const catActive = effectiveActiveCategory === row.category;
                      const catLit = isCatLit(row.category);
                      return (
                        <div
                          key={row.category}
                          className={`rounded-lg border p-2.5 space-y-1.5 min-w-0 transition-opacity ${
                            catActive
                              ? 'border-zinc-400 dark:border-zinc-500 bg-zinc-50 dark:bg-zinc-900/70'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40'
                          } ${catLit ? 'opacity-100' : 'opacity-50'}`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleCategoryHighlight(row.category)}
                            className="w-full flex items-center justify-between gap-2 text-xs min-w-0 cursor-pointer text-left"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: row.color }}
                              />
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {row.category}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                              {formatINRCompact(row.total, { masked })} · {formatPercent(row.share)}
                            </span>
                          </button>
                          <div className="space-y-1.5 pl-1">
                            {row.subItems.map((sub) => {
                              const isActive = effectiveActiveSubKey === sub.key;
                              const subLit = isSubLit(sub);
                              return (
                                <button
                                  key={sub.key}
                                  type="button"
                                  onClick={() => toggleSubHighlight(sub.key)}
                                  className={`w-full rounded px-1.5 py-1 text-left text-xs transition-all cursor-pointer space-y-1 min-w-0 ${
                                    isActive
                                      ? 'bg-white dark:bg-zinc-800 ring-1 ring-zinc-300 dark:ring-zinc-600'
                                      : 'hover:bg-white/80 dark:hover:bg-zinc-800/60'
                                  } ${subLit ? 'opacity-100' : 'opacity-45'}`}
                                >
                                  <div className="flex items-center justify-between gap-2 min-w-0">
                                    <span className="flex items-center gap-2 min-w-0">
                                      <span
                                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                                        style={{ backgroundColor: sub.color }}
                                      />
                                      <span className="truncate text-zinc-700 dark:text-zinc-300">{sub.name}</span>
                                    </span>
                                    <span className="font-mono tabular-nums text-[11px] text-zinc-600 dark:text-zinc-400 shrink-0">
                                      {formatINRCompact(sub.value, { masked })} · {formatPercent(sub.share)}
                                    </span>
                                  </div>
                                  <div className="h-1 rounded-full bg-zinc-200/70 dark:bg-zinc-800 overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-all"
                                      style={{ width: `${Math.min(100, sub.share)}%`, backgroundColor: sub.color }}
                                    />
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );

              const TRAJECTORY_COLORS = [
                '#059669',
                '#18181b',
                '#52525b',
                '#0284c7',
                '#d97706',
                '#71717a',
                '#a1a1aa',
                '#dc2626',
              ];
              const chartTxs = filtered.filter((t) => !t.exempt);
              const chartMonths = Array.from(new Set(chartTxs.map((t) => getMonthKey(t.date)))).sort();
              const chartIncome = chartTxs
                .filter((t) => t.type === 'income')
                .reduce((s, t) => s + t.amount, 0);
              const chartExpense = chartTxs
                .filter((t) => t.type === 'expense')
                .reduce((s, t) => s + t.amount, 0);
              const chartNet = chartIncome - chartExpense;
              const monthlySeries = chartMonths.map((ym) => {
                const mTxs = chartTxs.filter((t) => getMonthKey(t.date) === ym);
                const inc = mTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
                const exp = mTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
                return {
                  month: formatMonthShort(`${ym}-01`),
                  income: inc,
                  expense: exp,
                  net: inc - exp,
                };
              });
              const topCategoriesForArea = expenseBreakdown.stackedRows
                .slice(0, 4)
                .map((r) => r.category);
              const stackedAreaData = chartMonths.map((ym) => {
                const row: Record<string, string | number> = {
                  month: formatMonthShort(`${ym}-01`),
                };
                topCategoriesForArea.forEach((cat) => {
                  row[cat] = chartTxs
                    .filter((t) => t.type === 'expense' && getMonthKey(t.date) === ym && t.category === cat)
                    .reduce((s, t) => s + t.amount, 0);
                });
                return row;
              });

              return (
                <div className="space-y-4">
                  {/* Income vs. Expenses */}
                  <Card className="p-[var(--card-pad,1.25rem)] flex flex-col min-w-0">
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
                          in {formatINRCompact(chartIncome, { masked })}
                        </span>
                        <span className="text-zinc-400">·</span>
                        <span className="text-zinc-700 dark:text-zinc-300">
                          out {formatINRCompact(chartExpense, { masked })}
                        </span>
                        <span className="text-zinc-400">·</span>
                        <span className={chartNet >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          net {formatINRCompact(chartNet, { showPlus: true, masked })}
                        </span>
                      </div>
                    </div>

                    {monthlySeries.length === 0 ? (
                      <div className="py-12 text-center text-sm text-zinc-500">No entries match these filters.</div>
                    ) : (
                      <div className="h-[260px] w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={monthlySeries} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
                            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                            <YAxis
                              tick={{ fontSize: 11, fill: '#71717a' }}
                              axisLine={false}
                              tickLine={false}
                              tickFormatter={(v) => (masked ? '••' : `${Math.round(v / 1000)}k`)}
                              width={48}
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
                    )}
                  </Card>

                  {/* Spending Trajectory by Category */}
                  <Card className="p-[var(--card-pad,1.25rem)] min-w-0">
                    <div className="mb-4">
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Spending Trajectory by Category
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Stacked monthly trend for your top 4 expense categories
                      </p>
                    </div>
                    {stackedAreaData.length === 0 || topCategoriesForArea.length === 0 ? (
                      <div className="py-12 text-center text-sm text-zinc-500">No expense entries match these filters.</div>
                    ) : (
                      <div className="h-[220px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={stackedAreaData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
                            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                            <YAxis
                              tick={{ fontSize: 11, fill: '#71717a' }}
                              axisLine={false}
                              tickLine={false}
                              tickFormatter={(v) => (masked ? '••' : `${Math.round(v / 1000)}k`)}
                              width={48}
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
                                stroke={TRAJECTORY_COLORS[idx % TRAJECTORY_COLORS.length]}
                                fill={TRAJECTORY_COLORS[idx % TRAJECTORY_COLORS.length]}
                                fillOpacity={0.22}
                              />
                            ))}
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </Card>

                  <Card className="p-[var(--card-pad,1.25rem)] space-y-5 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        Category Spends
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Breakdown across categories and sub-categories for the active filters
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {hasHighlight && (
                        <button
                          type="button"
                          onClick={clearHighlight}
                          className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Reset highlight
                        </button>
                      )}
                      <SegmentedTabs<'stacked' | 'donut'>
                        tabs={[
                          { value: 'stacked', label: 'Stacked' },
                          { value: 'donut', label: 'Donut' },
                        ]}
                        value={chartStyle}
                        onChange={setChartStyle}
                      />
                    </div>
                  </div>

                  {expenseBreakdown.stackedRows.length === 0 ? (
                    <div className="py-12 text-center text-sm text-zinc-500">No expense entries match these filters.</div>
                  ) : chartStyle === 'stacked' ? (
                    <>
                      <div
                        className="w-full min-w-0"
                        style={{ height: `${Math.max(260, expenseBreakdown.stackedRows.length * 52)}px` }}
                      >
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={expenseBreakdown.stackedRows}
                            layout="vertical"
                            margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" horizontal={false} />
                            <XAxis
                              type="number"
                              tick={{ fontSize: 11, fill: '#71717a' }}
                              tickFormatter={(v) => formatINRCompact(v, { masked })}
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              type="category"
                              dataKey="category"
                              width={132}
                              tick={{ fontSize: 12, fill: '#71717a' }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(113,113,122,0.08)' }}
                              content={({ active, payload }) => {
                                if (!active || !payload?.length) return null;
                                const row = payload[0]?.payload as StackedCategoryRow | undefined;
                                if (!row) return null;
                                return (
                                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 shadow-lg text-xs space-y-2 min-w-[210px]">
                                    <div className="flex items-center justify-between gap-4 border-b border-zinc-100 dark:border-zinc-800 pb-1.5">
                                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                        {row.category}
                                      </span>
                                      <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                                        {formatINR(row.total, { masked })}
                                      </span>
                                    </div>
                                    <div className="space-y-1">
                                      {row.subItems.map((sub) => (
                                        <div key={sub.key} className="flex items-center justify-between gap-3">
                                          <span className="flex items-center gap-1.5 min-w-0 text-zinc-600 dark:text-zinc-300">
                                            <span
                                              className="h-2.5 w-2.5 rounded-sm shrink-0"
                                              style={{ backgroundColor: sub.color }}
                                            />
                                            <span className="truncate">{sub.name}</span>
                                          </span>
                                          <span className="font-mono tabular-nums shrink-0 text-zinc-900 dark:text-zinc-100">
                                            {formatINRCompact(sub.value, { masked })}
                                            <span className="text-zinc-400 ml-1">
                                              {formatPercent(row.total > 0 ? (sub.value / row.total) * 100 : 0)}
                                            </span>
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              }}
                            />
                            {expenseBreakdown.allSubSeries.map((sub) => (
                              <Bar
                                key={sub.key}
                                dataKey={sub.key}
                                name={`${sub.parent} → ${sub.name}`}
                                stackId="sub"
                                fill={sub.color}
                                maxBarSize={26}
                                fillOpacity={isSubLit(sub) ? 1 : 0.22}
                                className="cursor-pointer transition-opacity"
                                onClick={() => toggleSubHighlight(sub.key)}
                              />
                            ))}
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      <div className="border-t border-zinc-100 dark:border-zinc-800 pt-4">
                        {renderGroupedLegend('grid-cols-1 sm:grid-cols-2 lg:grid-cols-3')}
                      </div>
                    </>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-5 flex flex-col items-center justify-center gap-2 min-w-0">
                        <div className="relative h-[300px] w-full max-w-[320px] min-w-0">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={expenseBreakdown.stackedRows}
                                dataKey="total"
                                nameKey="category"
                                cx="50%"
                                cy="50%"
                                startAngle={90}
                                endAngle={-270}
                                innerRadius={72}
                                outerRadius={114}
                                paddingAngle={0}
                                strokeWidth={1.5}
                                onClick={(entry) => {
                                  const cat = typeof entry?.name === 'string' ? entry.name : null;
                                  if (cat) toggleCategoryHighlight(cat);
                                }}
                              >
                                {expenseBreakdown.stackedRows.map((row) => (
                                  <Cell
                                    key={row.category}
                                    fill={row.color}
                                    fillOpacity={isCatLit(row.category) ? 1 : 0.2}
                                    className="cursor-pointer transition-opacity stroke-white dark:stroke-zinc-900"
                                  />
                                ))}
                              </Pie>
                              <Tooltip
                                content={({ active, payload }) => {
                                  if (!active || !payload?.length) return null;
                                  const row = payload[0]?.payload as StackedCategoryRow | undefined;
                                  if (!row) return null;

                                  return (
                                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 shadow-lg text-xs space-y-2 min-w-[215px]">
                                      <div className="flex items-center justify-between gap-4 border-b border-zinc-100 dark:border-zinc-800 pb-1.5">
                                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                          {row.category}
                                        </span>
                                        <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                                          {formatINR(row.total, { masked })}
                                        </span>
                                      </div>
                                      <div className="space-y-1">
                                        {row.subItems.map((sub) => (
                                          <div key={sub.key} className="flex items-center justify-between gap-3">
                                            <span className="flex items-center gap-1.5 min-w-0 text-zinc-600 dark:text-zinc-300">
                                              <span
                                                className="h-2.5 w-2.5 rounded-sm shrink-0"
                                                style={{ backgroundColor: sub.color }}
                                              />
                                              <span className="truncate">{sub.name}</span>
                                            </span>
                                            <span className="font-mono tabular-nums shrink-0 text-zinc-900 dark:text-zinc-100">
                                              {formatINRCompact(sub.value, { masked })}
                                              <span className="text-zinc-400 ml-1">
                                                {formatPercent(row.total > 0 ? (sub.value / row.total) * 100 : 0)}
                                              </span>
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                }}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-14">
                            {activeSub ? (
                              <>
                                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate max-w-full">
                                  {activeSub.name}
                                </span>
                                <span className="font-mono tabular-nums text-base font-semibold text-zinc-900 dark:text-zinc-100">
                                  {formatINRCompact(activeSub.value, { masked })}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                                  {formatPercent(activeSub.share)}
                                </span>
                              </>
                            ) : activeCatRow ? (
                              <>
                                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate max-w-full">
                                  {activeCatRow.category}
                                </span>
                                <span className="font-mono tabular-nums text-base font-semibold text-zinc-900 dark:text-zinc-100">
                                  {formatINRCompact(activeCatRow.total, { masked })}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                                  {formatPercent(activeCatRow.share)}
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="text-[11px] text-zinc-500">Total Spend</span>
                                <span className="font-mono tabular-nums text-base font-semibold text-zinc-900 dark:text-zinc-100">
                                  {formatINRCompact(expenseBreakdown.totalExp, { masked })}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="lg:col-span-7 min-w-0">
                        {renderGroupedLegend('grid-cols-1 sm:grid-cols-2')}
                      </div>
                    </div>
                  )}
                </Card>
                </div>
              );
            })()
          ) : (
            <Card className="overflow-hidden">
              {filtered.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  No transactions match your current filters.
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b border-zinc-200 dark:border-white/[0.07] bg-zinc-50 dark:bg-[#090d12]/60 text-xs text-zinc-500 dark:text-zinc-400">
                        <tr>
                          <th className="text-center font-medium px-3 py-2.5 w-10" aria-label="Reviewed" />
                          <th className="text-left font-medium px-4 py-2.5">Date</th>
                          <th className="text-left font-medium px-4 py-2.5">Merchant</th>
                          <th className="text-left font-medium px-4 py-2.5">Category</th>
                          <th className="text-left font-medium px-4 py-2.5">Sub-Category</th>
                          <th className="text-left font-medium px-4 py-2.5">Account</th>
                          <th className="text-left font-medium px-4 py-2.5">Type</th>
                          <th className="text-right font-medium px-4 py-2.5">Amount</th>
                          <th className="text-right font-medium px-4 py-2.5 w-20">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {pagedTransactions.map((t) => {
                          const signed = t.type === 'expense' ? -t.amount : t.amount;
                          const isReviewed = reviewedTxIds.has(t.id);
                          return (
                            <tr
                              key={t.id}
                              className="hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors"
                            >
                              <td className="px-3 py-[var(--cell-py,0.75rem)] text-center">
                                <button
                                  type="button"
                                  title={isReviewed ? 'Reviewed (click to undo)' : 'Mark reviewed'}
                                  aria-label={isReviewed ? `Mark ${t.merchant} unreviewed` : `Mark ${t.merchant} reviewed`}
                                  onClick={() => toggleTransactionReviewed(t.id)}
                                  className={`h-5 w-5 rounded-full border inline-flex items-center justify-center transition-colors cursor-pointer ${
                                    isReviewed
                                      ? 'bg-emerald-500 border-emerald-500 text-white'
                                      : 'border-zinc-300 dark:border-zinc-600 text-transparent hover:border-emerald-500 hover:text-emerald-500'
                                  }`}
                                >
                                  <Check className="h-3 w-3" />
                                </button>
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] font-mono pf-num text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                                {formatDateShort(t.date)}
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] min-w-0">
                                <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate max-w-[220px]">
                                  {t.merchant}
                                </div>
                                {t.exempt && (
                                  <div className="text-[11px] text-zinc-400">Exempt from reports</div>
                                )}
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                                {t.category}
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                                {t.subCategory || '—'}
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] text-xs text-zinc-600 dark:text-zinc-300 whitespace-nowrap max-w-[140px] truncate">
                                {accountMap.get(t.accountId) ?? '—'}
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] text-xs capitalize text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                                {t.type}
                              </td>
                              <td
                                className={`px-4 py-[var(--cell-py,0.75rem)] text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                                  t.type === 'income'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : t.type === 'expense'
                                      ? 'text-zinc-900 dark:text-zinc-100'
                                      : 'text-zinc-500 dark:text-zinc-400'
                                }`}
                              >
                                {t.type === 'transfer'
                                  ? formatINR(t.amount, { masked })
                                  : formatINR(signed, { showPlus: t.type === 'income', masked })}
                              </td>
                              <td className="px-4 py-[var(--cell-py,0.75rem)] text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Edit ${t.merchant}`}
                                    onClick={() => openNew(t)}
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Delete ${t.merchant}`}
                                    onClick={() => setDelTx(t)}
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Stacked Cards */}
                  <div className="md:hidden divide-y divide-zinc-100 dark:divide-zinc-800">
                    {pagedTransactions.map((t) => {
                      const signed = t.type === 'expense' ? -t.amount : t.amount;
                      return (
                        <div key={t.id} className="p-4 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                              {t.merchant}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                              {t.category}
                              {t.subCategory ? ` → ${t.subCategory}` : ''} · {accountMap.get(t.accountId) ?? '—'}
                            </div>
                            <div className="text-[11px] font-mono text-zinc-400 mt-1">
                              {formatDateShort(t.date)} · {t.type}
                            </div>
                          </div>
                          <div className="text-right shrink-0 space-y-2">
                            <div
                              className={`font-mono tabular-nums text-sm font-medium ${
                                t.type === 'income' ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-900 dark:text-zinc-100'
                              }`}
                            >
                              {t.type === 'transfer'
                                ? formatINR(t.amount, { masked })
                                : formatINR(signed, { showPlus: t.type === 'income', masked })}
                            </div>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openNew(t)}
                                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDelTx(t)}
                                className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination Footer */}
                  <div className="px-4 py-3 border-t border-zinc-200 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-[#090d12]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 text-zinc-500 dark:text-zinc-400">
                      <span className="font-mono pf-num">
                        Showing <strong className="text-zinc-900 dark:text-zinc-100">{pageStart + 1}–{pageEnd}</strong> of{' '}
                        <strong className="text-zinc-900 dark:text-zinc-100">{filtered.length}</strong>
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <span>Rows:</span>
                        <Select
                          aria-label="Rows per page"
                          value={String(pageSize)}
                          onChange={(e) => setPageSize(Number(e.target.value) === 20 ? 20 : 10)}
                          className="h-7 py-0 text-xs w-[72px] font-mono"
                        >
                          <option value="10">10</option>
                          <option value="20">20</option>
                        </Select>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <span className="font-mono pf-num text-zinc-500 dark:text-zinc-400 mr-1">
                        Page {safePage} / {totalPages}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      >
                        Prev
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Card>
          )}
        </div>
      </ViewStateGate>

      <TransactionModal open={modalOpen} onClose={() => setModalOpen(false)} initial={modalTx} />
      <SmsParserModal open={smsOpen} onClose={() => setSmsOpen(false)} onUseDraft={(draft) => openNew(draft)} />
      <ConfirmDialog
        open={Boolean(delTx)}
        title="Delete transaction"
        message={`Delete "${delTx?.merchant ?? ''}" (${formatINR(delTx?.amount)}) from your ledger?`}
        onCancel={() => setDelTx(null)}
        onConfirm={() => {
          if (!delTx) return;
          deleteTransaction(delTx.id);
          pushToast('Transaction deleted', delTx.merchant, 'neutral');
        }}
      />
    </div>
  );
}
