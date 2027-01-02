import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Edit3, Plus, Trash2 } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { BudgetBucket, BudgetCategory, SubCategoryBudget } from '../types';
import { currentMonthKey, formatINR, formatPercent, getMonthKey } from '../utils/format';
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  KpiCard,
  Modal,
  SegmentedTabs,
  Select,
  ViewStateGate,
} from '../components/ui';
import { UsageMeter } from '../components/BillingWidgets';

export function BudgetPage() {
  const {
    state,
    dataViewMode,
    setDataViewMode,
    entitlements,
    openPaywall,
    upsertBudget,
    deleteBudget,
    pushToast,
  } = usePocketFi();
  const [month, setMonth] = useState(() => currentMonthKey());
  const [viewMode, setViewMode] = useState<'compact' | 'detailed'>(() => {
    try {
      return localStorage.getItem('pf_budget_view_mode') === 'compact' ? 'compact' : 'detailed';
    } catch {
      return 'detailed';
    }
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Partial<BudgetCategory> | null>(null);
  const [delItem, setDelItem] = useState<BudgetCategory | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('pf_budget_view_mode', viewMode);
    } catch {
      // Non-fatal
    }
  }, [viewMode]);

  const now = new Date();
  const isCurrentMonth = month === currentMonthKey();
  const todayDay = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const pacePct = (todayDay / daysInMonth) * 100;

  const masked = state.profile.privacyMasked;

  const actuals = useMemo(() => {
    const byCat = new Map<string, number>();
    const bySub = new Map<string, number>();
    state.transactions
      .filter((t) => getMonthKey(t.date) === month && !t.exempt)
      .forEach((t) => {
        if (t.type === 'expense' || (t.type === 'transfer' && t.category === 'Investments')) {
          byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount);
          const subKey = `${t.category}::${t.subCategory || 'General'}`;
          bySub.set(subKey, (bySub.get(subKey) ?? 0) + t.amount);
        }
      });
    return { byCat, bySub };
  }, [state.transactions, month]);

  const totals = useMemo(() => {
    const budgeted = state.budgets.reduce((s, b) => s + b.limit, 0);
    const spent = state.budgets.reduce((s, b) => s + (actuals.byCat.get(b.category) ?? 0), 0);
    const remaining = budgeted - spent;
    const byBucket: Record<BudgetBucket, number> = { needs: 0, wants: 0, savings: 0 };
    state.budgets.forEach((b) => {
      byBucket[b.bucket] += actuals.byCat.get(b.category) ?? 0;
    });
    const bucketTotal = byBucket.needs + byBucket.wants + byBucket.savings;
    return { budgeted, spent, remaining, byBucket, bucketTotal };
  }, [state.budgets, actuals.byCat]);

  const pctFor = (v: number) => (totals.bucketTotal > 0 ? (v / totals.bucketTotal) * 100 : 0);

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-auto min-w-[152px] font-mono text-xs"
          />
          <SegmentedTabs<'compact' | 'detailed'>
            tabs={[
              { value: 'compact', label: 'Compact' },
              { value: 'detailed', label: 'Detailed' },
            ]}
            value={viewMode}
            onChange={setViewMode}
          />
          <div className="w-48">
            <UsageMeter
              label="Category Cap"
              used={state.budgets.length}
              limit={entitlements.maxBudgetCategories}
            />
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            if (state.budgets.length >= entitlements.maxBudgetCategories) {
              openPaywall(
                `Free plan supports up to ${entitlements.maxBudgetCategories} budget categories. Upgrade to Pro for unlimited envelopes.`
              );
              return;
            }
            setEditing({ bucket: 'wants', limit: 10000, subCategories: [] });
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add Envelope
        </Button>
      </div>

      <ViewStateGate
        mode={dataViewMode}
        isEmpty={state.budgets.length === 0}
        emptyTitle="No budget envelopes configured"
        emptyDescription="Set monthly spending limits grouped across Needs, Wants, and Savings with nested sub-category caps."
        emptyActionLabel="Create First Envelope"
        onEmptyAction={() => setEditing({ bucket: 'needs', limit: 15000, subCategories: [] })}
        onRetry={() => setDataViewMode('ready')}
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiCard
              label="Total Budgeted"
              value={formatINR(totals.budgeted, { masked })}
              sublabel={`${state.budgets.length} ${state.budgets.length === 1 ? 'category' : 'categories'}`}
            />
            <KpiCard
              label="Total Spent / Allocated"
              value={formatINR(totals.spent, { masked })}
              delta={totals.budgeted > 0 ? formatPercent((totals.spent / totals.budgeted) * 100) : '—'}
              deltaTone={totals.spent > totals.budgeted ? 'negative' : 'neutral'}
              sublabel="utilized"
            />
            <KpiCard
              label="Remaining"
              value={formatINR(totals.remaining, { masked })}
              deltaTone={totals.remaining >= 0 ? 'positive' : 'negative'}
              sublabel={totals.remaining >= 0 ? 'within plan' : 'over budget'}
            />
          </div>

          {/* 50 / 30 / 20 Allocation Bar */}
          <Card className="p-[var(--card-pad,1.25rem)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                50 / 30 / 20 Allocation Split
              </h2>
              <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                Target: 50% Needs · 30% Wants · 20% Savings
              </span>
            </div>

            <div className="h-3 w-full rounded-full overflow-hidden flex bg-zinc-100 dark:bg-zinc-800">
              <div className="bg-zinc-800 dark:bg-zinc-200 h-full" style={{ width: `${pctFor(totals.byBucket.needs)}%` }} />
              <div className="bg-zinc-400 dark:bg-zinc-500 h-full" style={{ width: `${pctFor(totals.byBucket.wants)}%` }} />
              <div className="bg-emerald-600 h-full" style={{ width: `${pctFor(totals.byBucket.savings)}%` }} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="flex items-center justify-between sm:block space-y-0.5">
                <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  <span className="h-2.5 w-2.5 rounded-sm bg-zinc-800 dark:bg-zinc-200" />
                  Needs (Target 50%)
                </div>
                <div className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatINR(totals.byBucket.needs, { masked })} · {formatPercent(pctFor(totals.byBucket.needs))}
                </div>
              </div>
              <div className="flex items-center justify-between sm:block space-y-0.5">
                <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  <span className="h-2.5 w-2.5 rounded-sm bg-zinc-400 dark:bg-zinc-500" />
                  Wants (Target 30%)
                </div>
                <div className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatINR(totals.byBucket.wants, { masked })} · {formatPercent(pctFor(totals.byBucket.wants))}
                </div>
              </div>
              <div className="flex items-center justify-between sm:block space-y-0.5">
                <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
                  Savings (Target 20%)
                </div>
                <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatINR(totals.byBucket.savings, { masked })} · {formatPercent(pctFor(totals.byBucket.savings))}
                </div>
              </div>
            </div>
          </Card>

          {/* Compact Grid or Detailed Category -> Sub-Category Envelope Rows */}
          {viewMode === 'compact' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {state.budgets.map((b) => {
                const spent = actuals.byCat.get(b.category) ?? 0;
                const remaining = b.limit - spent;
                const pct = b.limit > 0 ? Math.min(100, (spent / b.limit) * 100) : 0;
                const rawPct = b.limit > 0 ? (spent / b.limit) * 100 : 0;
                const barColor =
                  rawPct >= 100 && b.bucket !== 'savings'
                    ? 'bg-rose-500'
                    : isCurrentMonth && b.bucket !== 'savings' && rawPct > pacePct + 15
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setEditing(b)}
                    className="text-left rounded-xl border border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#111822] p-4 hover:border-emerald-400 dark:hover:border-emerald-500/40 transition-colors space-y-3 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {b.category}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300">
                            {b.bucket}
                          </span>
                          {b.sinkingFund && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400">
                              Sinking · {formatINR(b.limit * 12, { masked })}/yr
                            </span>
                          )}
                        </div>
                      </div>
                      <span className={`font-mono pf-num text-xs font-medium shrink-0 ${remaining < 0 && b.bucket !== 'savings' ? 'text-rose-500' : 'text-zinc-500 dark:text-zinc-400'}`}>
                        {remaining < 0 && b.bucket !== 'savings' ? `−${formatINR(Math.abs(remaining), { masked })}` : `${formatINR(remaining, { masked })} left`}
                      </span>
                    </div>

                    <div className="relative h-2 rounded-full bg-zinc-100 dark:bg-white/[0.07]">
                      <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                      {isCurrentMonth && (
                        <div
                          title={`Calendar pace: ${Math.round(pacePct)}% (Day ${todayDay} of ${daysInMonth})`}
                          className="absolute top-[-3px] bottom-[-3px] w-[2px] rounded-full bg-zinc-900/70 dark:bg-white/80"
                          style={{ left: `${Math.min(99, Math.max(1, pacePct))}%` }}
                        />
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono pf-num text-zinc-500 dark:text-zinc-400">
                      <span className="text-zinc-900 dark:text-zinc-100 font-medium">{formatINR(spent, { masked })}</span>
                      <span>of {formatINR(b.limit, { masked })}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
          <Card className="overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <span>Category Envelopes ({month})</span>
              <span>Limit vs. Actual</span>
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {state.budgets.map((b) => {
                const spent = actuals.byCat.get(b.category) ?? 0;
                const remaining = b.limit - spent;
                const pct = b.limit > 0 ? Math.min(100, (spent / b.limit) * 100) : 0;
                const over = b.bucket !== 'savings' && spent > b.limit;
                const subs = b.subCategories ?? [];
                const isOpen = Boolean(expanded[b.id]);

                return (
                  <div key={b.id}>
                    <div className="px-5 py-[var(--cell-py,0.75rem)] space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpanded((prev) => ({ ...prev, [b.id]: !prev[b.id] }))}
                          className="flex items-start gap-2 text-left min-w-0 cursor-pointer"
                        >
                          <span className="mt-0.5 text-zinc-400 shrink-0">
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              <span className="truncate">{b.category}</span>
                              <span className="text-xs font-normal capitalize text-zinc-500 dark:text-zinc-400">
                                · {b.bucket} · {subs.length} sub
                              </span>
                              {b.sinkingFund && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400">
                                  Sinking Fund · {formatINR(b.limit * 12, { masked })}/yr
                                </span>
                              )}
                            </div>
                            {b.notes && <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{b.notes}</div>}
                          </div>
                        </button>

                        <div className="flex items-center justify-between sm:justify-end gap-4 pl-6 sm:pl-0">
                          <div className="font-mono tabular-nums text-xs text-left sm:text-right">
                            <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                              {formatINR(spent, { masked })}
                            </span>
                            <span className="text-zinc-400"> / {formatINR(b.limit, { masked })}</span>
                            <div className={over ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 dark:text-zinc-400'}>
                              {over
                                ? `Over by ${formatINR(Math.abs(remaining), { masked })}`
                                : `${formatINR(remaining, { masked })} left`}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Edit ${b.category}`}
                              onClick={() => setEditing(b)}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${b.category}`}
                              onClick={() => setDelItem(b)}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="pl-6">
                        <div className="relative h-2 w-full rounded-full bg-zinc-100 dark:bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full transition-all ${
                              over
                                ? 'bg-rose-500'
                                : isCurrentMonth && b.bucket !== 'savings' && (b.limit > 0 ? (spent / b.limit) * 100 : 0) > pacePct + 15
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                          {isCurrentMonth && (
                            <div
                              title={`Calendar pace: ${Math.round(pacePct)}% (Day ${todayDay} of ${daysInMonth})`}
                              className="absolute top-[-3px] bottom-[-3px] w-[2px] rounded-full bg-zinc-900/70 dark:bg-white/80"
                              style={{ left: `${Math.min(99, Math.max(1, pacePct))}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Expanded Sub-Category Rows */}
                    {isOpen && (
                      <div className="bg-zinc-50/70 dark:bg-zinc-950/60 border-t border-zinc-100 dark:border-zinc-800/80 divide-y divide-zinc-100 dark:divide-zinc-800/60">
                        {subs.length === 0 ? (
                          <div className="pl-11 pr-5 py-3 text-xs text-zinc-500 flex items-center justify-between">
                            <span>No sub-category limits defined yet.</span>
                            <button
                              type="button"
                              onClick={() => setEditing(b)}
                              className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline cursor-pointer"
                            >
                              Add sub-limits
                            </button>
                          </div>
                        ) : (
                          subs.map((sc) => {
                            const subSpent = actuals.bySub.get(`${b.category}::${sc.name}`) ?? 0;
                            const subRem = sc.limit - subSpent;
                            const subPct = sc.limit > 0 ? Math.min(100, (subSpent / sc.limit) * 100) : subSpent > 0 ? 100 : 0;
                            const subOver = b.bucket !== 'savings' && sc.limit > 0 && subSpent > sc.limit;
                            return (
                              <div key={sc.name} className="pl-11 pr-5 py-2.5 space-y-1.5">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                                  <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate">
                                    {sc.name}
                                  </span>
                                  <div className="font-mono tabular-nums">
                                    <span className="text-zinc-900 dark:text-zinc-100">
                                      {formatINR(subSpent, { masked })}
                                    </span>
                                    <span className="text-zinc-400"> / {formatINR(sc.limit, { masked })}</span>
                                    <span
                                      className={`ml-2 ${
                                        subOver ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 dark:text-zinc-400'
                                      }`}
                                    >
                                      {subOver
                                        ? `(${formatINR(-Math.abs(subRem), { masked })})`
                                        : `(${formatINR(subRem, { masked })} left)`}
                                    </span>
                                  </div>
                                </div>
                                <div className="h-1 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      subOver
                                        ? 'bg-red-600'
                                        : b.bucket === 'savings'
                                          ? 'bg-emerald-600'
                                          : 'bg-zinc-500 dark:bg-zinc-400'
                                    }`}
                                    style={{ width: `${subPct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
          )}
        </div>
      </ViewStateGate>

      <BudgetModal
        initial={editing}
        onClose={() => setEditing(null)}
        onSave={(b) => {
          upsertBudget(b);
          pushToast(editing?.id ? 'Envelope updated' : 'Envelope added', b.category, 'success');
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(delItem)}
        title="Delete budget envelope"
        message={`Remove monthly limit for "${delItem?.category ?? ''}" and its sub-categories?`}
        onCancel={() => setDelItem(null)}
        onConfirm={() => {
          if (!delItem) return;
          deleteBudget(delItem.id);
          pushToast('Envelope deleted', delItem.category, 'neutral');
        }}
      />
    </div>
  );
}

function BudgetModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<BudgetCategory> | null;
  onClose: () => void;
  onSave: (b: BudgetCategory) => void;
}) {
  const { state } = usePocketFi();
  const [category, setCategory] = useState('');
  const [bucket, setBucket] = useState<BudgetBucket>('needs');
  const [limit, setLimit] = useState('10000');
  const [notes, setNotes] = useState('');
  const [sinkingFund, setSinkingFund] = useState(false);
  const [subs, setSubs] = useState<SubCategoryBudget[]>([]);
  const [newSubName, setNewSubName] = useState('');
  const [newSubLimit, setNewSubLimit] = useState('2000');

  useEffect(() => {
    if (!initial) return;
    const defaultCat = initial.category ?? state.categories.find((c) => c.kind === 'expense')?.name ?? 'Food';
    setCategory(defaultCat);
    setBucket(initial.bucket ?? 'needs');
    setLimit(String(initial.limit ?? 10000));
    setNotes(initial.notes ?? '');
    setSinkingFund(Boolean(initial.sinkingFund));

    if (initial.subCategories && initial.subCategories.length > 0) {
      setSubs(initial.subCategories);
    } else if (!initial.id) {
      const parentDef = state.categories.find((c) => c.name === defaultCat);
      setSubs((parentDef?.subCategories ?? []).map((sc) => ({ name: sc, limit: 0 })));
    } else {
      setSubs([]);
    }
    setNewSubName('');
    setNewSubLimit('2000');
  }, [initial, state.categories]);

  const subsTotal = subs.reduce((s, sc) => s + Math.max(0, Number(sc.limit) || 0), 0);

  return (
    <Modal
      open={Boolean(initial)}
      onClose={onClose}
      title={initial?.id ? 'Edit Budget Envelope' : 'Add Budget Envelope'}
      description="Set parent category limit and optional nested sub-category caps."
      maxWidth="max-w-xl"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const finalLimit = Math.max(0, Number(limit) || subsTotal);
          if (!category.trim()) return;
          onSave({
            id: initial?.id ?? `bg_${Date.now()}`,
            category: category.trim(),
            bucket,
            limit: finalLimit,
            subCategories: subs.map((sc) => ({ name: sc.name.trim(), limit: Math.max(0, Number(sc.limit) || 0) })).filter((sc) => sc.name),
            sinkingFund,
            notes: notes.trim() || undefined,
          });
        }}
      >
        <Field label="Category Name">
          <Select
            value={category}
            onChange={(e) => {
              const nextCat = e.target.value;
              setCategory(nextCat);
              const def = state.categories.find((c) => c.name === nextCat);
              if (def?.bucket) setBucket(def.bucket);
              if (!initial?.id) {
                setSubs((def?.subCategories ?? []).map((sc) => ({ name: sc, limit: 0 })));
              }
            }}
          >
            {state.categories
              .filter((c) => c.kind !== 'income')
              .map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="50/30/20 Bucket">
            <Select value={bucket} onChange={(e) => setBucket(e.target.value as BudgetBucket)}>
              <option value="needs">Needs</option>
              <option value="wants">Wants</option>
              <option value="savings">Savings</option>
            </Select>
          </Field>
          <Field label="Category Total Limit (₹)">
            <Input
              type="number"
              min="0"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className="font-mono tabular-nums"
              required
            />
          </Field>
        </div>

        {/* Sub-category limits editor */}
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">Sub-Category Limits</span>
            <button
              type="button"
              disabled={subsTotal <= 0}
              onClick={() => setLimit(String(subsTotal))}
              className="font-mono text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer disabled:text-zinc-400 disabled:no-underline disabled:cursor-not-allowed"
            >
              Sum: {formatINR(subsTotal)} (Apply)
            </button>
          </div>

          <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
            {subs.map((sc, idx) => (
              <div key={`${sc.name}_${idx}`} className="flex items-center gap-2">
                <Input
                  value={sc.name}
                  onChange={(e) =>
                    setSubs((prev) => prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))
                  }
                  placeholder="Sub-category"
                  className="text-xs py-1.5"
                />
                <Input
                  type="number"
                  min="0"
                  value={sc.limit}
                  onChange={(e) =>
                    setSubs((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, limit: Number(e.target.value) || 0 } : item))
                    )
                  }
                  className="w-32 font-mono tabular-nums text-xs py-1.5"
                />
                <button
                  type="button"
                  aria-label="Remove sub-category limit"
                  onClick={() => setSubs((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <Input
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              placeholder="New sub-category..."
              className="text-xs py-1.5"
            />
            <Input
              type="number"
              min="0"
              value={newSubLimit}
              onChange={(e) => setNewSubLimit(e.target.value)}
              className="w-28 font-mono tabular-nums text-xs py-1.5"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!newSubName.trim()) return;
                setSubs((prev) => [...prev, { name: newSubName.trim(), limit: Math.max(0, Number(newSubLimit) || 0) }]);
                setNewSubName('');
                setNewSubLimit('2000');
              }}
            >
              Add
            </Button>
          </div>
        </div>

        <Field label="Notes (optional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Covers annual renewals or festivals" />
        </Field>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-3 py-2.5 text-xs cursor-pointer">
          <div>
            <div className="font-medium text-zinc-900 dark:text-zinc-100">Non-monthly sinking fund</div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Annualized target: <span className="font-mono pf-num">{formatINR(Math.max(0, Number(limit) || subsTotal) * 12)}/yr</span> (Insurance, Diwali, Travel)
            </div>
          </div>
          <input
            type="checkbox"
            checked={sinkingFund}
            onChange={(e) => setSinkingFund(e.target.checked)}
            className="rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600 h-4 w-4"
          />
        </label>
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save Envelope</Button>
        </div>
      </form>
    </Modal>
  );
}
