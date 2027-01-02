import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Cloud, Download, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatINR } from '../../utils/format';
import { Button, Card, EmptyState, ErrorState, Field, Input, KpiCard, LoadingSkeleton, Select } from '../ui';

interface ExpenseRow {
  id: string;
  month_key: string;
  category: string;
  vendor: string;
  amount_inr: number;
  is_recurring: boolean;
  note?: string | null;
}

interface PnlRow {
  month_key: string;
  revenue_inr: number;
  ai_spend_inr: number;
  razorpay_fees_inr: number;
  infra_inr: number;
  total_burn_inr: number;
  net_inr: number;
}

interface SpendingsResponse {
  expenses: ExpenseRow[];
  monthly_pnl: PnlRow[];
  cost_per_active_user_inr: number;
  active_users_count: number;
}

interface GcpStatus {
  configured: boolean;
  sdk_installed: boolean;
  project?: string | null;
  dataset?: string | null;
  table?: string | null;
}

export function SpendingsTab({
  refreshKey,
  pushToast,
}: {
  refreshKey: number;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [data, setData] = useState<SpendingsResponse | null>(null);
  const [gcpStatus, setGcpStatus] = useState<GcpStatus | null>(null);
  const [syncingGcp, setSyncingGcp] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [monthKey, setMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [category, setCategory] = useState('GCP');
  const [vendor, setVendor] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, gs] = await Promise.all([
        apiRequest<SpendingsResponse>('/admin/spendings'),
        apiRequest<GcpStatus>('/admin/spendings/gcp-status'),
      ]);
      setData(res);
      setGcpStatus(gs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load spendings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!vendor.trim() || !Number.isFinite(amt) || amt < 0) {
      pushToast('Invalid expense', 'Enter a vendor and valid INR amount.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/admin/spendings', {
        method: 'POST',
        body: { month_key: monthKey, category, vendor: vendor.trim(), amount_inr: amt, note: note.trim() || undefined },
      });
      setVendor('');
      setAmount('');
      setNote('');
      pushToast('Expense added', `${vendor.trim()} logged for ${monthKey}.`, 'success');
      await load();
    } catch (err) {
      pushToast('Failed to add expense', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/admin/spendings/${encodeURIComponent(id)}`, { method: 'DELETE' });
      pushToast('Expense deleted', 'Row removed and audited.', 'success');
      await load();
    } catch (err) {
      pushToast('Delete failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleSyncGcp = async () => {
    setSyncingGcp(true);
    try {
      const res = await apiRequest<{ month_key: string; synced_rows: number; total_inr: number }>(
        `/admin/spendings/sync-gcp?month_key=${encodeURIComponent(monthKey)}`,
        { method: 'POST' }
      );
      pushToast(
        'GCP Billing synced',
        `${res.synced_rows} service row(s) (${formatINR(res.total_inr)}) synced for ${res.month_key}.`,
        'success'
      );
      await load();
    } catch (err) {
      pushToast('GCP sync unavailable', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSyncingGcp(false);
    }
  };

  const exportCsv = () => {
    if (!data) return;
    const rows = [
      ['month_key', 'category', 'vendor', 'amount_inr', 'note'],
      ...data.expenses.map((r) => [r.month_key, r.category, r.vendor, String(r.amount_inr), (r.note || '').replace(/,/g, ' ')]),
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pocketfi_org_spendings.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error || !data) {
    return <ErrorState title="Spendings unavailable" description={error || 'No data'} onRetry={load} />;
  }

  const totalInfra = data.expenses.reduce((s, r) => s + Number(r.amount_inr || 0), 0);
  const latestPnl = data.monthly_pnl[data.monthly_pnl.length - 1];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
        <KpiCard label="Cost / Active User" value={formatINR(data.cost_per_active_user_inr)} sublabel={`${data.active_users_count} active users`} />
        <KpiCard label="Manual Infra Spend" value={formatINR(totalInfra)} sublabel={`${data.expenses.length} line items`} />
        <KpiCard
          label="Latest Month Net P&L"
          value={formatINR(latestPnl?.net_inr ?? 0)}
          sublabel={latestPnl ? `Rev ${formatINR(latestPnl.revenue_inr)} vs Burn ${formatINR(latestPnl.total_burn_inr)}` : 'No activity yet'}
        />
      </div>

      <Card className="p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold">Monthly Revenue vs. Burn (P&L)</h2>
            <p className="text-xs text-zinc-500">Auto-includes AI spend + Razorpay 2% fees + manual infra rows.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={handleSyncGcp}
              disabled={syncingGcp}
              title={
                gcpStatus?.configured
                  ? `Sync from BigQuery ${gcpStatus.project}.${gcpStatus.dataset}.${gcpStatus.table}`
                  : 'Set GCP_BILLING_BIGQUERY_* env vars to enable exact BigQuery sync'
              }
            >
              <Cloud className="h-3.5 w-3.5" />
              {syncingGcp ? 'Syncing GCP...' : gcpStatus?.configured ? 'Sync GCP Billing' : 'Sync GCP (Setup)'}
            </Button>
            <Button size="sm" variant="secondary" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.monthly_pnl} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
              <XAxis dataKey="month_key" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="revenue_inr" name="Revenue (₹)" fill="#10b981" radius={[3, 3, 0, 0]} />
              <Bar dataKey="total_burn_inr" name="Total Burn (₹)" fill="#f43f5e" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-5">
          <h3 className="text-sm font-semibold mb-3">Add Infra / SaaS Expense</h3>
          <form onSubmit={handleAdd} className="space-y-3">
            <Field label="Month">
              <Input type="month" value={monthKey} onChange={(e) => setMonthKey(e.target.value)} />
            </Field>
            <Field label="Category">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="GCP">GCP / Hosting</option>
                <option value="Domain">Domain / DNS</option>
                <option value="Email">Email / SMTP</option>
                <option value="Marketing">Marketing</option>
                <option value="SaaS">SaaS Tool</option>
                <option value="Legal">Legal / Compliance</option>
                <option value="Other">Other</option>
              </Select>
            </Field>
            <Field label="Vendor">
              <Input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="e.g. Google Cloud Run" />
            </Field>
            <Field label="Amount (₹)">
              <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1500" />
            </Field>
            <Field label="Note">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional memo" />
            </Field>
            <Button type="submit" disabled={saving} className="w-full">
              <Plus className="h-3.5 w-3.5" />
              {saving ? 'Adding...' : 'Log Expense'}
            </Button>
          </form>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <h3 className="text-sm font-semibold mb-3">Recorded Expenses</h3>
          {data.expenses.length === 0 ? (
            <EmptyState title="No expenses logged yet" description="Add GCP, Domain, Email, or Marketing costs to track true net burn." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                    <th className="py-2 pr-3">Month</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Vendor</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {data.expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs">{ex.month_key}</td>
                      <td className="py-2.5 pr-3">{ex.category}</td>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium">{ex.vendor}</div>
                        {ex.note && <div className="text-xs text-zinc-500">{ex.note}</div>}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-xs">{formatINR(ex.amount_inr)}</td>
                      <td className="py-2.5 text-right">
                        <Button size="sm" variant="danger" onClick={() => handleDelete(ex.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
