import React, { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingDown } from 'lucide-react';
import { Transaction } from '../../types';
import { currentMonthKey, formatINR, formatINRCompact, getMonthKey } from '../../utils/format';
import { EmptyState } from '../ui/EmptyState';

export function SpendingPaceChart({
  transactions,
  monthlyBudget,
  monthlyIncome,
  masked = false,
  onCreateBudget,
}: {
  transactions: Transaction[];
  monthlyBudget: number;
  monthlyIncome: number;
  masked?: boolean;
  onCreateBudget?: () => void;
}) {
  const ym = currentMonthKey();
  const now = new Date();
  const todayDay = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

  const usingIncomeFallback = monthlyBudget <= 0 && monthlyIncome > 0;
  const paceTarget = monthlyBudget > 0 ? monthlyBudget : usingIncomeFallback ? Math.round(monthlyIncome * 0.5) : 0;

  const { series, actualToday, idealToday, delta } = useMemo(() => {
    const byDay = new Map<number, number>();
    for (const tx of transactions) {
      if (tx.exempt || tx.type !== 'expense' || getMonthKey(tx.date) !== ym) continue;
      const day = Number(tx.date.slice(8, 10));
      if (Number.isFinite(day) && day >= 1 && day <= daysInMonth) {
        byDay.set(day, (byDay.get(day) ?? 0) + tx.amount);
      }
    }

    let running = 0;
    const rows: { day: number; actual: number | null; ideal: number }[] = [];
    for (let d = 1; d <= daysInMonth; d += 1) {
      if (d <= todayDay) {
        running += byDay.get(d) ?? 0;
      }
      rows.push({
        day: d,
        actual: d <= todayDay ? Math.round(running) : null,
        ideal: paceTarget > 0 ? Math.round((paceTarget * d) / daysInMonth) : 0,
      });
    }
    const curIdeal = paceTarget > 0 ? Math.round((paceTarget * todayDay) / daysInMonth) : 0;
    return {
      series: rows,
      actualToday: Math.round(running),
      idealToday: curIdeal,
      delta: Math.round(running - curIdeal),
    };
  }, [transactions, ym, daysInMonth, todayDay, paceTarget]);

  const monthLabel = new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });

  if (paceTarget <= 0) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#111822] p-5 flex flex-col justify-between min-h-[300px]">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Monthly Spending Pace
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Cumulative spend vs linear budget pace for {monthLabel}
          </p>
        </div>
        <EmptyState
          icon={TrendingDown}
          title="Set a budget target to track daily pace"
          description="Create monthly category envelopes so PocketFi can show whether you are under or ahead of pace each day."
          actionLabel={onCreateBudget ? 'Create Budget' : undefined}
          onAction={onCreateBudget}
        />
      </div>
    );
  }

  const ahead = delta > 0;
  const overBudget = actualToday >= paceTarget;
  const strokeColor = overBudget ? '#f43f5e' : ahead ? '#f59e0b' : '#10b981';

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#111822] p-5 flex flex-col min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Monthly Spending Pace
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {monthLabel} · vs {usingIncomeFallback ? '50% of income target' : 'total monthly budget'} ({formatINRCompact(paceTarget, { masked })})
          </p>
        </div>
        <span
          className={`inline-flex items-center self-start rounded-full border px-2.5 py-0.5 text-[11px] font-medium font-mono pf-num whitespace-nowrap shrink-0 ${
            overBudget
              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20'
              : ahead
                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
          }`}
        >
          {masked
            ? `Day ${todayDay} pace`
            : ahead
              ? `${formatINRCompact(Math.abs(delta))} ahead of pace · Day ${todayDay}`
              : `${formatINRCompact(Math.abs(delta))} under pace · Day ${todayDay}`}
        </span>
      </div>

      <div className="h-[228px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={series} margin={{ top: 24, right: 16, left: 10, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 11, fill: '#94a3b8' }}
              tickFormatter={(d) => (d === 1 || d === todayDay || d % 7 === 0 || d === daysInMonth ? `${d}` : '')}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 11, fill: '#94a3b8', style: { whiteSpace: 'nowrap' } }}
              tickFormatter={(v) => (masked ? '••' : formatINRCompact(v))}
              axisLine={false}
              tickLine={false}
              width={66}
            />
            <Tooltip
              labelFormatter={(day) => `Day ${day} of ${daysInMonth}`}
              formatter={(value: unknown, name: unknown) => [
                value === null || value === undefined ? '—' : formatINR(Number(value), { masked }),
                name === 'actual' ? 'Actual Spend' : 'Ideal Pace',
              ]}
              contentStyle={{
                borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.12)',
                backgroundColor: '#182230',
                color: '#f4f4f5',
                fontSize: '12px',
              }}
            />
            <ReferenceLine
              x={todayDay}
              stroke="#64748b"
              strokeDasharray="3 3"
              label={{ value: 'Today', position: 'top', dy: -4, fontSize: 10, fill: '#94a3b8' }}
            />
            <Line
              type="monotone"
              dataKey="ideal"
              stroke="#64748b"
              strokeWidth={1.75}
              strokeDasharray="5 5"
              dot={false}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="actual"
              stroke={strokeColor}
              fill={strokeColor}
              fillOpacity={0.14}
              strokeWidth={2.25}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <span className="pf-num font-mono">
          Spent: <strong className="text-zinc-900 dark:text-zinc-100">{formatINR(actualToday, { masked })}</strong>
        </span>
        <span className="pf-num font-mono">
          Ideal by Day {todayDay}: <strong className="text-zinc-900 dark:text-zinc-100">{formatINR(idealToday, { masked })}</strong>
        </span>
      </div>
    </div>
  );
}
