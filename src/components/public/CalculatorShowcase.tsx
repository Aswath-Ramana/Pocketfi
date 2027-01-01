import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { PUBLIC_CALC_META } from '../../mocks/marketingData';
import { usePocketFi } from '../../store/PocketFiContext';
import { computeEMI } from '../../utils/finance';
import { formatINR, formatINRCompact } from '../../utils/format';
import { Button } from '../ui';

type QuickCalcMode = 'sip' | 'fire' | 'emi';

export function CalculatorShowcase() {
  const { navigate } = usePocketFi();
  const [mode, setMode] = useState<QuickCalcMode>('sip');
  const [monthly, setMonthly] = useState(25000);
  const [rate, setRate] = useState(12);
  const [years, setYears] = useState(15);
  const [expenses, setExpenses] = useState(85000);
  const [loanPrincipal, setLoanPrincipal] = useState(5000000);

  const output = useMemo(() => {
    if (mode === 'sip') {
      const r = rate / 100 / 12;
      const n = years * 12;
      const fv = r === 0 ? monthly * n : monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
      const invested = monthly * n;
      const gain = Math.max(0, fv - invested);
      return {
        label: 'Projected SIP Corpus',
        value: formatINRCompact(fv),
        exact: formatINR(fv),
        sublabel: `${formatINRCompact(invested)} invested · ${formatINRCompact(gain)} estimated gain`,
        bars: [
          { name: 'Invested', amount: Math.round(invested) },
          { name: 'Est. Gain', amount: Math.round(gain) },
          { name: 'Final Value', amount: Math.round(fv) },
        ],
      };
    }

    if (mode === 'fire') {
      const annual = expenses * 12;
      const inflated = annual * Math.pow(1.06, years);
      const corpus = inflated * 25;
      return {
        label: 'Target FIRE Corpus (25×, 6% CPI)',
        value: formatINRCompact(corpus),
        exact: formatINR(corpus),
        sublabel: `${formatINRCompact(inflated)}/yr inflation-adjusted spend in ${years} years`,
        bars: [
          { name: 'Today ×25', amount: Math.round(annual * 25) },
          { name: 'Inflation Adj.', amount: Math.round(corpus - annual * 25) },
          { name: 'Target FIRE', amount: Math.round(corpus) },
        ],
      };
    }

    const emi = computeEMI(loanPrincipal, rate, years);
    const totalPayable = emi * years * 12;
    const interest = Math.max(0, totalPayable - loanPrincipal);
    return {
      label: 'Monthly EMI Payment',
      value: formatINR(emi),
      exact: `${formatINRCompact(totalPayable)} total payable`,
      sublabel: `${formatINRCompact(loanPrincipal)} principal · ${formatINRCompact(interest)} interest`,
      bars: [
        { name: 'Principal', amount: Math.round(loanPrincipal) },
        { name: 'Interest', amount: Math.round(interest) },
        { name: 'Total', amount: Math.round(totalPayable) },
      ],
    };
  }, [mode, monthly, rate, years, expenses, loanPrincipal]);

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-xl space-y-2">
          <p className="text-xs font-medium text-emerald-700">Financial calculators</p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900">
            Test Indian rupee assumptions before you commit.
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 leading-relaxed">
            Adjust monthly contributions, return expectations, or tenure below — or open any of our 10 full calculators with no signup required.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => navigate('/tools')}
          className="self-start md:self-auto bg-white border-zinc-300 text-zinc-900 hover:bg-zinc-50"
        >
          View all 10 calculators
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white pf-card-depth-light overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-zinc-200">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100">
            {[
              { id: 'sip' as QuickCalcMode, label: 'SIP Growth' },
              { id: 'fire' as QuickCalcMode, label: 'FIRE Target' },
              { id: 'emi' as QuickCalcMode, label: 'Loan EMI' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  mode === item.id
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-zinc-500">Uses live compound &amp; amortization formulas</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 p-6 sm:p-8 items-center">
          <div className="lg:col-span-5 space-y-5">
            {mode === 'sip' && (
              <label className="block space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-zinc-700">Monthly SIP</span>
                  <span className="font-mono tabular-nums font-semibold text-zinc-900">{formatINR(monthly)}</span>
                </div>
                <input
                  type="range"
                  min={5000}
                  max={200000}
                  step={5000}
                  value={monthly}
                  onChange={(e) => setMonthly(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>
            )}

            {mode === 'fire' && (
              <label className="block space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-zinc-700">Monthly Household Spend</span>
                  <span className="font-mono tabular-nums font-semibold text-zinc-900">{formatINR(expenses)}</span>
                </div>
                <input
                  type="range"
                  min={30000}
                  max={300000}
                  step={5000}
                  value={expenses}
                  onChange={(e) => setExpenses(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>
            )}

            {mode === 'emi' && (
              <label className="block space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-zinc-700">Loan Principal</span>
                  <span className="font-mono tabular-nums font-semibold text-zinc-900">{formatINRCompact(loanPrincipal)}</span>
                </div>
                <input
                  type="range"
                  min={500000}
                  max={25000000}
                  step={250000}
                  value={loanPrincipal}
                  onChange={(e) => setLoanPrincipal(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>
            )}

            {mode !== 'fire' && (
              <label className="block space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-zinc-700">
                    {mode === 'emi' ? 'Interest Rate (p.a.)' : 'Expected Return (p.a.)'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-zinc-900">{rate}%</span>
                </div>
                <input
                  type="range"
                  min={mode === 'emi' ? 6 : 6}
                  max={mode === 'emi' ? 16 : 18}
                  step={0.5}
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>
            )}

            <label className="block space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-zinc-700">
                  {mode === 'emi' ? 'Loan Tenure' : 'Time Horizon'}
                </span>
                <span className="font-mono tabular-nums font-semibold text-zinc-900">{years} years</span>
              </div>
              <input
                type="range"
                min={3}
                max={30}
                step={1}
                value={years}
                onChange={(e) => setYears(Number(e.target.value))}
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </label>

            <div className="pt-4 border-t border-zinc-200 space-y-1">
              <div className="text-xs text-zinc-500">{output.label}</div>
              <div className="font-mono tabular-nums text-3xl font-bold text-zinc-900">{output.value}</div>
              <div className="text-xs font-mono tabular-nums text-emerald-700">{output.exact}</div>
              <div className="text-xs text-zinc-500 pt-1">{output.sublabel}</div>
            </div>
          </div>

          <div className="lg:col-span-7 h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={output.bars} margin={{ top: 12, right: 12, left: -6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#52525b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => formatINRCompact(Number(v))}
                  tick={{ fill: '#71717a', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(val) => [formatINR(Number(val)), 'Amount']}
                  contentStyle={{
                    backgroundColor: '#09090b',
                    border: 'none',
                    borderRadius: '10px',
                    color: '#f4f4f5',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={68} fill="#059669" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Compact single-row calculator directory links */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {PUBLIC_CALC_META.slice(0, 5).map((calc) => (
          <button
            key={calc.slug}
            type="button"
            onClick={() => navigate(`/tools/${calc.slug}`)}
            className="text-left rounded-xl border border-zinc-200 bg-white px-4 py-3 hover:border-emerald-500/60 transition-colors cursor-pointer group"
          >
            <div className="text-xs font-semibold text-zinc-900 group-hover:text-emerald-700">
              {calc.shortTitle}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5 line-clamp-1">
              Open tool
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
