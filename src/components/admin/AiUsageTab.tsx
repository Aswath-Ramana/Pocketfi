import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Sparkles } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatINR } from '../../utils/format';
import { Button, Card, EmptyState, ErrorState, KpiCard, LoadingSkeleton } from '../ui';

interface GroqRateLimits {
  provider: string;
  model?: string | null;
  limit_requests?: number | null;
  remaining_requests?: number | null;
  reset_requests?: string | null;
  limit_tokens?: number | null;
  remaining_tokens?: number | null;
  reset_tokens?: string | null;
  captured_at?: string | null;
}

interface AiUsageResponse {
  summary: {
    total_calls: number;
    error_calls: number;
    error_rate_pct: number;
    total_tokens: number;
    total_cost_inr: number;
    avg_latency_ms: number;
  };
  daily: { date: string; label: string; calls: number; tokens: number; cost_inr: number; errors: number }[];
  top_users: { user_id: string; email: string; name: string; calls: number; tokens: number; cost_inr: number }[];
  groq_rate_limits?: GroqRateLimits | null;
}

interface CanaryResult {
  provider: string;
  configured: boolean;
  status: string;
  latency_ms: number;
  http_status?: number;
}

export function AiUsageTab({
  refreshKey,
  pushToast,
}: {
  refreshKey: number;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [data, setData] = useState<AiUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [canaries, setCanaries] = useState<CanaryResult[] | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AiUsageResponse>('/admin/ai-usage?days=30');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI usage.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  const handleTestKey = async () => {
    setTesting(true);
    try {
      const res = await apiRequest<{ providers: CanaryResult[] }>('/admin/ai/test-provider', {
        method: 'POST',
      });
      setCanaries(res.providers || []);
      const okCount = (res.providers || []).filter((p) => p.status === 'ok').length;
      pushToast('LLM Canary complete', `${okCount} provider(s) healthy.`, okCount > 0 ? 'success' : 'error');
      await load();
    } catch (err) {
      pushToast('Canary failed', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setTesting(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error || !data) {
    return <ErrorState title="AI usage unavailable" description={error || 'No data'} onRetry={load} />;
  }

  const { summary, daily, top_users } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium tabular-nums ${
              summary.error_rate_pct > 5
                ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'
                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
            }`}
          >
            Error Rate: {summary.error_rate_pct.toFixed(2)}% ({summary.error_calls} failed)
          </span>
          {canaries &&
            canaries.map((c) => (
              <span
                key={c.provider}
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${
                  c.status === 'ok'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                }`}
              >
                {c.provider.toUpperCase()}: {c.status} {c.latency_ms ? `(${c.latency_ms}ms)` : ''}
              </span>
            ))}
        </div>
        <Button size="sm" onClick={handleTestKey} disabled={testing}>
          <Sparkles className="h-3.5 w-3.5" />
          {testing ? 'Testing...' : 'Test LLM Key'}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <KpiCard label="Arthur AI Calls (30d)" value={String(summary.total_calls)} />
        <KpiCard label="Total Tokens (30d)" value={summary.total_tokens.toLocaleString('en-IN')} />
        <KpiCard label="Est. AI Spend (30d)" value={formatINR(summary.total_cost_inr)} />
        <KpiCard label="Avg Latency" value={`${summary.avg_latency_ms} ms`} />
      </div>

      {/* Live Groq Rate-Limit Header Snapshot */}
      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Groq Live Quota Headers</h3>
          <p className="text-xs text-zinc-500">
            {data.groq_rate_limits
              ? `Captured from ${data.groq_rate_limits.model || 'Groq'} responses (x-ratelimit-*).`
              : 'Make an Arthur AI call or click Test LLM Key to capture live Groq rate-limit headers.'}
          </p>
        </div>
        {data.groq_rate_limits && (
          <div className="flex flex-wrap gap-3 tabular-nums text-xs">
            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 border border-zinc-200 dark:border-zinc-700/60">
              <div className="text-zinc-500">Requests Remaining</div>
              <div className="font-semibold font-mono">
                {data.groq_rate_limits.remaining_requests ?? '—'} / {data.groq_rate_limits.limit_requests ?? '—'}
                {data.groq_rate_limits.reset_requests ? ` (resets ${data.groq_rate_limits.reset_requests})` : ''}
              </div>
            </div>
            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 border border-zinc-200 dark:border-zinc-700/60">
              <div className="text-zinc-500">Tokens Remaining</div>
              <div className="font-semibold font-mono">
                {data.groq_rate_limits.remaining_tokens?.toLocaleString('en-IN') ?? '—'} /{' '}
                {data.groq_rate_limits.limit_tokens?.toLocaleString('en-IN') ?? '—'}
                {data.groq_rate_limits.reset_tokens ? ` (resets ${data.groq_rate_limits.reset_tokens})` : ''}
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold mb-1">Daily Arthur AI Calls & Cost</h2>
        <p className="text-xs text-zinc-500 mb-4">Zero raw financial prompt content is stored in telemetry logs.</p>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={daily} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={3} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="calls" name="Calls" fill="#10b981" radius={[3, 3, 0, 0]} />
              <Bar dataKey="errors" name="Errors" fill="#ef4444" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold mb-3">Top 10 Heavy Users (30d)</h2>
        {top_users.length === 0 ? (
          <EmptyState title="No AI usage logged yet" description="Usage appears here as users chat with Arthur AI." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4 text-right">Calls</th>
                  <th className="py-2 pr-4 text-right">Tokens</th>
                  <th className="py-2 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {top_users.map((u) => (
                  <tr key={u.user_id}>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium">{u.name}</div>
                      <div className="text-xs text-zinc-500">{u.email}</div>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs">{u.calls}</td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs">{u.tokens.toLocaleString('en-IN')}</td>
                    <td className="py-2.5 text-right font-mono text-xs">{formatINR(u.cost_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
