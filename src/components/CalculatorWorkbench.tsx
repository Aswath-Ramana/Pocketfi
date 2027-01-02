import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalcId } from '../types';
import { computeEMI, computeRequiredMonthlySIP } from '../utils/finance';
import { formatINR, formatINRCompact, formatPercent } from '../utils/format';
import { Card, Field, Input } from './ui';

export const CALCULATOR_TABS: { id: CalcId; label: string }[] = [
  { id: 'fire', label: 'FIRE' },
  { id: 'sip', label: 'SIP' },
  { id: 'step_up_sip', label: 'Step-Up SIP' },
  { id: 'goal', label: 'Goal' },
  { id: 'emi', label: 'EMI' },
  { id: 'net_worth', label: 'Net Worth' },
  { id: 'emergency', label: 'Emergency Fund' },
  { id: 'allocation', label: 'Asset Allocation' },
  { id: 'retirement', label: 'Retirement' },
  { id: 'health', label: 'Health Check' },
];

export function CalculatorWorkbench({
  active,
  seedExpenses = 95000,
  seedAge = 32,
  seedRetireAge = 47,
  seedAssets = 4200000,
  seedLiabilities = 1800000,
  seedIncome = 228000,
  seedEmi = 49900,
  onInteract,
}: {
  active: CalcId;
  seedExpenses?: number;
  seedAge?: number;
  seedRetireAge?: number;
  seedAssets?: number;
  seedLiabilities?: number;
  seedIncome?: number;
  seedEmi?: number;
  onInteract?: () => void;
}) {
  const [monthly, setMonthly] = useState(25000);
  const [rate, setRate] = useState(12);
  const [years, setYears] = useState(15);
  const [stepUp, setStepUp] = useState(10);
  const [target, setTarget] = useState(5000000);
  const [present, setPresent] = useState(500000);
  const [principal, setPrincipal] = useState(4000000);
  const [expenses, setExpenses] = useState(seedExpenses || 95000);
  const [inflation, setInflation] = useState(6);
  const [age, setAge] = useState(seedAge || 32);
  const [retireAge, setRetireAge] = useState(seedRetireAge || 47);
  const [monthsCover, setMonthsCover] = useState(9);
  const [assetsInput, setAssetsInput] = useState(seedAssets);
  const [liabInput, setLiabInput] = useState(seedLiabilities);
  const [incomeInput, setIncomeInput] = useState(seedIncome);
  const [emiInput, setEmiInput] = useState(seedEmi);

  React.useEffect(() => {
    setAssetsInput(seedAssets);
  }, [seedAssets]);
  React.useEffect(() => {
    setLiabInput(seedLiabilities);
  }, [seedLiabilities]);
  React.useEffect(() => {
    setIncomeInput(seedIncome);
  }, [seedIncome]);
  React.useEffect(() => {
    setEmiInput(seedEmi);
  }, [seedEmi]);

  const trackChange = <T,>(setter: React.Dispatch<React.SetStateAction<T>>, value: T) => {
    setter(value);
    onInteract?.();
  };

  const result = useMemo(() => {
    const r = rate / 100 / 12;
    const n = Math.max(1, years * 12);

    if (active === 'sip') {
      const fv = r === 0 ? monthly * n : monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
      const invested = monthly * n;
      return {
        headline: 'Projected Corpus',
        primary: formatINRCompact(fv),
        secondary: formatINR(fv),
        metrics: [
          { label: 'Total Invested', value: formatINRCompact(invested) },
          { label: 'Est. Wealth Gain', value: formatINRCompact(fv - invested) },
          { label: 'Multiple', value: invested > 0 ? `${(fv / invested).toFixed(2)}×` : '—' },
        ],
        bars: [
          { name: 'Invested', value: Math.round(invested) },
          { name: 'Returns', value: Math.round(Math.max(0, fv - invested)) },
          { name: 'Total', value: Math.round(fv) },
        ],
      };
    }

    if (active === 'step_up_sip') {
      let corpus = 0;
      let invested = 0;
      let curMonthly = monthly;
      for (let y = 0; y < years; y++) {
        for (let m = 0; m < 12; m++) {
          corpus = (corpus + curMonthly) * (1 + r);
          invested += curMonthly;
        }
        curMonthly *= 1 + stepUp / 100;
      }
      return {
        headline: 'Step-Up Corpus',
        primary: formatINRCompact(corpus),
        secondary: formatINR(corpus),
        metrics: [
          { label: 'Total Invested', value: formatINRCompact(invested) },
          { label: 'Est. Wealth Gain', value: formatINRCompact(corpus - invested) },
          { label: 'Final Yr SIP', value: formatINR(curMonthly / (1 + stepUp / 100)) },
        ],
        bars: [
          { name: 'Invested', value: Math.round(invested) },
          { name: 'Returns', value: Math.round(Math.max(0, corpus - invested)) },
          { name: 'Total', value: Math.round(corpus) },
        ],
      };
    }

    if (active === 'goal') {
      const req = computeRequiredMonthlySIP(target, present, n, rate);
      return {
        headline: 'Required Monthly SIP',
        primary: formatINR(req),
        secondary: `to reach ${formatINRCompact(target)} in ${years} yrs`,
        metrics: [
          { label: 'Goal Target', value: formatINRCompact(target) },
          { label: 'Existing Saved', value: formatINRCompact(present) },
          { label: 'Est. Return', value: `${rate}% p.a.` },
        ],
        bars: [
          { name: 'Current', value: present },
          { name: 'SIP Capital', value: req * n },
          { name: 'Target', value: target },
        ],
      };
    }

    if (active === 'emi') {
      const emi = computeEMI(principal, rate, n);
      const totalPay = emi * n;
      const interest = Math.max(0, totalPay - principal);
      return {
        headline: 'Monthly EMI',
        primary: formatINR(emi),
        secondary: `${years} years at ${rate}% APR`,
        metrics: [
          { label: 'Principal', value: formatINRCompact(principal) },
          { label: 'Total Interest', value: formatINRCompact(interest) },
          { label: 'Total Payable', value: formatINRCompact(totalPay) },
        ],
        bars: [
          { name: 'Principal', value: principal },
          { name: 'Interest', value: Math.round(interest) },
          { name: 'Total', value: Math.round(totalPay) },
        ],
      };
    }

    if (active === 'fire' || active === 'retirement') {
      const gapYears = Math.max(1, retireAge - age);
      const futureAnnualExp = expenses * 12 * Math.pow(1 + inflation / 100, gapYears);
      const swr = active === 'fire' ? 0.035 : 0.04;
      const corpusNeeded = futureAnnualExp / swr;
      const reqSip = computeRequiredMonthlySIP(corpusNeeded, present, gapYears * 12, rate);
      return {
        headline: active === 'fire' ? 'FIRE Number (3.5% SWR)' : 'Retirement Corpus (4% SWR)',
        primary: formatINRCompact(corpusNeeded),
        secondary: `Annual spend at age ${retireAge}: ${formatINRCompact(futureAnnualExp)}`,
        metrics: [
          { label: 'Years Left', value: `${gapYears} yrs` },
          { label: 'Required SIP', value: `${formatINR(reqSip)}/mo` },
          { label: 'Current Corpus', value: formatINRCompact(present) },
        ],
        bars: [
          { name: 'Current', value: present },
          { name: 'Target Corpus', value: Math.round(corpusNeeded) },
        ],
      };
    }

    if (active === 'emergency') {
      const needed = expenses * monthsCover;
      const savings = Math.min(needed, Math.round(needed * 0.2));
      const liquid = Math.round(needed * 0.3);
      const fd = Math.max(0, needed - savings - liquid);
      return {
        headline: `${monthsCover}-Month Reserve`,
        primary: formatINR(needed),
        secondary: formatINRCompact(needed),
        metrics: [
          { label: 'Savings Sweep', value: formatINRCompact(savings) },
          { label: 'Liquid Funds', value: formatINRCompact(liquid) },
          { label: 'Callable FD', value: formatINRCompact(fd) },
        ],
        bars: [
          { name: 'Savings', value: savings },
          { name: 'Liquid MF', value: liquid },
          { name: 'FD Ladder', value: fd },
        ],
      };
    }

    if (active === 'net_worth') {
      const nw = assetsInput - liabInput;
      return {
        headline: 'Net Worth',
        primary: formatINR(nw),
        secondary: formatINRCompact(nw),
        metrics: [
          { label: 'Total Assets', value: formatINRCompact(assetsInput) },
          { label: 'Liabilities', value: formatINRCompact(liabInput) },
          { label: 'Debt Ratio', value: assetsInput > 0 ? formatPercent((liabInput / assetsInput) * 100) : '—' },
        ],
        bars: [
          { name: 'Assets', value: assetsInput },
          { name: 'Liabilities', value: liabInput },
          { name: 'Net Worth', value: Math.max(0, nw) },
        ],
      };
    }

    if (active === 'allocation') {
      const equityPct = Math.max(20, Math.min(85, 100 - age));
      const goldPct = 8;
      const debtPct = 100 - equityPct - goldPct;
      return {
        headline: 'Suggested Split',
        primary: `${equityPct}% Equity`,
        secondary: `${debtPct}% Debt · ${goldPct}% Gold`,
        metrics: [
          { label: 'Equity Sleeve', value: formatINRCompact((present * equityPct) / 100) },
          { label: 'Debt / EPF', value: formatINRCompact((present * debtPct) / 100) },
          { label: 'Gold / SGB', value: formatINRCompact((present * goldPct) / 100) },
        ],
        bars: [
          { name: 'Equity', value: Math.round((present * equityPct) / 100) },
          { name: 'Debt', value: Math.round((present * debtPct) / 100) },
          { name: 'Gold', value: Math.round((present * goldPct) / 100) },
        ],
      };
    }

    const sr = incomeInput > 0 ? ((incomeInput - expenses) / incomeInput) * 100 : 0;
    const emiRatio = incomeInput > 0 ? (emiInput / incomeInput) * 100 : 0;
    const debtRatio = assetsInput > 0 ? (liabInput / assetsInput) * 100 : 0;
    const status = sr >= 25 && emiRatio <= 35 && debtRatio <= 40 ? 'Strong' : sr >= 15 ? 'Moderate' : 'Needs focus';
    return {
      headline: 'Financial Health Check',
      primary: status,
      secondary: 'Based on savings, EMI, and debt ratios',
      metrics: [
        { label: 'Savings Rate', value: formatPercent(sr) },
        { label: 'EMI-to-Income', value: formatPercent(emiRatio) },
        { label: 'Debt-to-Asset', value: formatPercent(debtRatio) },
      ],
      bars: [
        { name: 'Savings %', value: Math.round(Math.max(0, sr)) },
        { name: 'EMI %', value: Math.round(Math.max(0, emiRatio)) },
        { name: 'Debt %', value: Math.round(Math.max(0, debtRatio)) },
      ],
    };
  }, [active, monthly, rate, years, stepUp, target, present, principal, expenses, inflation, age, retireAge, monthsCover, assetsInput, liabInput, incomeInput, emiInput]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      <Card className="lg:col-span-5 p-[var(--card-pad,1.25rem)] space-y-4 min-w-0">
        <h2 className="text-sm font-semibold truncate">
          {CALCULATOR_TABS.find((c) => c.id === active)?.label} Calculator Inputs
        </h2>

        {(active === 'sip' || active === 'step_up_sip') && (
          <>
            <Field label="Monthly SIP (₹)">
              <Input type="number" step="1000" value={monthly} onChange={(e) => trackChange(setMonthly, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Expected Return (% p.a.)">
              <Input type="number" step="0.5" value={rate} onChange={(e) => trackChange(setRate, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Duration (Years)">
              <Input type="number" min="1" max="45" value={years} onChange={(e) => trackChange(setYears, Math.max(1, Number(e.target.value) || 1))} className="font-mono tabular-nums" />
            </Field>
            {active === 'step_up_sip' && (
              <Field label="Annual Step-Up (%)">
                <Input type="number" step="1" value={stepUp} onChange={(e) => trackChange(setStepUp, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
              </Field>
            )}
          </>
        )}

        {active === 'goal' && (
          <>
            <Field label="Target Amount (₹)">
              <Input type="number" step="50000" value={target} onChange={(e) => trackChange(setTarget, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Already Saved (₹)">
              <Input type="number" step="25000" value={present} onChange={(e) => trackChange(setPresent, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Years">
                <Input type="number" min="1" value={years} onChange={(e) => trackChange(setYears, Math.max(1, Number(e.target.value) || 1))} className="font-mono tabular-nums" />
              </Field>
              <Field label="Return (% p.a.)">
                <Input type="number" step="0.5" value={rate} onChange={(e) => trackChange(setRate, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
              </Field>
            </div>
          </>
        )}

        {active === 'emi' && (
          <>
            <Field label="Loan Principal (₹)">
              <Input type="number" step="100000" value={principal} onChange={(e) => trackChange(setPrincipal, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Interest Rate (% APR)">
              <Input type="number" step="0.1" value={rate} onChange={(e) => trackChange(setRate, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Tenure (Years)">
              <Input type="number" min="1" max="30" value={years} onChange={(e) => trackChange(setYears, Math.max(1, Number(e.target.value) || 1))} className="font-mono tabular-nums" />
            </Field>
          </>
        )}

        {(active === 'fire' || active === 'retirement') && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Current Age">
                <Input type="number" value={age} onChange={(e) => trackChange(setAge, Number(e.target.value) || 30)} className="font-mono tabular-nums" />
              </Field>
              <Field label="Retire Age">
                <Input type="number" value={retireAge} onChange={(e) => trackChange(setRetireAge, Number(e.target.value) || 50)} className="font-mono tabular-nums" />
              </Field>
            </div>
            <Field label="Monthly Expenses Today (₹)">
              <Input type="number" step="5000" value={expenses} onChange={(e) => trackChange(setExpenses, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Current Corpus (₹)">
              <Input type="number" step="100000" value={present} onChange={(e) => trackChange(setPresent, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Return (%)">
                <Input type="number" step="0.5" value={rate} onChange={(e) => trackChange(setRate, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
              </Field>
              <Field label="Inflation (%)">
                <Input type="number" step="0.5" value={inflation} onChange={(e) => trackChange(setInflation, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
              </Field>
            </div>
          </>
        )}

        {active === 'emergency' && (
          <>
            <Field label="Core Monthly Expenses (₹)">
              <Input type="number" step="5000" value={expenses} onChange={(e) => trackChange(setExpenses, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Months of Runway">
              <Input type="number" min="3" max="24" value={monthsCover} onChange={(e) => trackChange(setMonthsCover, Math.max(1, Number(e.target.value) || 6))} className="font-mono tabular-nums" />
            </Field>
          </>
        )}

        {active === 'net_worth' && (
          <>
            <Field label="Total Assets (₹)">
              <Input type="number" step="100000" value={assetsInput} onChange={(e) => trackChange(setAssetsInput, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Total Liabilities (₹)">
              <Input type="number" step="50000" value={liabInput} onChange={(e) => trackChange(setLiabInput, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
          </>
        )}

        {active === 'allocation' && (
          <>
            <Field label="Your Age">
              <Input type="number" min="18" max="80" value={age} onChange={(e) => trackChange(setAge, Number(e.target.value) || 30)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Portfolio Value (₹)">
              <Input type="number" step="100000" value={present} onChange={(e) => trackChange(setPresent, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
          </>
        )}

        {active === 'health' && (
          <>
            <Field label="Monthly Net Income (₹)">
              <Input type="number" step="5000" value={incomeInput} onChange={(e) => trackChange(setIncomeInput, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Monthly Core Expenses (₹)">
              <Input type="number" step="5000" value={expenses} onChange={(e) => trackChange(setExpenses, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
            <Field label="Monthly EMIs (₹)">
              <Input type="number" step="2000" value={emiInput} onChange={(e) => trackChange(setEmiInput, Number(e.target.value) || 0)} className="font-mono tabular-nums" />
            </Field>
          </>
        )}
      </Card>

      <Card className="lg:col-span-7 p-[var(--card-pad,1.25rem)] flex flex-col justify-between gap-6 min-w-0">
        <div className="min-w-0">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">{result.headline}</div>
          <div className="mt-1 font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-zinc-900 dark:text-zinc-100 break-words">
            {result.primary}
          </div>
          <div className="mt-1 font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400 break-words">
            {result.secondary}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            {result.metrics.map((m) => (
              <div key={m.label} className="min-w-0">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{m.label}</div>
                <div className="font-mono tabular-nums text-sm font-semibold mt-0.5 truncate">{m.value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="h-[240px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              key={active}
              data={result.bars}
              margin={{ top: 18, right: 12, left: 16, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.18)" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#71717a' }} axisLine={false} tickLine={false} />
              <YAxis
                domain={active === 'net_worth' ? ['auto', 'auto'] : [0, 'auto']}
                tick={{ fontSize: 11, fill: '#71717a', style: { whiteSpace: 'nowrap' } }}
                tickFormatter={(v) => (active === 'health' ? `${v}%` : formatINRCompact(v))}
                axisLine={false}
                tickLine={false}
                width={82}
              />
              <Tooltip formatter={(v: unknown) => (active === 'health' ? `${v}%` : formatINR(Number(v)))} />
              <Bar dataKey="value" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
