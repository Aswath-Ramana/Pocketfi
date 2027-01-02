import React, { useMemo, useState } from 'react';
import { CreditCard, Download, Search } from 'lucide-react';
import { API_V1_BASE } from '../../services/api/client';
import { formatDateShort, formatINR } from '../../utils/format';
import { Button, Card, EmptyState, Input, KpiCard, Select } from '../ui';
import { AdminPaymentRow, normalizePlanLabel } from './types';

export function PaymentsGstTab({ payments }: { payments: AdminPaymentRow[] }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== 'all' && (p.status || '').toLowerCase() !== statusFilter) return false;
      if (q) {
        const hay = `${p.provider_txn_id || ''} ${p.user_email || ''} ${p.plan_id || ''} ${p.razorpay_payment_id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const d = (p.paid_at || p.created_at || '').slice(0, 10);
      if (dateFrom && d && d < dateFrom) return false;
      if (dateTo && d && d > dateTo) return false;
      return true;
    });
  }, [payments, search, statusFilter, dateFrom, dateTo]);

  const grossCaptured = filtered
    .filter((p) => p.status === 'captured')
    .reduce((s, p) => s + Number(p.amount_inr || 0), 0);
  const taxableValue = grossCaptured / 1.18;
  const gstAmount = grossCaptured - taxableValue;

  const handleCsvExport = () => {
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    const url = `${API_V1_BASE}/admin/payments/export.csv?${params.toString()}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
        <KpiCard label="Gross Captured" value={formatINR(grossCaptured)} sublabel={`${filtered.filter((p) => p.status === 'captured').length} payments`} />
        <KpiCard label="Taxable Value (ex-GST)" value={formatINR(taxableValue)} sublabel="Base revenue" />
        <KpiCard label="GST Liability (18% incl.)" value={formatINR(gstAmount)} sublabel="Ready for GSTR-1" />
      </div>

      <Card className="p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
          <div className="flex flex-wrap gap-2 flex-1">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search txn ID or email..." className="pl-9" />
            </div>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
              <option value="all">All Status</option>
              <option value="captured">Captured</option>
              <option value="created">Created</option>
              <option value="failed">Failed</option>
              <option value="pending">Pending</option>
            </Select>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-36" />
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-36" />
          </div>
          <Button size="sm" variant="secondary" onClick={handleCsvExport} className="self-start lg:self-center shrink-0 whitespace-nowrap">
            <Download className="h-3.5 w-3.5" />
            Export GST CSV
          </Button>
        </div>

        <h2 className="text-sm font-semibold flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-emerald-600" />
          Payment Ledger
        </h2>

        {filtered.length === 0 ? (
          <EmptyState title="No matching payments" description="Adjust filters or wait for Razorpay orders." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                  <th className="py-2 pr-3">Txn ID</th>
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3 text-right">Gross (₹)</th>
                  <th className="py-2 pr-3 text-right">GST (18%)</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {filtered.map((p, idx) => {
                  const gross = Number(p.amount_inr ?? 0);
                  const gst = gross - gross / 1.18;
                  return (
                    <tr key={p.id || p.provider_txn_id || idx}>
                      <td className="py-2.5 pr-3 font-mono text-xs">{p.provider_txn_id || '—'}</td>
                      <td className="py-2.5 pr-3">{p.user_email || p.user_id || '—'}</td>
                      <td className="py-2.5 pr-3">{normalizePlanLabel(p.plan_id)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-xs">{formatINR(gross)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-xs text-zinc-500">{formatINR(gst)}</td>
                      <td className="py-2.5 pr-3 capitalize">{p.status || '—'}</td>
                      <td className="py-2.5 font-mono text-xs text-zinc-500">
                        {p.created_at ? formatDateShort(p.created_at) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
