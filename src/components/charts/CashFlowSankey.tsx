import React, { useMemo } from 'react';
import { GitFork } from 'lucide-react';
import { BudgetBucket, CategoryDef, Transaction } from '../../types';
import { currentMonthKey, formatINRCompact, getMonthKey } from '../../utils/format';
import { EmptyState } from '../ui/EmptyState';

interface FlowNode {
  id: string;
  label: string;
  value: number;
  y: number;
  h: number;
  color: string;
}

export function CashFlowSankey({
  transactions,
  categories,
  masked = false,
  onAddIncome,
}: {
  transactions: Transaction[];
  categories: CategoryDef[];
  masked?: boolean;
  onAddIncome?: () => void;
}) {
  const ym = currentMonthKey();
  const monthLabel = new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });

  const data = useMemo(() => {
    const bucketByCategory = new Map<string, BudgetBucket>();
    for (const c of categories) {
      if (c.bucket) bucketByCategory.set(c.name.toLowerCase(), c.bucket);
    }

    const monthTxs = transactions.filter((t) => !t.exempt && getMonthKey(t.date) === ym);
    const income = monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expenses = monthTxs.filter((t) => t.type === 'expense');

    const bucketTotals: Record<BudgetBucket, number> = { needs: 0, wants: 0, savings: 0 };
    const catTotals = new Map<string, number>();

    for (const tx of expenses) {
      const b = bucketByCategory.get(tx.category.toLowerCase()) ?? 'wants';
      bucketTotals[b] += tx.amount;
      catTotals.set(tx.category, (catTotals.get(tx.category) ?? 0) + tx.amount);
    }

    const totalExpense = expenses.reduce((s, t) => s + t.amount, 0);
    const netSurplus = Math.max(0, income - totalExpense);
    bucketTotals.savings += netSurplus;

    const sortedCats = Array.from(catTotals.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const topCats = sortedCats.slice(0, 4);
    const restCats = sortedCats.slice(4).reduce((s, r) => s + r.value, 0);
    const rightItems = [
      ...topCats,
      ...(restCats > 0 ? [{ name: 'Other', value: restCats }] : []),
      ...(netSurplus > 0 ? [{ name: 'Surplus / Saved', value: netSurplus }] : []),
    ];

    return { income, totalExpense, netSurplus, bucketTotals, rightItems };
  }, [transactions, categories, ym]);

  if (data.income <= 0) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#111822] p-5 flex flex-col justify-between min-h-[300px]">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Cash-Flow Allocation
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Income → Needs / Wants / Savings → Top Categories ({monthLabel})
          </p>
        </div>
        <EmptyState
          icon={GitFork}
          title="Log income to visualize cash flow"
          description="Once an income entry is recorded for this month, PocketFi maps how every rupee flows across Needs, Wants, and Savings."
          actionLabel={onAddIncome ? 'Add Transaction' : undefined}
          onAction={onAddIncome}
        />
      </div>
    );
  }

  const width = 600;
  const height = 260;
  const padY = 20;
  const usableH = height - padY * 2;
  const baseTotal = Math.max(data.income, data.totalExpense, 1);

  const layoutColumn = (
    items: { id: string; label: string; value: number; color: string }[],
    gap = 14
  ): FlowNode[] => {
    const visible = items.filter((i) => i.value > 0);
    const totalGap = gap * Math.max(0, visible.length - 1);
    const availH = Math.max(40, usableH - totalGap);
    let y = padY;
    return visible.map((item) => {
      const h = Math.max(18, (item.value / baseTotal) * availH);
      const node: FlowNode = { ...item, y, h };
      y += h + gap;
      return node;
    });
  };

  const leftNode: FlowNode = {
    id: 'income',
    label: 'Income',
    value: data.income,
    y: padY + 8,
    h: usableH - 16,
    color: '#10b981',
  };

  const midNodes = layoutColumn([
    { id: 'needs', label: 'Needs', value: data.bucketTotals.needs, color: '#38bdf8' },
    { id: 'wants', label: 'Wants', value: data.bucketTotals.wants, color: '#f59e0b' },
    { id: 'savings', label: 'Savings', value: data.bucketTotals.savings, color: '#10b981' },
  ], 12);

  const rightColors = ['#0ea5e9', '#f59e0b', '#8b5cf6', '#f43f5e', '#64748b', '#10b981'];
  const rightNodes = layoutColumn(
    data.rightItems.map((item, idx) => ({
      id: `r_${item.name}`,
      label: item.name,
      value: item.value,
      color: item.name === 'Surplus / Saved' ? '#10b981' : rightColors[idx % rightColors.length],
    })),
    12
  );

  const ribbon = (x1: number, y1: number, h1: number, x2: number, y2: number, h2: number) => {
    const cx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2} L ${x2} ${y2 + h2} C ${cx} ${y2 + h2}, ${cx} ${y1 + h1}, ${x1} ${y1 + h1} Z`;
  };

  const xLeft = 96;
  const xMid = 270;
  const xRight = 442;
  const nodeW = 10;

  let leftCursor = leftNode.y;
  const leftToMidPaths = midNodes.map((mn) => {
    const sliceH = Math.max(4, (mn.value / Math.max(1, midNodes.reduce((s, n) => s + n.value, 0))) * leftNode.h);
    const d = ribbon(xLeft + nodeW, leftCursor, sliceH, xMid, mn.y, mn.h);
    leftCursor += sliceH;
    const pct = ((mn.value / data.income) * 100).toFixed(0);
    return { id: `lm_${mn.id}`, d, color: mn.color, tip: `Income → ${mn.label}: ${formatINRCompact(mn.value, { masked })} (${pct}%)` };
  });

  const midTotal = Math.max(1, midNodes.reduce((s, n) => s + n.value, 0));
  let midCursor = midNodes[0]?.y ?? padY;
  const midEnd = (midNodes[midNodes.length - 1]?.y ?? padY) + (midNodes[midNodes.length - 1]?.h ?? usableH);
  const midSpan = Math.max(10, midEnd - midCursor);
  const midToRightPaths = rightNodes.map((rn) => {
    const sliceH = Math.max(4, (rn.value / midTotal) * midSpan);
    const d = ribbon(xMid + nodeW, midCursor, Math.min(sliceH, midEnd - midCursor), xRight, rn.y, rn.h);
    midCursor = Math.min(midEnd, midCursor + sliceH);
    const pct = ((rn.value / data.income) * 100).toFixed(0);
    return { id: `mr_${rn.id}`, d, color: rn.color, tip: `${rn.label}: ${formatINRCompact(rn.value, { masked })} (${pct}% of income)` };
  });

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#111822] p-5 flex flex-col min-w-0">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Cash-Flow Allocation
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Income → Needs / Wants / Savings → Top categories ({monthLabel})
          </p>
        </div>
        <span className="font-mono pf-num text-xs text-emerald-600 dark:text-emerald-400 shrink-0">
          {formatINRCompact(data.income, { masked })}
        </span>
      </div>

      <div className="w-full overflow-x-auto no-scrollbar">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[228px] min-w-[420px]">
          {leftToMidPaths.map((p) => (
            <path key={p.id} d={p.d} fill={p.color} fillOpacity={0.22} className="hover:fill-opacity-40 transition-all">
              <title>{p.tip}</title>
            </path>
          ))}
          {midToRightPaths.map((p) => (
            <path key={p.id} d={p.d} fill={p.color} fillOpacity={0.22} className="hover:fill-opacity-40 transition-all">
              <title>{p.tip}</title>
            </path>
          ))}

          {/* Left Node */}
          <rect x={xLeft} y={leftNode.y} width={nodeW} height={leftNode.h} rx={3} fill={leftNode.color}>
            <title>{`Monthly Income: ${formatINRCompact(leftNode.value, { masked })}`}</title>
          </rect>
          <text x={xLeft - 8} y={leftNode.y + leftNode.h / 2 - 4} textAnchor="end" className="fill-zinc-900 dark:fill-zinc-100 text-[11px] font-medium">
            Income
          </text>
          <text x={xLeft - 8} y={leftNode.y + leftNode.h / 2 + 11} textAnchor="end" className="fill-zinc-500 dark:fill-zinc-400 text-[10px] font-mono">
            {formatINRCompact(leftNode.value, { masked })}
          </text>

          {/* Mid Nodes */}
          {midNodes.map((n) => (
            <g key={n.id}>
              <rect x={xMid} y={n.y} width={nodeW} height={n.h} rx={3} fill={n.color}>
                <title>{`${n.label}: ${formatINRCompact(n.value, { masked })}`}</title>
              </rect>
              <text x={xMid - 8} y={n.y + n.h / 2 + 3} textAnchor="end" className="fill-zinc-800 dark:fill-zinc-200 text-[10.5px] font-medium">
                {n.label}
              </text>
            </g>
          ))}

          {/* Right Nodes */}
          {rightNodes.map((n) => (
            <g key={n.id}>
              <rect x={xRight} y={n.y} width={nodeW} height={n.h} rx={3} fill={n.color}>
                <title>{`${n.label}: ${formatINRCompact(n.value, { masked })}`}</title>
              </rect>
              <text x={xRight + nodeW + 10} y={n.y + n.h / 2 - 2} textAnchor="start" className="fill-zinc-800 dark:fill-zinc-200 text-[10.5px] font-medium">
                {n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label}
              </text>
              <text x={xRight + nodeW + 10} y={n.y + n.h / 2 + 10} textAnchor="start" className="fill-zinc-500 dark:fill-zinc-400 text-[9.5px] font-mono">
                {formatINRCompact(n.value, { masked })}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
