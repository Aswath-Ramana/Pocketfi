import React, { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import {
  Account,
  AccountType,
  AssetCategory,
  AssetHolding,
  AssetsTab,
  Liability,
  LiabilityType,
} from '../types';
import {
  ASSET_CATEGORY_LABELS,
  LIABILITY_TYPE_LABELS,
  formatDateShort,
  formatDateTimeShort,
  formatINR,
  formatINRCompact,
  formatPercent,
  todayISO,
} from '../utils/format';
import { computeEMI, computePortfolioSummary } from '../utils/finance';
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
  Textarea,
  ViewStateGate,
} from '../components/ui';

const ALLOC_COLORS = ['#059669', '#18181b', '#0284c7', '#d97706', '#52525b', '#71717a', '#a1a1aa', '#dc2626', '#0d9488', '#6366f1', '#be185d'];

const ALL_ASSET_CATEGORIES: AssetCategory[] = [
  'equity',
  'mutual_fund',
  'debt',
  'fd',
  'gold',
  'sgb',
  'epf_ppf',
  'ssy',
  'real_estate',
  'crypto',
  'cash',
];

function PriceStatusBadge({ status }: { status?: AssetHolding['priceStatus'] }) {
  const normalized = status ?? 'manual';
  const styles =
    normalized === 'fresh'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60'
      : normalized === 'stale'
        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60'
        : 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700';
  const label = normalized === 'fresh' ? 'Fresh' : normalized === 'stale' ? 'Stale' : 'Manual';
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium uppercase tracking-wide whitespace-nowrap shrink-0 ${styles}`}
    >
      {label}
    </span>
  );
}

export function AssetsPage() {
  const {
    state,
    route,
    navigate,
    dataViewMode,
    setDataViewMode,
    upsertAsset,
    deleteAsset,
    upsertAccount,
    deleteAccount,
    upsertLiability,
    deleteLiability,
    pushToast,
  } = usePocketFi();

  const tab: AssetsTab =
    route.hash === 'liabilities'
      ? 'liabilities'
      : route.hash === 'assets'
        ? 'assets'
        : 'accounts';
  const masked = state.profile.privacyMasked;

  const [assetCategoryFilter, setAssetCategoryFilter] = useState<'all' | AssetCategory>('all');
  const [accountModal, setAccountModal] = useState<Partial<Account> | null>(null);
  const [assetModal, setAssetModal] = useState<Partial<AssetHolding> | null>(null);
  const [snapshotAsset, setSnapshotAsset] = useState<AssetHolding | null>(null);
  const [liabilityModal, setLiabilityModal] = useState<Partial<Liability> | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ kind: AssetsTab; id: string; label: string } | null>(null);
  const [quickEditAccountId, setQuickEditAccountId] = useState<string | null>(null);
  const [quickEditValue, setQuickEditValue] = useState('');

  const portfolioSummary = useMemo(
    () => computePortfolioSummary(state.accounts, state.assets, state.liabilities),
    [state.accounts, state.assets, state.liabilities]
  );
  const totalAssets = portfolioSummary.totalAssets;
  const totalHoldings = portfolioSummary.holdingsValue;
  const totalBankCash = portfolioSummary.bankCashBalance;
  const totalCardDebt = portfolioSummary.creditCardDebt;
  const totalInvested = portfolioSummary.investedValue;
  const totalLiabilities = portfolioSummary.totalLiabilities;
  const netWorth = portfolioSummary.netWorth;
  const debtToAssetRatio = portfolioSummary.debtToAssetRatio;

  const liquidityBreakdown = useMemo(() => {
    const liquidCats = new Set<AssetCategory>(['cash']);
    const marketCats = new Set<AssetCategory>(['equity', 'mutual_fund', 'gold', 'sgb', 'crypto', 'debt']);
    let liquid = portfolioSummary.standaloneAccountBalances;
    let market = 0;
    let illiquid = 0;
    for (const a of state.assets) {
      if (liquidCats.has(a.category)) liquid += a.currentValue;
      else if (marketCats.has(a.category)) market += a.currentValue;
      else illiquid += a.currentValue;
    }
    const gross = Math.max(0, liquid + market + illiquid);
    return {
      liquid,
      market,
      illiquid,
      gross,
      liquidPct: gross > 0 ? (liquid / gross) * 100 : 0,
      marketPct: gross > 0 ? (market / gross) * 100 : 0,
      illiquidPct: gross > 0 ? (illiquid / gross) * 100 : 0,
    };
  }, [state.assets, portfolioSummary.standaloneAccountBalances]);
  const totalMonthlyEmi = useMemo(
    () => state.liabilities.filter((l) => l.type !== 'credit_card').reduce((s, l) => s + l.emi, 0),
    [state.liabilities]
  );

  const allocationData = useMemo(() => {
    const map = new Map<string, number>();
    state.assets.forEach((a) => map.set(a.category, (map.get(a.category) ?? 0) + a.currentValue));
    if (portfolioSummary.standaloneAccountBalances > 0) {
      map.set('bank_cash', (map.get('bank_cash') ?? 0) + portfolioSummary.standaloneAccountBalances);
    }
    return Array.from(map.entries())
      .map(([cat, value]) => ({
        name: cat === 'bank_cash' ? 'Bank & Cash' : (ASSET_CATEGORY_LABELS[cat] ?? cat),
        cat,
        value,
      }))
      .sort((a, b) => b.value - a.value);
  }, [state.assets, portfolioSummary.standaloneAccountBalances]);

  const unmirroredCardAccounts = useMemo(() => {
    const liabNames = new Set(state.liabilities.map((l) => l.name.trim().toLowerCase()));
    return state.accounts.filter(
      (a) => a.type === 'credit_card' && a.balance < 0 && !liabNames.has(a.name.trim().toLowerCase())
    );
  }, [state.accounts, state.liabilities]);

  const groupedLiabilities = useMemo(() => {
    const map = new Map<
      LiabilityType,
      {
        loans: Liability[];
        cardAccounts: Account[];
        total: number;
      }
    >();
    for (const l of state.liabilities) {
      const entry = map.get(l.type) ?? { loans: [], cardAccounts: [], total: 0 };
      entry.loans.push(l);
      entry.total += l.outstandingBalance;
      map.set(l.type, entry);
    }
    for (const acc of unmirroredCardAccounts) {
      const entry = map.get('credit_card') ?? { loans: [], cardAccounts: [], total: 0 };
      entry.cardAccounts.push(acc);
      entry.total += Math.abs(acc.balance);
      map.set('credit_card', entry);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].total - a[1].total);
  }, [state.liabilities, unmirroredCardAccounts]);

  const groupedAssets = useMemo(() => {
    const filtered =
      assetCategoryFilter === 'all'
        ? state.assets
        : state.assets.filter((a) => a.category === assetCategoryFilter);
    const map = new Map<AssetCategory, AssetHolding[]>();
    filtered.forEach((a) => {
      const list = map.get(a.category) ?? [];
      list.push(a);
      map.set(a.category, list);
    });
    return Array.from(map.entries());
  }, [state.assets, assetCategoryFilter]);

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      {/* Persistent Kubera-style Wealth & Liquidity Breakdown Bar */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Gross Assets</div>
            <div className="mt-1 font-mono pf-num text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-50">
              {formatINRCompact(totalAssets, { masked })}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Total Liabilities</div>
            <div className="mt-1 font-mono pf-num text-lg sm:text-xl font-semibold text-rose-600 dark:text-rose-400">
              {formatINRCompact(totalLiabilities, { masked })}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Net Worth</div>
            <div className={`mt-1 font-mono pf-num text-lg sm:text-xl font-semibold ${netWorth >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {formatINRCompact(netWorth, { masked })}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Debt-to-Asset</div>
            <div className="mt-1 font-mono pf-num text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-50">
              {debtToAssetRatio !== null ? formatPercent(debtToAssetRatio) : '—'}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-zinc-100 dark:bg-white/[0.06]">
            <div className="h-full bg-emerald-500" style={{ width: `${liquidityBreakdown.liquidPct}%` }} />
            <div className="h-full bg-sky-500" style={{ width: `${liquidityBreakdown.marketPct}%` }} />
            <div className="h-full bg-amber-500" style={{ width: `${liquidityBreakdown.illiquidPct}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-emerald-500" />
              Liquid Cash <strong className="font-mono pf-num text-zinc-900 dark:text-zinc-100">{formatINRCompact(liquidityBreakdown.liquid, { masked })}</strong> ({formatPercent(liquidityBreakdown.liquidPct)})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-sky-500" />
              Market Investments <strong className="font-mono pf-num text-zinc-900 dark:text-zinc-100">{formatINRCompact(liquidityBreakdown.market, { masked })}</strong> ({formatPercent(liquidityBreakdown.marketPct)})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-amber-500" />
              Locked / Illiquid <strong className="font-mono pf-num text-zinc-900 dark:text-zinc-100">{formatINRCompact(liquidityBreakdown.illiquid, { masked })}</strong> ({formatPercent(liquidityBreakdown.illiquidPct)})
            </span>
          </div>
        </div>
      </Card>

      {/* Top tab bar & CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs<AssetsTab>
          tabs={[
            { value: 'accounts', label: 'Accounts', count: state.accounts.length },
            { value: 'assets', label: 'Assets', count: state.assets.length },
            { value: 'liabilities', label: 'Liabilities', count: state.liabilities.length },
          ]}
          value={tab}
          onChange={(val) => navigate('/app/assets', val)}
        />
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/import')}>
            Import CSV
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (tab === 'accounts') setAccountModal({ type: 'bank', lastUpdated: todayISO(), reconciled: false });
              else if (tab === 'assets') setAssetModal({ category: 'mutual_fund', snapshotDate: todayISO() });
              else setLiabilityModal({ type: 'home_loan', nextDueDate: todayISO() });
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {tab === 'accounts' ? 'Add Account' : tab === 'assets' ? 'Add Holding' : 'Add Liability'}
          </Button>
        </div>
      </div>

      {/* ACCOUNTS TAB */}
      {tab === 'accounts' && (
        <ViewStateGate
          mode={dataViewMode}
          isEmpty={state.accounts.length === 0}
          emptyTitle="No accounts added yet"
          emptyDescription="Add bank accounts, cash/wallets, credit cards, or investment accounts manually, or import a statement."
          emptyActionLabel="Add First Account"
          onEmptyAction={() => setAccountModal({ type: 'bank', lastUpdated: todayISO(), reconciled: false })}
          onRetry={() => setDataViewMode('ready')}
        >
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <KpiCard label="Total Accounts" value={String(state.accounts.length)} sublabel="Linked locally" />
              <KpiCard label="Bank & Cash Balance" value={formatINR(totalBankCash, { masked })} sublabel="Liquid accounts" />
              <KpiCard label="Credit Card Dues" value={formatINR(totalCardDebt, { masked })} sublabel="Card balances" />
            </div>

            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-500">
                    <tr>
                      <th className="text-left px-4 py-3">Account</th>
                      <th className="text-left px-4 py-3">Institution</th>
                      <th className="text-left px-4 py-3">Type</th>
                      <th className="text-right px-4 py-3">Balance</th>
                      <th className="text-right px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {state.accounts.map((acc) => (
                      <tr key={acc.id}>
                        <td className="px-4 py-3">
                          <div className="font-medium">{acc.name}</div>
                          {acc.maskedNumber && (
                            <div className="text-xs font-mono text-zinc-500">{acc.maskedNumber}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">{acc.institution || '—'}</td>
                        <td className="px-4 py-3">
                          <span className="text-xs font-mono uppercase px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-700">
                            {acc.type.replace('_', ' ')}
                          </span>
                        </td>
                        <td className={`px-4 py-3 text-right font-mono pf-num font-medium relative ${acc.type === 'credit_card' && acc.balance < 0 ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                          {quickEditAccountId === acc.id ? (
                            <form
                              className="inline-flex items-center gap-1.5 justify-end"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const parsed = Number(quickEditValue);
                                if (Number.isFinite(parsed)) {
                                  upsertAccount({ ...acc, balance: parsed, lastUpdated: todayISO() });
                                  pushToast('Balance updated', `${acc.name} → ${formatINR(parsed)}`, 'success');
                                }
                                setQuickEditAccountId(null);
                              }}
                            >
                              <Input
                                type="number"
                                step="any"
                                autoFocus
                                value={quickEditValue}
                                onChange={(e) => setQuickEditValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setQuickEditAccountId(null);
                                }}
                                className="w-28 h-8 text-right font-mono pf-num text-xs"
                              />
                              <Button type="submit" size="sm" className="h-8 px-2">Save</Button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              title="Click to quick-update balance"
                              onClick={() => {
                                setQuickEditAccountId(acc.id);
                                setQuickEditValue(String(acc.balance));
                              }}
                              className="hover:text-emerald-600 dark:hover:text-emerald-400 underline-offset-4 hover:underline cursor-pointer"
                            >
                              {formatINR(acc.balance, { masked })}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button variant="ghost" size="sm" onClick={() => setAccountModal(acc)}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDel({ kind: 'accounts', id: acc.id, label: acc.name })}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-red-500" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </ViewStateGate>
      )}

      {/* ASSETS TAB */}
      {tab === 'assets' && (
        <ViewStateGate
          mode={dataViewMode}
          isEmpty={state.assets.length === 0}
          emptyTitle="No holdings recorded yet"
          emptyDescription="Add mutual funds, direct stocks, FDs, EPF/PPF, gold, or property manually, or import a holdings CSV."
          emptyActionLabel="Add First Holding"
          onEmptyAction={() => setAssetModal({ category: 'mutual_fund', snapshotDate: todayISO() })}
          onRetry={() => setDataViewMode('ready')}
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <KpiCard
                label="Total Assets"
                value={formatINR(totalAssets, { masked })}
                delta={formatINRCompact(totalAssets, { masked })}
                deltaTone="positive"
                sublabel="holdings + bank/cash"
              />
              <KpiCard
                label="Unrealized Gain"
                value={formatINR(totalHoldings - totalInvested, { showPlus: true, masked })}
                delta={totalInvested > 0 ? formatPercent(((totalHoldings - totalInvested) / totalInvested) * 100, { showPlus: true }) : '—'}
                deltaTone={totalHoldings - totalInvested >= 0 ? 'positive' : 'negative'}
                sublabel="vs invested cost"
              />
              <KpiCard
                label="Net Worth"
                value={formatINR(netWorth, { masked })}
                delta={debtToAssetRatio !== null ? `${formatPercent(debtToAssetRatio)} debt ratio` : `-${formatINRCompact(totalLiabilities, { masked })}`}
                deltaTone={netWorth >= 0 ? 'neutral' : 'negative'}
                sublabel="liabilities deducted"
              />
            </div>

            {/* Allocation Chart */}
            <Card className="p-[var(--card-pad,1.25rem)] grid grid-cols-1 md:grid-cols-5 gap-6 items-center">
              <div className="md:col-span-2 h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={allocationData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={84}
                      paddingAngle={2}
                    >
                      {allocationData.map((entry, idx) => (
                        <Cell key={entry.cat} fill={ALLOC_COLORS[idx % ALLOC_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: unknown) => formatINR(Number(v), { masked })} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="md:col-span-3 space-y-2.5">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Asset Class Allocation</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                  {allocationData.map((row, idx) => {
                    const pct = totalAssets > 0 ? (row.value / totalAssets) * 100 : 0;
                    return (
                      <div key={row.cat} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: ALLOC_COLORS[idx % ALLOC_COLORS.length] }}
                          />
                          <span className="truncate text-zinc-700 dark:text-zinc-300">{row.name}</span>
                        </span>
                        <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 shrink-0">
                          {formatPercent(pct)} · {formatINRCompact(row.value, { masked })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>

            {/* Category Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => setAssetCategoryFilter('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    assetCategoryFilter === 'all'
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  All ({state.assets.length})
                </button>
                {Array.from(
                  new Set([
                    ...ALL_ASSET_CATEGORIES,
                    ...state.assets.map((a) => a.category),
                  ])
                )
                  .filter((cat) => {
                    const count = state.assets.filter((a) => a.category === cat).length;
                    return count > 0 || assetCategoryFilter === cat;
                  })
                  .map((cat) => {
                  const count = state.assets.filter((a) => a.category === cat).length;
                  const active = assetCategoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setAssetCategoryFilter(cat)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : count > 0
                            ? 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                            : 'border-zinc-200/70 dark:border-zinc-800/70 text-zinc-400 dark:text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      {ASSET_CATEGORY_LABELS[cat] ?? cat}
                      {count > 0 && (
                        <span className="ml-1 font-mono tabular-nums opacity-80">{count}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grouped Holdings */}
            {groupedAssets.length === 0 ? (
              <Card className="p-8 text-center space-y-3">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  No holdings in {ASSET_CATEGORY_LABELS[assetCategoryFilter]} yet
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Add a {ASSET_CATEGORY_LABELS[assetCategoryFilter]} holding to track its valuation and pricing status here.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <Button variant="secondary" size="sm" onClick={() => setAssetCategoryFilter('all')}>
                    Show All
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      setAssetModal({
                        category: assetCategoryFilter === 'all' ? 'mutual_fund' : assetCategoryFilter,
                        snapshotDate: todayISO(),
                        priceStatus: 'manual',
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add {ASSET_CATEGORY_LABELS[assetCategoryFilter]}
                  </Button>
                </div>
              </Card>
            ) : (
            <div className="space-y-4">
              {groupedAssets.map(([cat, items]) => {
                const catTotal = items.reduce((s, a) => s + a.currentValue, 0);
                return (
                  <Card key={cat} className="overflow-hidden">
                    <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {ASSET_CATEGORY_LABELS[cat] ?? cat} · {items.length}
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatINR(catTotal, { masked })}
                      </span>
                    </div>
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {items.map((h) => {
                        const gain = h.currentValue - h.investedValue;
                        const gainPct = h.investedValue > 0 ? (gain / h.investedValue) * 100 : null;
                        const sourceLabel = h.priceSource || 'Manual entry';
                        const pricedTimestamp = formatDateTimeShort(h.pricedAt ?? h.snapshotDate);
                        return (
                          <div
                            key={h.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-[var(--cell-py,0.75rem)] hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                          >
                            <button
                              type="button"
                              onClick={() => setSnapshotAsset(h)}
                              className="text-left min-w-0 cursor-pointer"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                  {h.name}
                                </span>
                                <PriceStatusBadge status={h.priceStatus} />
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                                {h.symbol && <span className="font-mono">{h.symbol} ·</span>}
                                <span className="tabular-nums">{h.units} units</span>
                                <span>·</span>
                                <span>{sourceLabel}</span>
                                <span>·</span>
                                <span className="tabular-nums">Priced {pricedTimestamp}</span>
                              </div>
                            </button>
                            <div className="flex items-center justify-between sm:justify-end gap-4">
                              <div className="text-left sm:text-right">
                                <div className="font-mono tabular-nums text-sm font-medium text-zinc-900 dark:text-zinc-100">
                                  {formatINR(h.currentValue, { masked })}
                                </div>
                                <div
                                  className={`font-mono tabular-nums text-xs ${
                                    gain >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  {formatINRCompact(gain, { showPlus: true, masked })} ({formatPercent(gainPct, { showPlus: true })})
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Edit ${h.name}`}
                                  onClick={() => setAssetModal(h)}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${h.name}`}
                                  onClick={() => setConfirmDel({ kind: 'assets', id: h.id, label: h.name })}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                );
              })}
            </div>
            )}
          </div>
        </ViewStateGate>
      )}

      {/* LIABILITIES TAB */}
      {tab === 'liabilities' && (
        <ViewStateGate
          mode={dataViewMode}
          isEmpty={state.liabilities.length === 0 && unmirroredCardAccounts.length === 0}
          emptyTitle="Zero liabilities tracked"
          emptyDescription="Add home loans, car loans, personal loans, or card balances to calculate true net worth."
          emptyActionLabel="Add Liability"
          onEmptyAction={() => setLiabilityModal({ type: 'home_loan', nextDueDate: todayISO() })}
          onRetry={() => setDataViewMode('ready')}
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <KpiCard
                label="Total Outstanding"
                value={formatINR(totalLiabilities, { masked })}
                delta={`${state.liabilities.length} active`}
                deltaTone="neutral"
              />
              <KpiCard
                label="Debt-to-Asset Ratio"
                value={debtToAssetRatio !== null ? formatPercent(debtToAssetRatio) : '—'}
                sublabel="vs assets + bank/cash"
              />
              <KpiCard
                label="Monthly Loan EMIs"
                value={formatINR(totalMonthlyEmi, { masked })}
                sublabel="excludes revolving cards"
              />
              <KpiCard
                label="Weighted Avg APR"
                value={
                  totalLiabilities > 0
                    ? formatPercent(
                        state.liabilities.reduce((s, l) => s + l.interestRate * l.outstandingBalance, 0) / totalLiabilities
                      )
                    : '—'
                }
                sublabel="across balances"
              />
            </div>

            <div className="space-y-5">
              {groupedLiabilities.map(([typeKey, group]) => {
                const count = group.loans.length + group.cardAccounts.length;
                return (
                  <div key={typeKey} className="space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                      <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        {LIABILITY_TYPE_LABELS[typeKey] ?? typeKey}{' '}
                        <span className="font-mono font-normal text-zinc-400">· {count}</span>
                      </div>
                      <div className="font-mono pf-num text-xs font-semibold text-rose-600 dark:text-rose-400">
                        {formatINR(group.total, { masked })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {group.loans.map((l) => {
                        const repaidPct = l.principal > 0 ? Math.max(0, Math.min(100, ((l.principal - l.outstandingBalance) / l.principal) * 100)) : 0;
                        return (
                          <Card key={l.id} className="p-[var(--card-pad,1.25rem)] space-y-4">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{l.name}</h3>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                  {l.lender} · {LIABILITY_TYPE_LABELS[l.type]} · {l.interestRate}% APR
                                </p>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setLiabilityModal(l)}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDel({ kind: 'liabilities', id: l.id, label: l.name })}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="flex items-baseline justify-between">
                              <span className="font-mono pf-num text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                                {formatINR(l.outstandingBalance, { masked })}
                              </span>
                              <span className="font-mono pf-num text-xs text-zinc-500 dark:text-zinc-400">
                                EMI {formatINR(l.emi, { masked })}
                              </span>
                            </div>

                            <div className="space-y-1">
                              <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                                <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${repaidPct}%` }} />
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                                <span className="font-mono pf-num">{Math.round(repaidPct)}% repaid</span>
                                <span>{l.tenureMonthsRemaining} mo left · Due {formatDateShort(l.nextDueDate)}</span>
                              </div>
                            </div>
                          </Card>
                        );
                      })}

                      {group.cardAccounts.map((acc) => (
                        <Card key={`card_acc_${acc.id}`} className="p-[var(--card-pad,1.25rem)] space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{acc.name}</h3>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                {acc.institution || 'Card'} · Linked from Accounts
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => navigate('/app/assets', 'accounts')}
                              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                            >
                              Edit in Accounts
                            </button>
                          </div>
                          <div className="font-mono pf-num text-xl font-semibold text-rose-600 dark:text-rose-400">
                            {formatINR(Math.abs(acc.balance), { masked })}
                          </div>
                        </Card>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </ViewStateGate>
      )}

      {/* Holding Snapshot Modal */}
      <Modal
        open={Boolean(snapshotAsset)}
        onClose={() => setSnapshotAsset(null)}
        title={snapshotAsset?.name ?? 'Holding Snapshot'}
        description={snapshotAsset ? `${ASSET_CATEGORY_LABELS[snapshotAsset.category] ?? snapshotAsset.category} · ${snapshotAsset.symbol ?? 'Manual Holding'}` : ''}
      >
        {snapshotAsset && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Current Value</div>
                <div className="font-mono tabular-nums text-lg font-semibold">{formatINR(snapshotAsset.currentValue, { masked })}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Invested Value</div>
                <div className="font-mono tabular-nums text-lg font-semibold">{formatINR(snapshotAsset.investedValue, { masked })}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Units</div>
                <div className="font-mono tabular-nums">{snapshotAsset.units}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Avg Cost</div>
                <div className="font-mono tabular-nums">{formatINR(snapshotAsset.avgCost, { masked })}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Price Status</div>
                <div className="mt-1 flex items-center gap-2">
                  <PriceStatusBadge status={snapshotAsset.priceStatus} />
                  <span className="text-xs text-zinc-600 dark:text-zinc-400">
                    {snapshotAsset.priceSource || 'Manual entry'}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Priced At</div>
                <div className="font-mono tabular-nums text-xs text-zinc-700 dark:text-zinc-300 mt-1">
                  {formatDateTimeShort(snapshotAsset.pricedAt ?? snapshotAsset.snapshotDate)}
                </div>
              </div>
            </div>
            {snapshotAsset.notes && (
              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400">
                {snapshotAsset.notes}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => {
                  const target = snapshotAsset;
                  setSnapshotAsset(null);
                  setAssetModal(target);
                }}
              >
                Edit Holding
              </Button>
              <Button onClick={() => setSnapshotAsset(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Asset Add/Edit Modal */}
      <AssetFormModal
        initial={assetModal}
        onClose={() => setAssetModal(null)}
        onSave={(asset) => {
          upsertAsset(asset);
          pushToast(assetModal?.id ? 'Holding updated' : 'Holding added', asset.name, 'success');
          setAssetModal(null);
        }}
      />

      {/* Account Add/Edit Modal */}
      <AccountFormModal
        initial={accountModal}
        onClose={() => setAccountModal(null)}
        onSave={(acc) => {
          upsertAccount(acc);
          pushToast(accountModal?.id ? 'Account updated' : 'Account added', acc.name, 'success');
          setAccountModal(null);
        }}
      />

      {/* Liability Add/Edit Modal */}
      <LiabilityFormModal
        initial={liabilityModal}
        onClose={() => setLiabilityModal(null)}
        onSave={(li) => {
          upsertLiability(li);
          pushToast(liabilityModal?.id ? 'Liability updated' : 'Liability added', li.name, 'success');
          setLiabilityModal(null);
        }}
      />

      {/* Confirm Delete */}
      <ConfirmDialog
        open={Boolean(confirmDel)}
        title="Confirm deletion"
        message={`Remove "${confirmDel?.label ?? ''}" from your local PocketFi records?`}
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => {
          if (!confirmDel) return;
          if (confirmDel.kind === 'accounts') deleteAccount(confirmDel.id);
          else if (confirmDel.kind === 'assets') deleteAsset(confirmDel.id);
          else deleteLiability(confirmDel.id);
          pushToast('Record deleted', confirmDel.label, 'neutral');
        }}
      />
    </div>
  );
}

function AccountFormModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<Account> | null;
  onClose: () => void;
  onSave: (a: Account) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [classification, setClassification] = useState<'asset' | 'liability'>(
    initial?.type === 'credit_card' ? 'liability' : 'asset'
  );
  const [type, setType] = useState<AccountType>(initial?.type ?? 'bank');
  const [institution, setInstitution] = useState(initial?.institution ?? '');
  const [maskedNumber, setMaskedNumber] = useState(initial?.maskedNumber ?? '');
  const [balance, setBalance] = useState(
    String(initial?.type === 'credit_card' ? Math.abs(initial?.balance ?? 0) : (initial?.balance ?? 0))
  );
  const [reconciled, setReconciled] = useState(Boolean(initial?.reconciled));
  const [notes, setNotes] = useState(initial?.notes ?? '');

  React.useEffect(() => {
    if (!initial) return;
    const isInitialLiab = initial.type === 'credit_card';
    setName(initial.name ?? '');
    setClassification(isInitialLiab ? 'liability' : 'asset');
    setType(initial.type ?? 'bank');
    setInstitution(initial.institution ?? '');
    setMaskedNumber(initial.maskedNumber ?? '');
    setBalance(String(isInitialLiab ? Math.abs(initial.balance ?? 0) : (initial.balance ?? 0)));
    setReconciled(Boolean(initial.reconciled));
    setNotes(initial.notes ?? '');
  }, [initial]);

  if (!initial) return null;

  const isLiability = classification === 'liability';
  const isCard = isLiability || type === 'credit_card';
  const isBank = !isLiability && type === 'bank';
  const isInvestment = !isLiability && type === 'investment';

  const switchClassification = (next: 'asset' | 'liability') => {
    setClassification(next);
    if (next === 'liability') {
      setType('credit_card');
    } else if (type === 'credit_card') {
      setType('bank');
    }
  };

  return (
    <Modal
      open={Boolean(initial)}
      onClose={onClose}
      title={initial.id ? 'Edit Account' : 'Add Account'}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const rawAmount = Math.abs(Number(balance) || 0);
          const signedBalance = isLiability
            ? -rawAmount
            : (Number(balance) || 0);
          onSave({
            id: initial.id ?? `acc_${Date.now()}`,
            name: name.trim(),
            type: isLiability ? 'credit_card' : type,
            institution: institution.trim() || (!isLiability && type === 'wallet' ? 'Cash' : '—'),
            maskedNumber: maskedNumber.trim(),
            balance: signedBalance,
            lastUpdated: todayISO(),
            reconciled,
            notes: notes.trim() || undefined,
          });
        }}
      >
        {/* Asset vs Liability switch */}
        <Field label="Account Classification">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#090d12] p-1">
            <button
              type="button"
              onClick={() => switchClassification('asset')}
              className={`py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                !isLiability
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Asset Account
            </button>
            <button
              type="button"
              onClick={() => switchClassification('liability')}
              className={`py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                isLiability
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Liability Account
            </button>
          </div>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Account Type">
            <Select
              value={isLiability ? 'credit_card' : type}
              onChange={(e) => {
                const nextType = e.target.value as AccountType;
                setType(nextType);
                if (nextType === 'credit_card') setClassification('liability');
              }}
            >
              {isLiability ? (
                <option value="credit_card">Credit Card / Revolving Debt</option>
              ) : (
                <>
                  <option value="bank">Bank Account</option>
                  <option value="wallet">Cash / Wallet</option>
                  <option value="investment">Investment (FD / RD / Chit / Demat)</option>
                </>
              )}
            </Select>
          </Field>
          <Field label="Account Name">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isLiability ? 'e.g. HDFC Regalia Card' : 'e.g. ICICI Savings'}
              required
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(isBank || isCard || isInvestment) && (
            <Field label={isCard ? 'Card Issuer / Lender' : isInvestment ? 'Provider / Broker' : 'Bank Name'}>
              <Input
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder={isCard ? 'e.g. HDFC / ICICI' : isInvestment ? 'e.g. CUB / Post Office / Zerodha' : 'e.g. ICICI Bank'}
              />
            </Field>
          )}
          {(isBank || isCard) && (
            <Field label={isCard ? 'Last 4 Digits' : 'Masked Account No.'}>
              <Input
                value={maskedNumber}
                onChange={(e) => setMaskedNumber(e.target.value)}
                placeholder="XXXX1234"
                className="font-mono"
              />
            </Field>
          )}
        </div>

        <Field
          label={
            isCard
              ? 'Outstanding Due (₹)'
              : isInvestment
                ? 'Current Value (₹)'
                : 'Current Balance (₹)'
          }
          hint={
            isCard
              ? 'Stored as debt and automatically deducted from Net Worth.'
              : 'Included in Gross Assets & Liquid Cash totals.'
          }
        >
          <Input
            type="number"
            step="0.01"
            value={balance}
            onChange={(e) => setBalance(e.target.value)}
            className="font-mono pf-num"
            required
          />
        </Field>

        <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
          <input
            type="checkbox"
            checked={reconciled}
            onChange={(e) => setReconciled(e.target.checked)}
            className="rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
          />
          Balance reconciled with latest statement
        </label>

        <Field label="Notes (optional)">
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional details..." />
        </Field>

        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save Account</Button>
        </div>
      </form>
    </Modal>
  );
}

function AssetFormModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<AssetHolding> | null;
  onClose: () => void;
  onSave: (a: AssetHolding) => void;
}) {
  const { state } = usePocketFi();
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<AssetCategory>(initial?.category ?? 'mutual_fund');
  const [accountId, setAccountId] = useState(initial?.accountId ?? state.accounts[0]?.id ?? 'acc_zerodha');
  const [units, setUnits] = useState(String(initial?.units ?? 1));
  const [invested, setInvested] = useState(String(initial?.investedValue ?? ''));
  const [current, setCurrent] = useState(String(initial?.currentValue ?? ''));
  const [notes, setNotes] = useState(initial?.notes ?? '');

  React.useEffect(() => {
    if (!initial) return;
    setName(initial.name ?? '');
    setCategory(initial.category ?? 'mutual_fund');
    setAccountId(initial.accountId ?? state.accounts[0]?.id ?? 'acc_zerodha');
    setUnits(String(initial.units ?? 1));
    setInvested(initial.investedValue ? String(initial.investedValue) : '');
    setCurrent(initial.currentValue ? String(initial.currentValue) : '');
    setNotes(initial.notes ?? '');
  }, [initial, state.accounts]);

  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={initial?.id ? 'Edit Holding' : 'Add Holding'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const u = Math.max(0.01, Number(units) || 1);
          const inv = Math.max(0, Number(invested) || 0);
          const cur = Math.max(0, Number(current) || 0);
          if (!name.trim()) return;
          onSave({
            id: initial?.id ?? `as_${Date.now()}`,
            name: name.trim(),
            symbol: initial?.symbol,
            category,
            accountId,
            units: u,
            avgCost: u > 0 ? Math.round((inv / u) * 100) / 100 : 0,
            investedValue: inv,
            currentValue: cur,
            snapshotDate: initial?.snapshotDate ?? todayISO(),
            priceSource: initial?.priceSource ?? 'Manual entry',
            pricedAt: initial?.pricedAt ?? new Date().toISOString(),
            priceStatus: initial?.priceStatus ?? 'manual',
            notes: notes.trim() || undefined,
          });
        }}
      >
        <Field label="Holding Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. UTI Nifty 50 Index Direct" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as AssetCategory)}>
              {Object.entries(ASSET_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Units">
            <Input type="number" step="0.01" value={units} onChange={(e) => setUnits(e.target.value)} className="font-mono tabular-nums" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Invested Value (₹)">
            <Input type="number" value={invested} onChange={(e) => setInvested(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
          <Field label="Current Value (₹)">
            <Input type="number" value={current} onChange={(e) => setCurrent(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
        </div>
        {Number(units) > 0 && Number(invested) > 0 && (
          <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            Est. avg unit cost: {formatINR(Number(invested) / Math.max(0.01, Number(units)), { showDecimals: true })}
            {Number(current) > 0
              ? ` · Current NAV/price: ${formatINR(Number(current) / Math.max(0.01, Number(units)), { showDecimals: true })}`
              : ''}
          </p>
        )}
        <Field label="Account">
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notes (optional)">
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save Holding</Button>
        </div>
      </form>
    </Modal>
  );
}

function LiabilityFormModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<Liability> | null;
  onClose: () => void;
  onSave: (l: Liability) => void;
}) {
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [type, setType] = useState<LiabilityType>('home_loan');
  const [principal, setPrincipal] = useState('');
  const [balance, setBalance] = useState('');
  const [rate, setRate] = useState('8.5');
  const [emi, setEmi] = useState('');
  const [tenure, setTenure] = useState('120');
  const [dueDay, setDueDay] = useState('5');

  const suggestedEmi = useMemo(() => {
    const p = Number(balance) || Number(principal) || 0;
    const r = Number(rate) || 0;
    const t = Number(tenure) || 0;
    if (p <= 0 || t <= 0) return 0;
    return computeEMI(p, r, t);
  }, [balance, principal, rate, tenure]);

  React.useEffect(() => {
    if (!initial) return;
    setName(initial.name ?? '');
    setLender(initial.lender ?? '');
    setType(initial.type ?? 'home_loan');
    setPrincipal(initial.principal ? String(initial.principal) : '');
    setBalance(initial.outstandingBalance ? String(initial.outstandingBalance) : '');
    setRate(String(initial.interestRate ?? 8.5));
    setEmi(initial.emi ? String(initial.emi) : '');
    setTenure(String(initial.tenureMonthsRemaining ?? 120));
    const dayPart = initial.nextDueDate ? Number(initial.nextDueDate.slice(8, 10)) : 5;
    setDueDay(String(Number.isFinite(dayPart) && dayPart >= 1 && dayPart <= 28 ? dayPart : 5));
  }, [initial]);

  const computeNextDueDate = (dayRaw: string): string => {
    const day = Math.max(1, Math.min(28, Number(dayRaw) || 5));
    const now = new Date();
    const y = now.getDate() >= day ? (now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear()) : now.getFullYear();
    const m = now.getDate() >= day ? ((now.getMonth() + 1) % 12) + 1 : now.getMonth() + 1;
    return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={initial?.id ? 'Edit Liability' : 'Add Liability'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave({
            id: initial?.id ?? `li_${Date.now()}`,
            name: name.trim(),
            lender: lender.trim() || 'Bank',
            type,
            principal: Number(principal) || Number(balance) || 0,
            outstandingBalance: Number(balance) || 0,
            interestRate: Number(rate) || 0,
            emi: Number(emi) || 0,
            tenureMonthsRemaining: Math.max(1, Number(tenure) || 1),
            nextDueDate: computeNextDueDate(dueDay),
          });
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HDFC Home Loan" required />
          </Field>
          <Field label="Lender">
            <Input value={lender} onChange={(e) => setLender(e.target.value)} placeholder="e.g. HDFC Bank" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as LiabilityType)}>
              {Object.entries(LIABILITY_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Interest Rate (% APR)">
            <Input type="number" step="0.05" value={rate} onChange={(e) => setRate(e.target.value)} className="font-mono tabular-nums" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Original Principal (₹)">
            <Input type="number" value={principal} onChange={(e) => setPrincipal(e.target.value)} className="font-mono tabular-nums" />
          </Field>
          <Field label="Outstanding Balance (₹)">
            <Input type="number" value={balance} onChange={(e) => setBalance(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Monthly EMI (₹)">
            <Input type="number" value={emi} onChange={(e) => setEmi(e.target.value)} className="font-mono tabular-nums" />
          </Field>
          <Field label="Tenure (months)">
            <Input type="number" value={tenure} onChange={(e) => setTenure(e.target.value)} className="font-mono tabular-nums" />
          </Field>
          <Field label="Due Day (1–28)">
            <Input type="number" min={1} max={28} value={dueDay} onChange={(e) => setDueDay(e.target.value)} className="font-mono tabular-nums" />
          </Field>
        </div>
        {suggestedEmi > 0 && type !== 'credit_card' && (
          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="font-mono">Est. EMI from balance/rate/tenure: {formatINR(suggestedEmi)}/mo</span>
            <button
              type="button"
              onClick={() => setEmi(String(suggestedEmi))}
              className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Use estimate
            </button>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save Liability</Button>
        </div>
      </form>
    </Modal>
  );
}
