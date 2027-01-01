import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sliders,
  UserCog,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { apiRequest } from '../services/api/client';
import { formatDateShort, formatINR } from '../utils/format';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KpiCard,
  LoadingSkeleton,
  Modal,
  SegmentedTabs,
  Select,
  Textarea,
} from '../components/ui';

type AdminTab = 'overview' | 'pricing' | 'payments';

interface AdminHealth {
  status: string;
  total_users: number;
  total_transactions: number;
  total_accounts: number;
  database?: string;
}

interface AdminBillingUser {
  user_id: string;
  email: string;
  name?: string;
  plan_id?: string;
  plan_tier?: string;
  billing_cycle?: string;
  status?: string;
  current_period_end?: string | null;
  last_payment_amount_inr?: number | null;
  last_payment_status?: string | null;
}

interface AdminPaymentRow {
  txnid?: string;
  user_id?: string;
  email?: string;
  plan_id?: string;
  amount_inr?: number;
  status?: string;
  provider?: string;
  created_at?: string;
}

interface AdminPricingConfig {
  pro_monthly_inr?: number;
  pro_annual_inr?: number;
  pro_lifetime_inr?: number;
  trial_days?: number;
  updated_at?: string;
}

interface AdminPricingOverride {
  user_id: string;
  email?: string;
  pro_monthly_inr?: number | null;
  pro_annual_inr?: number | null;
  pro_lifetime_inr?: number | null;
  note?: string | null;
}

export function AdminPage() {
  const { state, navigate, isDemoPreview, setDemoPreview, pushToast } = usePocketFi();
  const isAdmin = state.profile.role === 'admin';

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [billingOverview, setBillingOverview] = useState<Record<string, unknown> | null>(null);
  const [billingUsers, setBillingUsers] = useState<AdminBillingUser[]>([]);
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [pricingConfig, setPricingConfig] = useState<AdminPricingConfig>({
    pro_monthly_inr: 49,
    pro_annual_inr: 499,
    pro_lifetime_inr: 999,
    trial_days: 7,
  });
  const [overrides, setOverrides] = useState<AdminPricingOverride[]>([]);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'free' | 'pro'>('all');

  const [planTarget, setPlanTarget] = useState<AdminBillingUser | null>(null);
  const [planAction, setPlanAction] = useState<'set_plan' | 'grant_pro_trial' | 'revoke_to_free'>('set_plan');
  const [planId, setPlanId] = useState<'pro_monthly' | 'pro_annual' | 'pro_lifetime' | 'free'>('pro_monthly');
  const [planNote, setPlanNote] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const [overrideTarget, setOverrideTarget] = useState<AdminBillingUser | null>(null);
  const [overrideMonthly, setOverrideMonthly] = useState('');
  const [overrideAnnual, setOverrideAnnual] = useState('');
  const [overrideLifetime, setOverrideLifetime] = useState('');
  const [overrideNote, setOverrideNote] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  const [resetTarget, setResetTarget] = useState<AdminBillingUser | null>(null);
  const [savingPricing, setSavingPricing] = useState(false);

  const [cfgMonthly, setCfgMonthly] = useState('49');
  const [cfgAnnual, setCfgAnnual] = useState('499');
  const [cfgLifetime, setCfgLifetime] = useState('999');
  const [cfgTrialDays, setCfgTrialDays] = useState('7');
  const [cfgNote, setCfgNote] = useState('');

  const loadData = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [h, ov, uRes, pRes, prRes] = await Promise.all([
        apiRequest<AdminHealth>('/admin/health'),
        apiRequest<Record<string, unknown>>('/admin/billing/overview'),
        apiRequest<{ users: AdminBillingUser[] }>('/admin/billing/users'),
        apiRequest<{ payments: AdminPaymentRow[] }>('/admin/billing/payments?limit=100'),
        apiRequest<{ config: AdminPricingConfig; overrides: AdminPricingOverride[] }>('/admin/billing/pricing'),
      ]);
      setHealth(h);
      setBillingOverview(ov);
      setBillingUsers(uRes.users || []);
      setPayments(pRes.payments || []);
      if (prRes?.config) {
        setPricingConfig(prRes.config);
        setCfgMonthly(String(prRes.config.pro_monthly_inr ?? 49));
        setCfgAnnual(String(prRes.config.pro_annual_inr ?? 499));
        setCfgLifetime(String(prRes.config.pro_lifetime_inr ?? 999));
        setCfgTrialDays(String(prRes.config.trial_days ?? 7));
      }
      setOverrides(prRes?.overrides || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [isAdmin]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return billingUsers.filter((u) => {
      if (q && !(u.name || '').toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) {
        return false;
      }
      const tier = (u.plan_tier || 'free').toLowerCase();
      if (filter === 'free') return tier === 'free';
      if (filter === 'pro') return tier !== 'free';
      return true;
    });
  }, [billingUsers, search, filter]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <ErrorState
          title="Admin access required"
          description="This console is restricted to PocketFi administrator accounts."
          onRetry={() => navigate('/app/overview')}
        />
      </div>
    );
  }

  const handleSaveGlobalPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    const monthly = Number(cfgMonthly);
    const annual = Number(cfgAnnual);
    const lifetime = Number(cfgLifetime);
    const trialDays = Number(cfgTrialDays);
    if (!Number.isFinite(monthly) || monthly < 1 || !Number.isFinite(annual) || annual < 1 || !Number.isFinite(lifetime) || lifetime < 1) {
      pushToast('Invalid pricing', 'All Pro prices must be at least ₹1.', 'error');
      return;
    }
    setSavingPricing(true);
    try {
      await apiRequest('/admin/billing/pricing', {
        method: 'PUT',
        body: {
          pro_monthly_inr: monthly,
          pro_annual_inr: annual,
          pro_lifetime_inr: lifetime,
          trial_days: Number.isFinite(trialDays) ? trialDays : 7,
          note: cfgNote.trim() || undefined,
        },
      });
      pushToast('Global pricing updated', `Pro set to ₹${monthly}/mo · ₹${annual}/yr · ₹${lifetime} lifetime.`, 'success');
      setCfgNote('');
      await loadData();
    } catch (err) {
      pushToast('Pricing update failed', err instanceof Error ? err.message : 'Unable to save pricing.', 'error');
    } finally {
      setSavingPricing(false);
    }
  };

  const handleSavePlan = async () => {
    if (!planTarget) return;
    setSavingPlan(true);
    try {
      await apiRequest(`/admin/billing/users/${encodeURIComponent(planTarget.user_id)}/plan`, {
        method: 'POST',
        body: {
          action: planAction,
          plan_id: planAction === 'set_plan' ? planId : undefined,
          note: planNote.trim() || undefined,
        },
      });
      pushToast('User plan updated', `Updated billing plan for ${planTarget.email}.`, 'success');
      setPlanTarget(null);
      setPlanNote('');
      await loadData();
    } catch (err) {
      pushToast('Plan update failed', err instanceof Error ? err.message : 'Unable to update plan.', 'error');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveUserOverride = async () => {
    if (!overrideTarget) return;
    setSavingOverride(true);
    try {
      await apiRequest(`/admin/billing/users/${encodeURIComponent(overrideTarget.user_id)}/pricing`, {
        method: 'PUT',
        body: {
          pro_monthly_inr: overrideMonthly ? Number(overrideMonthly) : null,
          pro_annual_inr: overrideAnnual ? Number(overrideAnnual) : null,
          pro_lifetime_inr: overrideLifetime ? Number(overrideLifetime) : null,
          note: overrideNote.trim() || undefined,
        },
      });
      pushToast('User pricing override saved', `Custom pricing saved for ${overrideTarget.email}.`, 'success');
      setOverrideTarget(null);
      await loadData();
    } catch (err) {
      pushToast('Override failed', err instanceof Error ? err.message : 'Unable to save override.', 'error');
    } finally {
      setSavingOverride(false);
    }
  };

  const handleResetUserData = async () => {
    if (!resetTarget) return;
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(resetTarget.user_id)}/reset-data`, {
        method: 'POST',
      });
      pushToast('User data reset', `Financial records reset for ${resetTarget.email}.`, 'success');
      setResetTarget(null);
      await loadData();
    } catch (err) {
      pushToast('Reset failed', err instanceof Error ? err.message : 'Unable to reset user data.', 'error');
    }
  };

  const mrrValue = Number(billingOverview?.mrr_inr ?? billingOverview?.monthly_recurring_revenue_inr ?? 0);
  const activeProCount = billingUsers.filter((u) => (u.plan_tier || 'free') !== 'free').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Shield className="h-5 w-5 text-emerald-600" />
            Admin Operations Console
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Live user directory, Pro pricing controls (₹49/mo · ₹499/yr · ₹999 lifetime), and Razorpay payment ledger.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={isDemoPreview ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              const next = !isDemoPreview;
              setDemoPreview(next);
              pushToast(
                next ? 'Demo Workspace enabled' : 'Returned to Live Workspace',
                next ? 'Showing isolated admin sample workspace.' : 'Showing live PostgreSQL account data.',
                'neutral'
              );
            }}
          >
            {isDemoPreview ? 'Exit Demo Workspace' : 'Preview Demo Workspace'}
          </Button>
          <Button variant="secondary" size="sm" onClick={loadData}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      <SegmentedTabs
        tabs={[
          { value: 'overview', label: 'Overview & Users' },
          { value: 'pricing', label: 'Pro Pricing Controls' },
          { value: 'payments', label: 'Payments' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState title="Unable to load admin metrics" description={error} onRetry={loadData} />
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="Registered Users" value={String(health?.total_users ?? billingUsers.length)} />
                <KpiCard label="Active Pro Users" value={String(activeProCount)} />
                <KpiCard label="Tracked Accounts" value={String(health?.total_accounts ?? 0)} />
                <KpiCard label="Est. MRR" value={formatINR(mrrValue)} />
              </div>

              <Card className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row gap-3 justify-between">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search users by name or email..."
                      className="pl-9"
                    />
                  </div>
                  <div className="flex gap-2">
                    {(['all', 'free', 'pro'] as const).map((f) => (
                      <Button
                        key={f}
                        size="sm"
                        variant={filter === f ? 'primary' : 'secondary'}
                        onClick={() => setFilter(f)}
                        className="capitalize"
                      >
                        {f}
                      </Button>
                    ))}
                  </div>
                </div>

                {filteredUsers.length === 0 ? (
                  <EmptyState title="No matching users" description="Adjust your search or plan filter." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                          <th className="py-2 pr-4">User</th>
                          <th className="py-2 pr-4">Plan</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4">Renews / Ends</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                        {filteredUsers.map((u) => (
                          <tr key={u.user_id}>
                            <td className="py-3 pr-4">
                              <div className="font-medium text-zinc-900 dark:text-zinc-100">{u.name || u.email}</div>
                              <div className="text-xs text-zinc-500">{u.email}</div>
                            </td>
                            <td className="py-3 pr-4 capitalize">
                              <span className="font-medium">{(u.plan_id || u.plan_tier || 'free').replace('_', ' ')}</span>
                            </td>
                            <td className="py-3 pr-4 capitalize text-zinc-600 dark:text-zinc-300">
                              {u.status || 'active'}
                            </td>
                            <td className="py-3 pr-4 font-mono text-xs text-zinc-500">
                              {u.billing_cycle === 'lifetime'
                                ? 'Lifetime'
                                : u.current_period_end
                                  ? formatDateShort(u.current_period_end)
                                  : '—'}
                            </td>
                            <td className="py-3 text-right">
                              <div className="inline-flex gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setPlanTarget(u);
                                    setPlanAction('set_plan');
                                    setPlanId('pro_monthly');
                                  }}
                                >
                                  <UserCog className="h-3.5 w-3.5" />
                                  Plan
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setOverrideTarget(u);
                                    setOverrideMonthly(String(pricingConfig.pro_monthly_inr ?? 49));
                                    setOverrideAnnual(String(pricingConfig.pro_annual_inr ?? 499));
                                    setOverrideLifetime(String(pricingConfig.pro_lifetime_inr ?? 999));
                                    setOverrideNote('');
                                  }}
                                >
                                  <Sliders className="h-3.5 w-3.5" />
                                  Price
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => setResetTarget(u)}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}

          {tab === 'pricing' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-5 sm:p-6">
                <h2 className="text-base font-semibold mb-1">Global Pro Pricing</h2>
                <p className="text-xs text-zinc-500 mb-4">
                  Controls the live checkout prices served by <code className="font-mono">/api/v1/billing/plans</code>.
                </p>
                <form onSubmit={handleSaveGlobalPricing} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="Pro Monthly (₹)">
                      <Input
                        type="number"
                        min={1}
                        max={100000}
                        value={cfgMonthly}
                        onChange={(e) => setCfgMonthly(e.target.value)}
                      />
                    </Field>
                    <Field label="Pro Annual (₹)">
                      <Input
                        type="number"
                        min={1}
                        max={100000}
                        value={cfgAnnual}
                        onChange={(e) => setCfgAnnual(e.target.value)}
                      />
                    </Field>
                    <Field label="Pro Lifetime (₹)">
                      <Input
                        type="number"
                        min={1}
                        max={100000}
                        value={cfgLifetime}
                        onChange={(e) => setCfgLifetime(e.target.value)}
                      />
                    </Field>
                  </div>
                  <Field label="Trial Days">
                    <Input
                      type="number"
                      min={0}
                      max={90}
                      value={cfgTrialDays}
                      onChange={(e) => setCfgTrialDays(e.target.value)}
                    />
                  </Field>
                  <Field label="Change Note">
                    <Input
                      value={cfgNote}
                      onChange={(e) => setCfgNote(e.target.value)}
                      placeholder="Reason for pricing change (logged in audit)"
                    />
                  </Field>
                  <Button type="submit" disabled={savingPricing}>
                    {savingPricing ? 'Saving...' : 'Save Global Pricing'}
                  </Button>
                </form>
              </Card>

              <Card className="p-5 sm:p-6 space-y-3">
                <h2 className="text-base font-semibold">Per-User Pricing Overrides</h2>
                {overrides.length === 0 ? (
                  <EmptyState
                    title="No custom overrides"
                    description="Use the Price action on any user in Overview & Users to set user-specific Pro pricing."
                  />
                ) : (
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
                    {overrides.map((ov) => (
                      <div key={ov.user_id} className="py-2.5 flex justify-between gap-3">
                        <div>
                          <div className="font-medium">{ov.email || ov.user_id}</div>
                          {ov.note && <div className="text-xs text-zinc-500">{ov.note}</div>}
                        </div>
                        <div className="text-right font-mono text-xs text-zinc-600 dark:text-zinc-300">
                          {ov.pro_monthly_inr != null ? `₹${ov.pro_monthly_inr}/mo · ` : ''}
                          {ov.pro_annual_inr != null ? `₹${ov.pro_annual_inr}/yr · ` : ''}
                          {ov.pro_lifetime_inr != null ? `₹${ov.pro_lifetime_inr} life` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {tab === 'payments' && (
            <Card className="p-5 sm:p-6">
              <h2 className="text-base font-semibold mb-4 flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-600" />
                Recent Billing Transactions
              </h2>
              {payments.length === 0 ? (
                <EmptyState title="No payments recorded yet" description="Completed and pending Razorpay orders appear here." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                        <th className="py-2 pr-4">Txn ID</th>
                        <th className="py-2 pr-4">User</th>
                        <th className="py-2 pr-4">Plan</th>
                        <th className="py-2 pr-4">Amount</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                      {payments.map((p, idx) => (
                        <tr key={p.txnid || idx}>
                          <td className="py-2.5 pr-4 font-mono text-xs">{p.txnid || '—'}</td>
                          <td className="py-2.5 pr-4">{p.email || p.user_id || '—'}</td>
                          <td className="py-2.5 pr-4 capitalize">{(p.plan_id || '—').replace('_', ' ')}</td>
                          <td className="py-2.5 pr-4 font-mono">{formatINR(Number(p.amount_inr ?? 0))}</td>
                          <td className="py-2.5 pr-4 capitalize">{p.status || '—'}</td>
                          <td className="py-2.5 font-mono text-xs text-zinc-500">
                            {p.created_at ? formatDateShort(p.created_at) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {planTarget && (
        <Modal open={Boolean(planTarget)} title={`Update Plan — ${planTarget.email}`} onClose={() => setPlanTarget(null)}>
          <div className="space-y-4">
            <Field label="Action">
              <Select
                value={planAction}
                onChange={(e) => setPlanAction(e.target.value as typeof planAction)}
              >
                <option value="set_plan">Set Plan Directly</option>
                <option value="grant_pro_trial">Grant Pro Trial</option>
                <option value="revoke_to_free">Revoke to Free</option>
              </Select>
            </Field>
            {planAction === 'set_plan' && (
              <Field label="Target Plan">
                <Select value={planId} onChange={(e) => setPlanId(e.target.value as typeof planId)}>
                  <option value="pro_monthly">Pro Monthly</option>
                  <option value="pro_annual">Pro Annual</option>
                  <option value="pro_lifetime">Pro Lifetime</option>
                  <option value="free">Free</option>
                </Select>
              </Field>
            )}
            <Field label="Audit Note">
              <Textarea
                rows={2}
                value={planNote}
                onChange={(e) => setPlanNote(e.target.value)}
                placeholder="Optional note for billing audit log"
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPlanTarget(null)}>
                Cancel
              </Button>
              <Button onClick={handleSavePlan} disabled={savingPlan}>
                {savingPlan ? 'Saving...' : 'Apply Plan'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {overrideTarget && (
        <Modal
          open={Boolean(overrideTarget)}
          title={`Custom Pricing — ${overrideTarget.email}`}
          onClose={() => setOverrideTarget(null)}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Monthly (₹)">
                <Input type="number" min={1} value={overrideMonthly} onChange={(e) => setOverrideMonthly(e.target.value)} />
              </Field>
              <Field label="Annual (₹)">
                <Input type="number" min={1} value={overrideAnnual} onChange={(e) => setOverrideAnnual(e.target.value)} />
              </Field>
              <Field label="Lifetime (₹)">
                <Input type="number" min={1} value={overrideLifetime} onChange={(e) => setOverrideLifetime(e.target.value)} />
              </Field>
            </div>
            <Field label="Note">
              <Input value={overrideNote} onChange={(e) => setOverrideNote(e.target.value)} placeholder="Reason for override" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOverrideTarget(null)}>
                Cancel
              </Button>
              <Button onClick={handleSaveUserOverride} disabled={savingOverride}>
                {savingOverride ? 'Saving...' : 'Save Override'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title="Reset User Financial Data?"
        message={`This clears accounts, transactions, budgets, and goals for ${resetTarget?.email}.`}
        confirmLabel="Reset Data"
        onConfirm={handleResetUserData}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}
