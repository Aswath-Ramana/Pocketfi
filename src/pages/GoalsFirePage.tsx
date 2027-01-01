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
import { computeRequiredMonthlySIP, runFireMonteCarlo } from '../utils/finance';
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

  const simulation = useMemo(() => runFireMonteCarlo(state.fireFacts), [state.fireFacts]);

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
    <div className="space-y-[var(--section-gap,1.5rem)]">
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
                  simulation.projectedMedianAtRetirement >= simulation.targetFireCorpus
                    ? 'Above target'
                    : 'Shortfall'
                }
                deltaTone={
                  simulation.projectedMedianAtRetirement >= simulation.targetFireCorpus
                    ? 'positive'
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
                <Card className="p-[var(--card-pad,1.25rem)]">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Monte Carlo Portfolio Projection Fan
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Conservative (P10) · Most Likely (P50) · Optimistic (P90)
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                      {state.fireFacts.simulationCount} simulated paths
                    </span>
                  </div>
                  <div className="h-[320px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={simulation.fanSeries} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
                        <XAxis
                          dataKey="age"
                          tick={{ fontSize: 11, fill: '#71717a' }}
                          tickFormatter={(v) => `${v}y`}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: '#71717a' }}
                          tickFormatter={(v) => (masked ? '••' : formatINRCompact(v))}
                          axisLine={false}
                          tickLine={false}
                          width={64}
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
                          label={{ value: 'Retire', position: 'top', fontSize: 11, fill: '#71717a' }}
                        />
                        <Area type="monotone" dataKey="p90" stroke="#0284c7" fill="#0284c7" fillOpacity={0.12} strokeWidth={1.5} />
                        <Area type="monotone" dataKey="p50" stroke="#059669" fill="#059669" fillOpacity={0.18} strokeWidth={2.5} />
                        <Area type="monotone" dataKey="p10" stroke="#71717a" fill="#71717a" fillOpacity={0.12} strokeWidth={1.5} strokeDasharray="4 3" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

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
