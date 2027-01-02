import React, { useEffect, useState } from 'react';
import { CheckCircle2, Search, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatDateShort } from '../../utils/format';
import { Button, Card, EmptyState, ErrorState, Input, LoadingSkeleton } from '../ui';

interface HealthServiceCard {
  key: string;
  label: string;
  status: string;
  detail: string;
}

interface FeatureFlagRow {
  key: string;
  label: string;
  description?: string;
  enabled: boolean;
  value_text?: string | null;
  updated_by?: string | null;
}

interface AuditLogRow {
  id: string;
  admin_email?: string | null;
  admin_id: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  diff_note?: string | null;
  created_at?: string | null;
}

export function SystemAuditTab({
  refreshKey,
  pushToast,
}: {
  refreshKey: number;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [services, setServices] = useState<HealthServiceCard[]>([]);
  const [flags, setFlags] = useState<FeatureFlagRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (q = search) => {
    setLoading(true);
    setError(null);
    try {
      const [h, f, l] = await Promise.all([
        apiRequest<{ services: HealthServiceCard[] }>('/admin/system-health'),
        apiRequest<{ flags: FeatureFlagRow[] }>('/admin/feature-flags'),
        apiRequest<{ logs: AuditLogRow[] }>(`/admin/audit-logs?limit=150${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`),
      ]);
      setServices(h.services || []);
      setFlags(f.flags || []);
      setLogs(l.logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load health & audit.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  const toggleFlag = async (f: FeatureFlagRow) => {
    try {
      await apiRequest(`/admin/feature-flags/${encodeURIComponent(f.key)}`, {
        method: 'PATCH',
        body: { enabled: !f.enabled },
      });
      pushToast('Flag updated', `${f.label} is now ${!f.enabled ? 'ON' : 'OFF'}.`, 'success');
      await load();
    } catch (err) {
      pushToast('Toggle failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState title="System health unavailable" description={error} onRetry={() => load()} />;

  return (
    <div className="space-y-6">
      {/* Live Health Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {services.map((s) => {
          const ok = s.status === 'healthy';
          return (
            <Card key={s.key} className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">{s.label}</span>
                {ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-amber-500" />
                )}
              </div>
              <div className={`text-xs font-medium capitalize ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>{s.status}</div>
              <div className="text-[11px] text-zinc-500 truncate">{s.detail}</div>
            </Card>
          );
        })}
      </div>

      {/* Global Feature Flags */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Global Feature Flags</h2>
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {flags.map((f) => (
            <div key={f.key} className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium">{f.label}</div>
                <div className="text-xs text-zinc-500">{f.description}</div>
              </div>
              <Button size="sm" variant={f.enabled ? 'primary' : 'secondary'} onClick={() => toggleFlag(f)}>
                {f.enabled ? 'Enabled' : 'Disabled'}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      {/* Immutable Admin Audit Log Viewer */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Admin Audit Log Viewer</h2>
            <p className="text-xs text-zinc-500">Immutable record of every mutating admin action.</p>
          </div>
          <div className="flex gap-2">
            <div className="relative">
              <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && load(search)}
                placeholder="Search action, target, email..."
                className="pl-9 w-64"
              />
            </div>
            <Button size="sm" variant="secondary" onClick={() => load(search)}>
              Search
            </Button>
          </div>
        </div>

        {logs.length === 0 ? (
          <EmptyState title="No audit logs found" description="Mutating admin actions will be recorded here automatically." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-zinc-500">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Admin</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2">Diff / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {logs.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-3 font-mono whitespace-nowrap text-zinc-500">
                      {row.created_at ? formatDateShort(row.created_at) : '—'}
                    </td>
                    <td className="py-2.5 pr-3">{row.admin_email || row.admin_id}</td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-emerald-700 dark:text-emerald-400">{row.action}</td>
                    <td className="py-2.5 pr-3 font-mono">
                      {row.target_type}
                      {row.target_id ? `:${row.target_id.slice(0, 14)}` : ''}
                    </td>
                    <td className="py-2.5 text-zinc-500 max-w-xs truncate font-mono">{row.diff_note || '—'}</td>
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
