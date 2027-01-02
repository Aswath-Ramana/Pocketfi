import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp, Edit3, Plus, Trash2 } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { AssetCategory, Goal, GoalsTab } from '../types';
import { computePortfolioSummary, computeRequiredMonthlySIP, getFireOutcomeStatus, runFireMonteCarlo } from '../utils/finance';
import {
  ASSET_CATEGORY_LABELS,
  formatDateShort,
  formatINR,
  formatINRCompact,
  formatPercent,
  monthsUntil,
} from '../utils/format';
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

export function GoalsFirePage() {
  const {
    state,
    route,
    navigate,
    dataViewMode,
    setDataViewMode,
    upsertGoal,
    deleteGoal,
    updateFireFacts,
    pushToast,
  } = usePocketFi();

  const tab: GoalsTab = route.path === '/app/fire' ? 'fire' : 'goals';
  const masked = state.profile.privacyMasked;

  const [goalModal, setGoalModal] = useState<Partial<Goal> | null>(null);
  const [delGoal, setDelGoal] = useState<Goal | null>(null);
  const [expandedOutcome, setExpandedOutcome] = useState<string | null>('Most Likely Path');
  const [scaleMode, setScaleMode] = useState<'capped' | 'log'>('log');

  const portfolio = useMemo(
    () => computePortfolioSummary(state.accounts, state.assets, state.liabilities),
    [state.accounts, state.assets, state.liabilities]
  );
  const hasUserPortfolioData = portfolio.totalAssets > 0 || state.transactions.length > 0;
  const effectiveFireFacts = useMemo(() => {
    const usePortfolioCorpus = state.fireFacts.currentCorpus === 0 && portfolio.totalAssets > 0;
    const avgExpenseFromTx = (() => {
      const expTxs = state.transactions.filter((t) => t.type === 'expense' && !t.exempt);
      if (expTxs.length === 0) return 0;
      const total = expTxs.reduce((s, t) => s + t.amount, 0);
      const months = Math.max(1, new Set(expTxs.map((t) => t.date.slice(0, 7))).size);
      return Math.round(total / months);
    })();
    const useTxExpense = state.fireFacts.monthlyExpenses === 0 && avgExpenseFromTx > 0;
    return {
      ...state.fireFacts,
      currentCorpus: usePortfolioCorpus ? Math.round(portfolio.totalAssets) : state.fireFacts.currentCorpus,
      monthlyExpenses: useTxExpense ? avgExpenseFromTx : state.fireFacts.monthlyExpenses,
    };
  }, [state.fireFacts, portfolio.totalAssets, state.transactions]);

  const simulation = useMemo(() => runFireMonteCarlo(effectiveFireFacts), [effectiveFireFacts]);

  const yMaxP90 = useMemo(() => {
    const maxP90 = Math.max(...simulation.fanSeries.map((pt) => pt.p90), simulation.targetFireCorpus, 1);
    return Math.ceil(maxP90 * 1.1);
  }, [simulation.fanSeries, simulation.targetFireCorpus]);

  const chartData = useMemo(() => {
    if (scaleMode === 'log') {
      return simulation.fanSeries.map((pt) => ({
        ...pt,
        p10: Math.max(1000, pt.p10),
        p50: Math.max(1000, pt.p50),
        p90: Math.max(1000, pt.p90),
      }));
    }
    return simulation.fanSeries;
  }, [simulation.fanSeries, scaleMode]);

  const medianOutcomeStatus = getFireOutcomeStatus(
    simulation.projectedMedianAtRetirement,
    simulation.targetFireCorpus
  );

  // Boosted +₹10,000/mo SIP scenario for 2-column compare card
  const boostedSimulation = useMemo(
    () =>
      runFireMonteCarlo({
        ...effectiveFireFacts,
        monthlySip: effectiveFireFacts.monthlySip + 10000,
      }),
    [effectiveFireFacts]
  );

  // Visual milestone pins (active Goals + Loan Payoff age)
  const milestonePins = useMemo(() => {
    const thisYear = new Date().getFullYear();
    const curAge = effectiveFireFacts.currentAge;
    const maxAge = effectiveFireFacts.lifeExpectancy;
    const pins: { age: number; label: string; color: string }[] = [];
    const usedAges = new Set<number>([effectiveFireFacts.targetRetirementAge]);
    const isTooClose = (candidate: number) =>
      Array.from(usedAges).some((a) => Math.abs(a - candidate) < 3);

    for (const g of state.goals.slice(0, 2)) {
      const targetYear = Number(g.targetDate?.slice(0, 4));
      if (!Number.isFinite(targetYear) || targetYear <= thisYear) continue;
      const gAge = curAge + (targetYear - thisYear);
      if (gAge >= curAge + 3 && gAge < maxAge && !isTooClose(gAge)) {
        usedAges.add(gAge);
        pins.push({
          age: gAge,
          label: g.name.length > 12 ? `${g.name.slice(0, 11)}…` : g.name,
          color: '#0ea5e9',
        });
      }
    }
    const maxLoanMonths = state.liabilities.reduce((m, l) => Math.max(m, l.tenureMonthsRemaining || 0), 0);
    if (maxLoanMonths > 12) {
      const payoffAge = curAge + Math.round(maxLoanMonths / 12);
      if (payoffAge >= curAge + 3 && payoffAge < maxAge && !isTooClose(payoffAge)) {
        usedAges.add(payoffAge);
        pins.push({ age: payoffAge, label: 'Debt-free', color: '#10b981' });
      }
    }
    return pins;
  }, [state.goals, state.liabilities, effectiveFireFacts.currentAge, effectiveFireFacts.lifeExpectancy, effectiveFireFacts.targetRetirementAge]);

  const investmentAlloc = useMemo(() => {
    const liquidCats: AssetCategory[] = ['equity', 'mutual_fund', 'debt', 'fd', 'gold', 'epf_ppf', 'cash'];
    const filtered = state.assets.filter((a) => liquidCats.includes(a.category));
    const total = filtered.reduce((s, a) => s + a.currentValue, 0);
    const map = new Map<AssetCategory, number>();
    filtered.forEach((a) => map.set(a.category, (map.get(a.category) ?? 0) + a.currentValue));
    return {
      total,
      rows: Array.from(map.entries())
        .map(([cat, value]) => ({
          cat,
          label: ASSET_CATEGORY_LABELS[cat],
          value,
          pct: total > 0 ? (value / total) * 100 : 0,
        }))
        .sort((a, b) => b.value - a.value),
    };
  }, [state.assets]);

  const totalGoalTarget = useMemo(() => state.goals.reduce((s, g) => s + g.targetAmount, 0), [state.goals]);
  const totalGoalSaved = useMemo(() => state.goals.reduce((s, g) => s + g.currentSaved, 0), [state.goals]);

  return (
    <div className="space-y-[var(--section-gap,1.5rem)] pb-24">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs<GoalsTab>
          tabs={[
            { value: 'goals', label: 'Goals', count: state.goals.length },
            { value: 'fire', label: 'FIRE Planner' },
          ]}
          value={tab}
          onChange={(val) => navigate(val === 'fire' ? '/app/fire' : '/app/goals')}
        />
        {tab === 'goals' && (
          <Button
            size="sm"
            onClick={() =>
              setGoalModal({
                priority: 'medium',
                expectedReturn: 10,
                targetDate: '2029-12-31',
                linkedAssetCategory: 'mutual_fund',
              })
            }
          >
            <Plus className="h-3.5 w-3.5" />
            Add Goal
          </Button>
        )}
      </div>

      {/* GOALS TAB */}
      {tab === 'goals' && (
        <ViewStateGate
          mode={dataViewMode}
          isEmpty={state.goals.length === 0}
          emptyTitle="No financial goals created"
          emptyDescription="Define target amounts, dates, and expected returns to calculate required monthly SIPs."
          emptyActionLabel="Create First Goal"
          onEmptyAction={() =>
            setGoalModal({
              priority: 'high',
              expectedReturn: 10,
              targetDate: '2029-12-31',
              linkedAssetCategory: 'mutual_fund',
            })
          }
          onRetry={() => setDataViewMode('ready')}
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <KpiCard label="Total Goal Targets" value={formatINRCompact(totalGoalTarget, { masked })} sublabel={formatINR(totalGoalTarget, { masked })} />
              <KpiCard
                label="Total Funded"
                value={formatINRCompact(totalGoalSaved, { masked })}
                delta={totalGoalTarget > 0 ? formatPercent((totalGoalSaved / totalGoalTarget) * 100) : '—'}
                deltaTone="positive"
              />
              <KpiCard
                label="Combined Required SIP"
                value={formatINR(
                  state.goals.reduce(
                    (s, g) => s + computeRequiredMonthlySIP(g.targetAmount, g.currentSaved, monthsUntil(g.targetDate), g.expectedReturn),
                    0
                  ),
                  { masked }
                )}
                sublabel="per month across goals"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {state.goals.map((g) => {
                const pct = g.targetAmount > 0 ? Math.min(100, (g.currentSaved / g.targetAmount) * 100) : 0;
                const months = monthsUntil(g.targetDate);
                const reqSip = computeRequiredMonthlySIP(g.targetAmount, g.currentSaved, months, g.expectedReturn);
                return (
                  <Card key={g.id} className="p-[var(--card-pad,1.25rem)] space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">{g.name}</h3>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 capitalize">
                          {g.category} · {g.priority} priority · {ASSET_CATEGORY_LABELS[g.linkedAssetCategory]}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setGoalModal(g)}
                          className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDelGoal(g)}
                          className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="font-mono tabular-nums text-base font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatINR(g.currentSaved, { masked })}
                        </span>
                        <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          of {formatINR(g.targetAmount, { masked })} ({Math.round(pct)}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-zinc-500 dark:text-zinc-400">Target Date</span>
                        <div className="font-mono tabular-nums font-medium mt-0.5">{formatDateShort(g.targetDate)}</div>
                      </div>
                      <div>
                        <span className="text-zinc-500 dark:text-zinc-400">Est. Return</span>
                        <div className="font-mono tabular-nums font-medium mt-0.5">{g.expectedReturn}% p.a.</div>
                      </div>
                      <div>
                        <span className="text-zinc-500 dark:text-zinc-400">Required SIP</span>
                        <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                          {reqSip === 0 ? 'Funded' : `${formatINR(reqSip, { masked })}/mo`}
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </ViewStateGate>
      )}

      {/* FIRE PLANNER TAB */}
      {tab === 'fire' && (
        <ViewStateGate
          mode={dataViewMode}
          emptyTitle="Add household assumptions to simulate FIRE"
          emptyDescription="Enter your age, monthly expenses, corpus, and SIP to run Monte Carlo retirement paths."
          emptyActionLabel="Reset Defaults"
          onEmptyAction={() => setDataViewMode('ready')}
          onRetry={() => setDataViewMode('ready')}
        >
          <div className="space-y-5">
            {/* Key KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <KpiCard
                label="On-Time Success Rate"
                value={formatPercent(simulation.successRate)}
                delta={simulation.successRate >= 75 ? 'Healthy odds' : 'Needs buffer'}
                deltaTone={simulation.successRate >= 75 ? 'positive' : 'negative'}
                sublabel={`by age ${state.fireFacts.targetRetirementAge}`}
              />
              <KpiCard
                label="Post-Retirement Survival"
                value={formatPercent(simulation.postRetirementSurvivalRate)}
                deltaTone={simulation.postRetirementSurvivalRate >= 80 ? 'positive' : 'negative'}
                sublabel={`through age ${state.fireFacts.lifeExpectancy}`}
              />
              <KpiCard
                label="Target FIRE Corpus"
                value={formatINRCompact(simulation.targetFireCorpus, { masked })}
                sublabel={`${state.fireFacts.safeWithdrawalRate}% SWR · infl. adjusted`}
              />
              <KpiCard
                label="Median Projected Corpus"
                value={formatINRCompact(simulation.projectedMedianAtRetirement, { masked })}
                delta={
                  medianOutcomeStatus === 'on_track'
                    ? 'Above target'
                    : medianOutcomeStatus === 'tight'
                      ? 'Tight'
                      : 'Shortfall'
                }
                deltaTone={
                  medianOutcomeStatus === 'on_track'
                    ? 'positive'
                    : medianOutcomeStatus === 'tight'
                      ? 'neutral'
                      : 'negative'
                }
                sublabel={`in ${simulation.yearsToRetirement} yrs`}
              />
            </div>

            {/* Inputs + Fan Chart */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <Card className="lg:col-span-4 p-[var(--card-pad,1.25rem)] space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Household Facts</h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Adjust inputs to re-run Monte Carlo live</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Current Age">
                    <Input
                      type="number"
                      min="18"
                      max="70"
                      value={state.fireFacts.currentAge}
                      onChange={(e) => updateFireFacts({ currentAge: Math.max(18, Number(e.target.value) || 30) })}
                      className="font-mono tabular-nums"
                    />
                  </Field>
                  <Field label="Retire Age">
                    <Input
                      type="number"
                      min={state.fireFacts.currentAge + 1}
                      max="80"
                      value={state.fireFacts.targetRetirementAge}
                      onChange={(e) =>
                        updateFireFacts({
                          targetRetirementAge: Math.max(state.fireFacts.currentAge + 1, Number(e.target.value) || 47),
                        })
                      }
                      className="font-mono tabular-nums"
                    />
                  </Field>
                </div>

                <Field label="Monthly Expenses Today (₹)">
                  <Input
                    type="number"
                    step="5000"
                    value={state.fireFacts.monthlyExpenses}
                    onChange={(e) => updateFireFacts({ monthlyExpenses: Math.max(10000, Number(e.target.value) || 0) })}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label="Current Liquid Corpus (₹)">
                  <Input
                    type="number"
                    step="100000"
                    value={state.fireFacts.currentCorpus}
                    onChange={(e) => updateFireFacts({ currentCorpus: Math.max(0, Number(e.target.value) || 0) })}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label="Monthly SIP (₹)">
                  <Input
                    type="number"
                    step="5000"
                    value={state.fireFacts.monthlySip}
                    onChange={(e) => updateFireFacts({ monthlySip: Math.max(0, Number(e.target.value) || 0) })}
                    className="font-mono tabular-nums"
                  />
                </Field>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Exp. Return (%)">
                    <Input
                      type="number"
                      step="0.5"
                      value={state.fireFacts.expectedReturn}
                      onChange={(e) => updateFireFacts({ expectedReturn: Number(e.target.value) || 0 })}
                      className="font-mono tabular-nums"
                    />
                  </Field>
                  <Field label="Inflation (%)">
                    <Input
                      type="number"
                      step="0.5"
                      value={state.fireFacts.inflationRate}
                      onChange={(e) => updateFireFacts({ inflationRate: Number(e.target.value) || 0 })}
                      className="font-mono tabular-nums"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Volatility (%)">
                    <Input
                      type="number"
                      step="1"
                      value={state.fireFacts.volatility}
                      onChange={(e) => updateFireFacts({ volatility: Math.max(1, Number(e.target.value) || 1) })}
                      className="font-mono tabular-nums"
                    />
                  </Field>
                  <Field label="Simulations">
                    <Select
                      value={state.fireFacts.simulationCount}
                      onChange={(e) => updateFireFacts({ simulationCount: Number(e.target.value) })}
                    >
                      <option value={250}>250 paths</option>
                      <option value={500}>500 paths</option>
                      <option value={1000}>1,000 paths</option>
                      <option value={1500}>1,500 paths</option>
                    </Select>
                  </Field>
                </div>
              </Card>

              <div className="lg:col-span-8 space-y-4 min-w-0">
                {/* Live Simulation Rail */}
                <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">FIRE Age</span>
                      <span className="font-mono pf-num font-semibold text-zinc-900 dark:text-zinc-100">{state.fireFacts.targetRetirementAge} yrs</span>
                    </div>
                    <input
                      type="range"
                      min={Math.max(30, state.fireFacts.currentAge + 1)}
                      max={65}
                      step={1}
                      value={state.fireFacts.targetRetirementAge}
                      onChange={(e) => updateFireFacts({ targetRetirementAge: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">Monthly SIP</span>
                      <span className="font-mono pf-num font-semibold text-zinc-900 dark:text-zinc-100">{formatINRCompact(state.fireFacts.monthlySip)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={500000}
                      step={5000}
                      value={Math.min(500000, state.fireFacts.monthlySip)}
                      onChange={(e) => updateFireFacts({ monthlySip: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">Exp. Return</span>
                      <span className="font-mono pf-num font-semibold text-zinc-900 dark:text-zinc-100">{state.fireFacts.expectedReturn.toFixed(1)}%</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={15}
                      step={0.5}
                      value={state.fireFacts.expectedReturn}
                      onChange={(e) => updateFireFacts({ expectedReturn: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">Safe Withdrawal</span>
                      <span className="font-mono pf-num font-semibold text-zinc-900 dark:text-zinc-100">{state.fireFacts.safeWithdrawalRate.toFixed(2)}%</span>
                    </div>
                    <input
                      type="range"
                      min={2.5}
                      max={5}
                      step={0.25}
                      value={state.fireFacts.safeWithdrawalRate}
                      onChange={(e) => updateFireFacts({ safeWithdrawalRate: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                </Card>

                <Card className="p-[var(--card-pad,1.25rem)]">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-4">
                    <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Monte Carlo Portfolio Projection Fan
                      </h2>
                      {!hasUserPortfolioData && (
                        <span className="whitespace-nowrap text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60">
                          Sample assumptions
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Conservative (P10) · Most Likely (P50) · Optimistic (P90)
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex rounded-md border border-zinc-200 dark:border-zinc-700 overflow-hidden text-[11px]">
                      <button
                        type="button"
                        onClick={() => setScaleMode('capped')}
                        className={`whitespace-nowrap px-2 py-1 cursor-pointer ${
                          scaleMode === 'capped'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        P90 Cap
                      </button>
                      <button
                        type="button"
                        onClick={() => setScaleMode('log')}
                        className={`whitespace-nowrap px-2 py-1 cursor-pointer ${
                          scaleMode === 'log'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Log
                      </button>
                    </div>
                    <span className="whitespace-nowrap font-mono pf-num text-xs text-zinc-500 dark:text-zinc-400">
                      {state.fireFacts.simulationCount} simulated paths
                    </span>
                  </div>
                  </div>
                  <div className="h-[320px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 28, right: 20, left: 20, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
                        <XAxis
                          dataKey="age"
                          interval="preserveStartEnd"
                          tick={{ fontSize: 11, fill: '#71717a' }}
                          tickFormatter={(v) => `${v}y`}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          scale={scaleMode === 'log' ? 'log' : 'linear'}
                          domain={scaleMode === 'log' ? ['auto', 'auto'] : [0, yMaxP90]}
                          allowDataOverflow={scaleMode === 'capped'}
                          tick={{ fontSize: 11, fill: '#71717a', style: { whiteSpace: 'nowrap' } }}
                          tickFormatter={(v) => (masked ? '••' : formatINRCompact(v))}
                          axisLine={false}
                          tickLine={false}
                          width={90}
                        />
                        <Tooltip
                          labelFormatter={(age) => `Age ${age}`}
                          formatter={(value: unknown, name: unknown) => [
                            formatINRCompact(Number(value), { masked }),
                            name === 'p90' ? 'Optimistic (P90)' : name === 'p50' ? 'Most Likely (P50)' : 'Conservative (P10)',
                          ]}
                        />
                        <ReferenceLine
                          x={state.fireFacts.targetRetirementAge}
                          stroke="#52525b"
                          strokeDasharray="4 4"
                          label={{ value: 'FIRE', position: 'top', fontSize: 11, fill: '#94a3b8' }}
                        />
                        {milestonePins.map((pin, idx) => (
                          <ReferenceLine
                            key={`${pin.label}_${pin.age}`}
                            x={pin.age}
                            stroke={pin.color}
                            strokeDasharray="2 3"
                            label={{
                              value: pin.label,
                              position: 'top',
                              dy: idx % 2 === 0 ? -4 : -16,
                              fontSize: 10,
                              fill: pin.color,
                            }}
                          />
                        ))}
                        <Area type="monotone" dataKey="p90" stroke="#0284c7" fill="#0284c7" fillOpacity={0.12} strokeWidth={1.5} />
                        <Area type="monotone" dataKey="p50" stroke="#059669" fill="#059669" fillOpacity={0.18} strokeWidth={2.5} />
                        <Area type="monotone" dataKey="p10" stroke="#71717a" fill="#71717a" fillOpacity={0.12} strokeWidth={1.5} strokeDasharray="4 3" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                {/* 2-Column Scenario Compare Card */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Card className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Current Plan</span>
                      <span className="font-mono pf-num text-[11px] text-zinc-500">{formatINRCompact(effectiveFireFacts.monthlySip)}/mo SIP</span>
                    </div>
                    <div className="font-mono pf-num text-xl font-semibold text-zinc-900 dark:text-zinc-50">
                      {formatINRCompact(simulation.projectedMedianAtRetirement, { masked })}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Median at age {effectiveFireFacts.targetRetirementAge} · {formatPercent(simulation.successRate)} success odds
                    </div>
                  </Card>
                  <Card className="p-4 space-y-2 border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/40 dark:bg-emerald-500/[0.05]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">+₹10,000/mo SIP Boost</span>
                      <span className="font-mono pf-num text-[11px] text-emerald-600 dark:text-emerald-400">
                        +{formatINRCompact(Math.max(0, boostedSimulation.projectedMedianAtRetirement - simulation.projectedMedianAtRetirement), { masked })}
                      </span>
                    </div>
                    <div className="font-mono pf-num text-xl font-semibold text-emerald-700 dark:text-emerald-300">
                      {formatINRCompact(boostedSimulation.projectedMedianAtRetirement, { masked })}
                    </div>
                    <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
                      Success odds: {formatPercent(boostedSimulation.successRate)} (+{Math.max(0, boostedSimulation.successRate - simulation.successRate).toFixed(1)} pp)
                    </div>
                  </Card>
                </div>

                {/* Expandable Detailed Outcome Cards */}
                <div className="space-y-2.5">
                  {simulation.outcomes.map((out) => {
                    const isOpen = expandedOutcome === out.label;
                    return (
                      <Card key={out.label} className="overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setExpandedOutcome((prev) => (prev === out.label ? null : out.label))}
                          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 cursor-pointer text-left"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {out.label}
                              <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                                · {out.percentile}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span
                              className={`text-xs font-medium ${
                                out.status === 'on_track'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : out.status === 'tight'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {out.status === 'on_track' ? 'On track' : out.status === 'tight' ? 'Tight' : 'Shortfall'}
                            </span>
                            <span className="font-mono tabular-nums text-sm font-semibold">
                              {formatINRCompact(out.corpusAtRetirement, { masked })}
                            </span>
                            {isOpen ? <ChevronUp className="h-4 w-4 text-zinc-400" /> : <ChevronDown className="h-4 w-4 text-zinc-400" />}
                          </div>
                        </button>
                        {isOpen && (
                          <div className="px-5 pb-4 pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-3 text-xs">
                            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">{out.summary}</p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <div className="text-zinc-500 dark:text-zinc-400">At Retirement (Age {state.fireFacts.targetRetirementAge})</div>
                                <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                                  {formatINR(out.corpusAtRetirement, { masked })}
                                </div>
                              </div>
                              <div>
                                <div className="text-zinc-500 dark:text-zinc-400">Monthly Passive Income</div>
                                <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                                  {formatINR(out.monthlyPassiveIncome, { masked })}/mo
                                </div>
                              </div>
                              <div>
                                <div className="text-zinc-500 dark:text-zinc-400">At Age {state.fireFacts.lifeExpectancy}</div>
                                <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                                  {formatINRCompact(out.corpusAtLifeExpectancy, { masked })}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </ViewStateGate>
      )}

      {/* Investment Category Allocation Panel (shared under both tabs) */}
      <Card className="p-[var(--card-pad,1.25rem)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Investment Category Allocation
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Liquid financial holdings linked toward goals & FIRE corpus
            </p>
          </div>
          <span className="font-mono tabular-nums text-sm font-semibold">
            {formatINRCompact(investmentAlloc.total, { masked })}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
          {investmentAlloc.rows.map((r) => (
            <div key={r.cat} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-700 dark:text-zinc-300 truncate">{r.label}</span>
                <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatPercent(r.pct)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                <div className="h-full rounded-full bg-emerald-600" style={{ width: `${r.pct}%` }} />
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {formatINRCompact(r.value, { masked })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Target Allocation Drift Summary Card */}
      <TargetAllocationDriftCard rows={investmentAlloc.rows} masked={masked} />

      {/* Loan Prepayment Simulator Panel */}
      <LoanPrepaymentSimulatorCard masked={masked} />

      {/* Goal CRUD Modal */}
      <GoalModal
        initial={goalModal}
        onClose={() => setGoalModal(null)}
        onSave={(g) => {
          upsertGoal(g);
          pushToast(goalModal?.id ? 'Goal updated' : 'Goal created', g.name, 'success');
          setGoalModal(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(delGoal)}
        title="Delete goal"
        message={`Remove "${delGoal?.name ?? ''}" from your goals list?`}
        onCancel={() => setDelGoal(null)}
        onConfirm={() => {
          if (!delGoal) return;
          deleteGoal(delGoal.id);
          pushToast('Goal deleted', delGoal.name, 'neutral');
        }}
      />
    </div>
  );
}

function GoalModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<Goal> | null;
  onClose: () => void;
  onSave: (g: Goal) => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Lifestyle');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentSaved, setCurrentSaved] = useState('0');
  const [targetDate, setTargetDate] = useState('2029-12-31');
  const [expectedReturn, setExpectedReturn] = useState('10');
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('medium');
  const [linked, setLinked] = useState<AssetCategory>('mutual_fund');

  useEffect(() => {
    if (!initial) return;
    setName(initial.name ?? '');
    setCategory(initial.category ?? 'Lifestyle');
    setTargetAmount(initial.targetAmount ? String(initial.targetAmount) : '');
    setCurrentSaved(String(initial.currentSaved ?? 0));
    setTargetDate(initial.targetDate ?? '2029-12-31');
    setExpectedReturn(String(initial.expectedReturn ?? 10));
    setPriority(initial.priority ?? 'medium');
    setLinked(initial.linkedAssetCategory ?? 'mutual_fund');
  }, [initial]);

  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={initial?.id ? 'Edit Goal' : 'Add Goal'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave({
            id: initial?.id ?? `gl_${Date.now()}`,
            name: name.trim(),
            category: category.trim() || 'General',
            targetAmount: Math.max(1000, Number(targetAmount) || 0),
            currentSaved: Math.max(0, Number(currentSaved) || 0),
            targetDate,
            expectedReturn: Math.max(0, Number(expectedReturn) || 0),
            priority,
            linkedAssetCategory: linked,
          });
        }}
      >
        <Field label="Goal Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Home Downpayment" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Education" />
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as 'high' | 'medium' | 'low')}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Target Amount (₹)">
            <Input type="number" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
          <Field label="Current Saved (₹)">
            <Input type="number" value={currentSaved} onChange={(e) => setCurrentSaved(e.target.value)} className="font-mono tabular-nums" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Target Date">
            <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} required />
          </Field>
          <Field label="Expected Return (% p.a.)">
            <Input type="number" step="0.5" value={expectedReturn} onChange={(e) => setExpectedReturn(e.target.value)} className="font-mono tabular-nums" />
          </Field>
        </div>
        <Field label="Linked Asset Class">
          <Select value={linked} onChange={(e) => setLinked(e.target.value as AssetCategory)}>
            {Object.entries(ASSET_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save Goal</Button>
        </div>
      </form>
    </Modal>
  );
}

function TargetAllocationDriftCard({
  rows,
  masked,
}: {
  rows: Array<{ cat: AssetCategory; label: string; value: number; pct: number }>;
  masked: boolean;
}) {
  const [targets, setTargets] = useState<Record<string, number>>({
    equity: 35,
    mutual_fund: 30,
    debt: 15,
    epf_ppf: 10,
    gold: 5,
    fd: 5,
    cash: 0,
  });

  const driftRows = useMemo(() => {
    const map = new Map(rows.map((r) => [r.cat as string, r]));
    const keys = Array.from(new Set([...Object.keys(targets), ...Array.from(map.keys())]));
    return keys
      .map((k) => {
        const current = map.get(k)?.pct ?? 0;
        const target = targets[k] ?? 0;
        const label = map.get(k)?.label ?? ASSET_CATEGORY_LABELS[k as AssetCategory] ?? k;
        return { key: k, label, current, target, drift: current - target };
      })
      .filter((r) => r.current > 0 || r.target > 0)
      .sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift));
  }, [rows, targets]);

  const hasHoldings = useMemo(
    () => rows.reduce((sum, r) => sum + (Number.isFinite(r.value) ? r.value : 0), 0) > 0,
    [rows]
  );

  const warnings = useMemo(
    () => (hasHoldings ? driftRows.filter((r) => r.current > 35) : []),
    [driftRows, hasHoldings]
  );
  const totalTarget = useMemo(
    () => Object.values(targets).reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0),
    [targets]
  );

  return (
    <Card className="p-[var(--card-pad,1.25rem)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Target Allocation Drift Summary
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Educational comparison of current vs target weights · concentration threshold 35%
          </p>
        </div>
        <span
          className={`font-mono tabular-nums text-xs font-medium ${
            Math.abs(totalTarget - 100) < 0.01
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          Target Sum: {formatPercent(totalTarget)}
        </span>
      </div>

      {!hasHoldings && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">
          Add investments in Portfolio to see live allocation drift against your target weights.
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          Concentration notice: {warnings.map((w) => `${w.label} (${formatPercent(w.current)})`).join(', ')} above 35%.
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
              <th className="text-left py-2 pr-3 font-medium">Asset Class</th>
              <th className="text-right py-2 px-3 font-medium">Current</th>
              <th className="text-right py-2 px-3 font-medium">Target (%)</th>
              <th className="text-right py-2 pl-3 font-medium">Drift (pp)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {driftRows.map((r) => (
              <tr key={r.key}>
                <td className="py-2 pr-3 text-zinc-800 dark:text-zinc-200">{r.label}</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums">
                  {masked ? '••' : formatPercent(r.current)}
                </td>
                <td className="py-2 px-3 text-right">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={targets[r.key] ?? 0}
                    onChange={(e) =>
                      setTargets((prev) => ({
                        ...prev,
                        [r.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-16 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-0.5 text-right font-mono tabular-nums text-xs"
                  />
                </td>
                <td
                  className={`py-2 pl-3 text-right font-mono tabular-nums font-medium ${
                    !hasHoldings || Math.abs(r.drift) < 0.5
                      ? 'text-zinc-500 dark:text-zinc-400'
                      : r.drift > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-sky-600 dark:text-sky-400'
                  }`}
                >
                  {!hasHoldings ? '—' : r.drift > 0 ? `+${r.drift.toFixed(1)}` : r.drift.toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function LoanPrepaymentSimulatorCard({ masked }: { masked: boolean }) {
  const [principal, setPrincipal] = useState(2500000);
  const [rate, setRate] = useState(8.75);
  const [tenureMonths, setTenureMonths] = useState(180);
  const [oneTime, setOneTime] = useState(200000);
  const [extraMonthly, setExtraMonthly] = useState(5000);
  const [foreclosureFeePct, setForeclosureFeePct] = useState(0);
  const [mode, setMode] = useState<'reduce_tenure' | 'reduce_emi'>('reduce_tenure');

  const result = useMemo(() => {
    const r = rate / 100 / 12;
    const calcEmi = (p: number, n: number) => {
      if (p <= 0 || n <= 0) return 0;
      if (r <= 0) return p / n;
      const f = Math.pow(1 + r, n);
      return (p * r * f) / (f - 1);
    };
    const simulate = (lump: number, extra: number, m: 'reduce_tenure' | 'reduce_emi') => {
      let bal = Math.max(0, principal);
      let emi = calcEmi(bal, tenureMonths);
      let interest = 0;
      let fee = 0;
      let month = 0;
      while (bal > 0.01 && month < 600) {
        month += 1;
        const intPart = bal * r;
        interest += intPart;
        bal += intPart;
        bal -= Math.min(bal, emi);
        if (bal > 0 && extra > 0) bal -= Math.min(bal, extra);
        if (bal > 0 && lump > 0 && month === 1) {
          const applied = Math.min(bal, lump);
          fee += (applied * foreclosureFeePct) / 100;
          bal -= applied;
          if (bal > 0 && m === 'reduce_emi') {
            emi = calcEmi(bal, Math.max(1, tenureMonths - month));
          }
        }
      }
      return { months: month, interest, fee, emi };
    };
    const base = simulate(0, 0, 'reduce_tenure');
    const prep = simulate(oneTime, extraMonthly, mode);
    const interestSaved = Math.max(0, base.interest - prep.interest);
    return {
      baseEmi: base.emi,
      baseMonths: base.months,
      prepMonths: prep.months,
      prepEmi: prep.emi,
      interestSaved,
      monthsSaved: Math.max(0, base.months - prep.months),
      foreclosureFee: prep.fee,
    };
  }, [principal, rate, tenureMonths, oneTime, extraMonthly, foreclosureFeePct, mode]);

  return (
    <Card className="p-[var(--card-pad,1.25rem)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Loan Prepayment Simulator
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Compare baseline amortization against one-time and extra monthly prepayments
          </p>
        </div>
        <Select
          value={mode}
          onChange={(e) => setMode(e.target.value as 'reduce_tenure' | 'reduce_emi')}
          className="w-40"
        >
          <option value="reduce_tenure">Reduce Tenure</option>
          <option value="reduce_emi">Reduce EMI</option>
        </Select>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Field label="Principal (₹)">
          <Input
            type="number"
            value={principal}
            onChange={(e) => setPrincipal(Math.max(0, Number(e.target.value) || 0))}
            className="font-mono tabular-nums"
          />
        </Field>
        <Field label="Rate (% p.a.)">
          <Input
            type="number"
            step="0.25"
            value={rate}
            onChange={(e) => setRate(Math.max(0, Number(e.target.value) || 0))}
            className="font-mono tabular-nums"
          />
        </Field>
        <Field label="Tenure (mo)">
          <Input
            type="number"
            value={tenureMonths}
            onChange={(e) => setTenureMonths(Math.max(1, Number(e.target.value) || 1))}
            className="font-mono tabular-nums"
          />
        </Field>
        <Field label="One-time (₹)">
          <Input
            type="number"
            value={oneTime}
            onChange={(e) => setOneTime(Math.max(0, Number(e.target.value) || 0))}
            className="font-mono tabular-nums"
          />
        </Field>
        <Field label="Extra / mo (₹)">
          <Input
            type="number"
            value={extraMonthly}
            onChange={(e) => setExtraMonthly(Math.max(0, Number(e.target.value) || 0))}
            className="font-mono tabular-nums"
          />
        </Field>
        <Field label="Fee (%)">
          <Input
            type="number"
            step="0.25"
            value={foreclosureFeePct}
            onChange={(e) => setForeclosureFeePct(Math.max(0, Number(e.target.value) || 0))}
            className="font-mono tabular-nums"
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs">
        <div>
          <span className="text-zinc-500 dark:text-zinc-400">Baseline EMI</span>
          <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
            {formatINR(result.baseEmi, { masked })}/mo
          </div>
        </div>
        <div>
          <span className="text-zinc-500 dark:text-zinc-400">New EMI</span>
          <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
            {formatINR(result.prepEmi, { masked })}/mo
          </div>
        </div>
        <div>
          <span className="text-zinc-500 dark:text-zinc-400">Interest Saved</span>
          <div className="font-mono tabular-nums text-sm font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
            {formatINR(result.interestSaved, { masked })}
          </div>
        </div>
        <div>
          <span className="text-zinc-500 dark:text-zinc-400">Tenure Saved</span>
          <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
            {result.monthsSaved} mo ({result.baseMonths} → {result.prepMonths})
          </div>
        </div>
      </div>
    </Card>
  );
}
