import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatINR } from '../../utils/format';
import { Card, ErrorState, KpiCard, LoadingSkeleton } from '../ui';

interface ExecutiveSummary {
  kpis: {
    mrr_inr: number;
    arr_inr: number;
    revenue_this_month_inr: number;
    net_revenue_month_inr: number;
    burn_month_inr: number;
    gross_margin_pct: number;
    founder_seats_claimed: number;
    founder_seat_cap: number;
    total_users: number;
    paid_users: number;
    dau: number;
    wau: number;
    mau: number;
  };
  trends_30d: { date: string; label: string; signups: number; active: number; paid: number }[];
  activation_funnel: { stage: string; count: number }[];
  canaries: { id: string; label: string; status: string; detail: string }[];
}

export function ExecOverviewTab({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<ExecutiveSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ExecutiveSummary>('/admin/executive-summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load executive summary.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  if (loading) return <LoadingSkeleton rows={5} />;
  if (error || !data) {
    return <ErrorState title="Executive overview unavailable" description={error || 'No data'} onRetry={load} />;
  }

  const { kpis, trends_30d, activation_funnel, canaries } = data;
  const maxFunnel = Math.max(1, activation_funnel[0]?.count || 1);

  return (
    <div className="space-y-6">
      {/* Live System Canary Alert Bar */}
      <div className="flex flex-wrap gap-2">
        {canaries.map((c) => (
          <div
            key={c.id}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border ${
              c.status === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/10 dark:border-emerald-500/20 dark:text-emerald-300'
                : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/20 dark:text-amber-300'
            }`}
          >
            {c.status === 'ok' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{c.label}:</span>
            <span className="tabular-nums opacity-85">{c.detail}</span>
          </div>
        ))}
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
        <KpiCard label="MRR" value={formatINR(kpis.mrr_inr)} sublabel={`ARR ${formatINR(kpis.arr_inr)}`} />
        <KpiCard label="Net Revenue (Mo)" value={formatINR(kpis.net_revenue_month_inr)} sublabel={`Gross ${formatINR(kpis.revenue_this_month_inr)}`} />
        <KpiCard label="Monthly Burn" value={formatINR(kpis.burn_month_inr)} sublabel="AI + RZP 2% + Infra" />
        <KpiCard label="Gross Margin" value={`${kpis.gross_margin_pct.toFixed(1)}%`} sublabel={`${kpis.paid_users} paid users`} />
        <KpiCard
          label="Founder Seats"
          value={`${kpis.founder_seats_claimed}/${kpis.founder_seat_cap}`}
          sublabel={`${Math.max(0, kpis.founder_seat_cap - kpis.founder_seats_claimed)} remaining`}
        />
        <KpiCard
          label="DAU / WAU / MAU"
          value={`${kpis.dau} / ${kpis.wau} / ${kpis.mau}`}
          sublabel={`${kpis.total_users} total registered`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 30-day Signup / Active / Paid Trend */}
        <Card className="p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold mb-1">30-Day Growth & Activity</h2>
          <p className="text-xs text-zinc-500 mb-4">Daily signups, active users, and captured Pro payments.</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trends_30d} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={4} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Area type="monotone" dataKey="active" name="Active" stroke="#10b981" fill="#10b981" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="signups" name="Signups" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.12} strokeWidth={2} />
                <Area type="monotone" dataKey="paid" name="Paid" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.16} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Activation Funnel */}
        <Card className="p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Activation Funnel</h2>
            <p className="text-xs text-zinc-500">Distinct users reaching each milestone.</p>
          </div>
          <div className="space-y-3 pt-1">
            {activation_funnel.map((step) => {
              const pct = Math.round((step.count / maxFunnel) * 100);
              return (
                <div key={step.stage} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">{step.stage}</span>
                    <span className="tabular-nums text-zinc-500">
                      {step.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.max(pct, step.count > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
