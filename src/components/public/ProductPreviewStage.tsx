import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatINR, formatINRCompact } from '../../utils/format';

type PreviewTab = 'networth' | 'budget' | 'portfolio';

const NET_WORTH_SERIES = [
  { month: 'Jan', assets: 3920000, net: 3180000 },
  { month: 'Mar', assets: 4140000, net: 3420000 },
  { month: 'May', assets: 4380000, net: 3680000 },
  { month: 'Jul', assets: 4590000, net: 3910000 },
  { month: 'Sep', assets: 4720000, net: 4050000 },
  { month: 'Nov', assets: 4860000, net: 4200000 },
];

const BUDGET_GROUPS = [
  {
    id: 'housing',
    category: 'Housing',
    bucket: 'Needs',
    budget: 46000,
    spent: 45200,
    subs: [
      { name: 'Rent', budget: 38000, spent: 38000 },
      { name: 'Maintenance & Electricity', budget: 5500, spent: 4900 },
      { name: 'Broadband', budget: 2500, spent: 2300 },
    ],
  },
  {
    id: 'food',
    category: 'Food & Dining',
    bucket: 'Needs / Wants',
    budget: 26000,
    spent: 21450,
    subs: [
      { name: 'Groceries', budget: 18000, spent: 14820 },
      { name: 'Dining Out', budget: 5000, spent: 4480 },
      { name: 'Coffee & Quick Bites', budget: 3000, spent: 2150 },
    ],
  },
  {
    id: 'invest',
    category: 'Investments',
    bucket: 'Savings',
    budget: 70000,
    spent: 70000,
    subs: [
      { name: 'Nifty 50 Index SIP', budget: 42000, spent: 42000 },
      { name: 'Flexi-Cap & Mid-Cap', budget: 18000, spent: 18000 },
      { name: 'EPF & PPF', budget: 10000, spent: 10000 },
    ],
  },
];

const ALLOCATION_DATA = [
  { name: 'Indian Equity & MF', value: 2436000, pct: 58, color: '#10b981' },
  { name: 'EPF, PPF & Debt', value: 1218000, pct: 29, color: '#a1a1aa' },
  { name: 'Gold & SGB', value: 336000, pct: 8, color: '#34d399' },
  { name: 'Liquid Cash', value: 210000, pct: 5, color: '#52525b' },
];

export function ProductPreviewStage() {
  const [tab, setTab] = useState<PreviewTab>('networth');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ food: true, housing: false, invest: false });

  const toggleGroup = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border border-white/10 bg-white/[0.03] self-start"
          role="tablist"
          aria-label="PocketFi workspace preview"
        >
          {[
            { id: 'networth' as PreviewTab, label: 'Net Worth Overview' },
            { id: 'budget' as PreviewTab, label: 'Sub-Category Budgets' },
            { id: 'portfolio' as PreviewTab, label: 'Portfolio Allocation' },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-zinc-400">
          Illustrative Indian household snapshot · Tabular INR formatting
        </p>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#0c1110] pf-stage-shadow overflow-hidden">
        {/* Window chrome bar */}
        <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-white/[0.07] bg-white/[0.02]">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="font-display font-semibold text-zinc-200">PocketFi</span>
            <span aria-hidden="true">/</span>
            <span>
              {tab === 'networth' ? 'Overview' : tab === 'budget' ? 'Budgets' : 'Portfolio'}
            </span>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500">
            FY 2026–27
          </span>
        </div>

        <div className="p-5 sm:p-7 min-h-[340px]">
          <AnimatePresence mode="wait">
            {tab === 'networth' && (
              <motion.div
                key="networth"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-5 border-b border-white/[0.07]">
                  <div>
                    <div className="text-xs text-zinc-400">Total Net Worth</div>
                    <div className="font-mono tabular-nums text-3xl font-bold text-zinc-50 mt-1">
                      ₹42.0 L
                    </div>
                    <div className="text-xs text-emerald-400 font-mono tabular-nums mt-1">
                      +32.1% YoY
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Gross Assets</div>
                    <div className="font-mono tabular-nums text-2xl font-semibold text-zinc-200 mt-1">
                      ₹48.6 L
                    </div>
                    <div className="text-xs text-zinc-500 mt-1">Equity, EPF, Gold &amp; Cash</div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Monthly Surplus</div>
                    <div className="font-mono tabular-nums text-2xl font-semibold text-zinc-200 mt-1">
                      +₹1.33 L
                    </div>
                    <div className="text-xs text-zinc-500 mt-1">58% savings rate</div>
                  </div>
                </div>

                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={NET_WORTH_SERIES} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="pfNetFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.34} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="month"
                        tick={{ fill: '#a1a1aa', fontSize: 11 }}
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
                        formatter={(value) => [formatINR(Number(value)), 'Net Worth']}
                        contentStyle={{
                          backgroundColor: '#111615',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: '10px',
                          fontSize: '12px',
                          color: '#f4f4f5',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="net"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        fill="url(#pfNetFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </motion.div>
            )}

            {tab === 'budget' && (
              <motion.div
                key="budget"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                <div className="space-y-2.5 pb-5 border-b border-white/[0.07]">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-zinc-300 font-medium">50 / 30 / 20 Monthly Allocation</span>
                    <span className="font-mono tabular-nums text-zinc-400">₹2,28,000 take-home</span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden flex bg-white/[0.07]">
                    <div className="bg-zinc-200" style={{ width: '48%' }} />
                    <div className="bg-zinc-500" style={{ width: '21%' }} />
                    <div className="bg-emerald-500" style={{ width: '31%' }} />
                  </div>
                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs font-mono tabular-nums text-zinc-400">
                    <span>Needs <strong className="text-zinc-100">48%</strong></span>
                    <span>Wants <strong className="text-zinc-100">21%</strong></span>
                    <span>Saved <strong className="text-emerald-400">31%</strong></span>
                  </div>
                </div>

                <div className="divide-y divide-white/[0.07]">
                  {BUDGET_GROUPS.map((group) => {
                    const isOpen = !!expanded[group.id];
                    const pct = Math.min(100, Math.round((group.spent / group.budget) * 100));
                    return (
                      <div key={group.id} className="py-3">
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.id)}
                          className="w-full flex items-center justify-between gap-4 text-left cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4 text-emerald-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-zinc-500 group-hover:text-zinc-200 shrink-0" />
                            )}
                            <div>
                              <span className="text-sm font-medium text-zinc-100">{group.category}</span>
                              <span className="ml-2 text-xs text-zinc-500">{group.bucket}</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-mono tabular-nums text-zinc-200">
                              {formatINR(group.spent)} <span className="text-zinc-500">/ {formatINR(group.budget)}</span>
                            </div>
                            <div className="w-28 h-1.5 rounded-full bg-white/[0.07] mt-1.5 overflow-hidden ml-auto">
                              <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="mt-3 pl-6.5 space-y-2">
                            {group.subs.map((sub) => (
                              <div
                                key={sub.name}
                                className="flex items-center justify-between gap-3 text-xs text-zinc-400"
                              >
                                <span>{sub.name}</span>
                                <span className="font-mono tabular-nums text-zinc-300">
                                  {formatINR(sub.spent)} / {formatINR(sub.budget)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {tab === 'portfolio' && (
              <motion.div
                key="portfolio"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center"
              >
                <div className="md:col-span-5 h-[230px] relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={ALLOCATION_DATA}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={62}
                        outerRadius={92}
                        stroke="rgba(12,17,16,0.9)"
                        strokeWidth={2}
                      >
                        {ALLOCATION_DATA.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value) => [formatINR(Number(value)), 'Value']}
                        contentStyle={{
                          backgroundColor: '#111615',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: '10px',
                          fontSize: '12px',
                          color: '#f4f4f5',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[11px] text-zinc-400">Net Assets</span>
                    <span className="font-mono tabular-nums text-lg font-bold text-zinc-100">₹42.0 L</span>
                  </div>
                </div>

                <div className="md:col-span-7 divide-y divide-white/[0.07]">
                  {ALLOCATION_DATA.map((entry) => (
                    <div key={entry.name} className="py-3.5 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span className="text-sm text-zinc-200 truncate">{entry.name}</span>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-sm font-medium text-zinc-100">{formatINRCompact(entry.value)}</div>
                        <div className="text-xs text-zinc-500">{entry.pct}%</div>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
