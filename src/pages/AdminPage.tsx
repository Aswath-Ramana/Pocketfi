import React, { useEffect, useState } from 'react';
import { RefreshCw, Shield } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { apiRequest } from '../services/api/client';
import {
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  Textarea,
} from '../components/ui';
import {
  ADMIN_TABS,
  AdminBillingUser,
  AdminPaymentRow,
  AdminPricingConfig,
  AdminPricingOverride,
  AdminTab,
} from '../components/admin/types';
import { ExecOverviewTab } from '../components/admin/ExecOverviewTab';
import { UsersTab } from '../components/admin/UsersTab';
import { AiUsageTab } from '../components/admin/AiUsageTab';
import { SpendingsTab } from '../components/admin/SpendingsTab';
import { PromosPricingTab } from '../components/admin/PromosPricingTab';
import { PaymentsGstTab } from '../components/admin/PaymentsGstTab';
import { SupportInboxTab } from '../components/admin/SupportInboxTab';
import { SystemAuditTab } from '../components/admin/SystemAuditTab';

const VALID_TABS = new Set<string>(ADMIN_TABS.map((t) => t.value));

export function AdminPage() {
  const { state, route, navigate, isDemoPreview, setDemoPreview, pushToast } = usePocketFi();
  const isAdmin = state.profile.role === 'admin';

  // Deep-linkable tab synced with #/app/admin?tab=...
  const activeTab: AdminTab = VALID_TABS.has(route.hash) ? (route.hash as AdminTab) : 'overview';
  const setTab = (next: AdminTab) => navigate('/app/admin', next);

  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [billingUsers, setBillingUsers] = useState<AdminBillingUser[]>([]);
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [pricingConfig, setPricingConfig] = useState<AdminPricingConfig>({
    pro_monthly_inr: 49,
    pro_annual_inr: 499,
    pro_lifetime_inr: 999,
    founder_seat_cap: 200,
    founder_seats_claimed: 0,
    trial_days: 7,
  });
  const [overrides, setOverrides] = useState<AdminPricingOverride[]>([]);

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

  const loadData = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [uRes, pRes, prRes] = await Promise.all([
        apiRequest<{ users: AdminBillingUser[] }>('/admin/billing/users'),
        apiRequest<{ payments: AdminPaymentRow[] }>('/admin/billing/payments?limit=250'),
        apiRequest<{ config: AdminPricingConfig; overrides: AdminPricingOverride[] }>('/admin/billing/pricing'),
      ]);
      setBillingUsers(uRes.users || []);
      setPayments(pRes.payments || []);
      if (prRes?.config) setPricingConfig(prRes.config);
      setOverrides(prRes?.overrides || []);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [isAdmin]);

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

  const handleSaveGlobalPricing = async (payload: {
    pro_monthly_inr: number;
    pro_annual_inr: number;
    pro_lifetime_inr: number;
    founder_seat_cap: number;
    trial_days: number;
    note?: string;
  }) => {
    try {
      await apiRequest('/admin/billing/pricing', { method: 'PUT', body: payload });
      pushToast('Global pricing updated', `Pro set to ₹${payload.pro_monthly_inr}/mo · ₹${payload.pro_annual_inr}/yr · ₹${payload.pro_lifetime_inr} lifetime.`, 'success');
      await loadData();
    } catch (err) {
      pushToast('Pricing update failed', err instanceof Error ? err.message : 'Unable to save pricing.', 'error');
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Shield className="h-5 w-5 text-emerald-600" />
            Admin Operations Command Center
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Revenue, AI observability, org P&L, promos, GST billing, DPDP support inbox, and immutable audit trail.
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

      {/* 8-Tab Responsive Bar with Horizontal Scroll Fade */}
      <div className="relative">
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar border-b border-zinc-200 dark:border-zinc-800">
          {ADMIN_TABS.map((t) => {
            const active = activeTab === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setTab(t.value)}
                className={`px-3.5 py-2 text-sm font-medium whitespace-nowrap rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-500/10'
                    : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-white dark:from-zinc-950 to-transparent sm:hidden" />
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState title="Unable to load admin metrics" description={error} onRetry={loadData} />
      ) : (
        <>
          {activeTab === 'overview' && <ExecOverviewTab refreshKey={refreshKey} />}
          {activeTab === 'users' && (
            <UsersTab
              users={billingUsers}
              onSelectPlan={(u) => {
                setPlanTarget(u);
                setPlanAction('set_plan');
                setPlanId('pro_monthly');
              }}
              onSelectPrice={(u) => {
                setOverrideTarget(u);
                setOverrideMonthly(String(pricingConfig.pro_monthly_inr ?? 49));
                setOverrideAnnual(String(pricingConfig.pro_annual_inr ?? 499));
                setOverrideLifetime(String(pricingConfig.pro_lifetime_inr ?? 999));
                setOverrideNote('');
              }}
              onSelectReset={(u) => setResetTarget(u)}
              onRefresh={loadData}
              pushToast={pushToast}
            />
          )}
          {activeTab === 'ai' && <AiUsageTab refreshKey={refreshKey} pushToast={pushToast} />}
          {activeTab === 'spendings' && <SpendingsTab refreshKey={refreshKey} pushToast={pushToast} />}
          {activeTab === 'promos' && (
            <PromosPricingTab
              pricingConfig={pricingConfig}
              overrides={overrides}
              refreshKey={refreshKey}
              onSaveGlobalPricing={handleSaveGlobalPricing}
              pushToast={pushToast}
            />
          )}
          {activeTab === 'payments' && <PaymentsGstTab payments={payments} />}
          {activeTab === 'support' && <SupportInboxTab refreshKey={refreshKey} pushToast={pushToast} />}
          {activeTab === 'system' && <SystemAuditTab refreshKey={refreshKey} pushToast={pushToast} />}
        </>
      )}

      {planTarget && (
        <Modal open={Boolean(planTarget)} title={`Update Plan — ${planTarget.email}`} onClose={() => setPlanTarget(null)}>
          <div className="space-y-4">
            <Field label="Action">
              <Select value={planAction} onChange={(e) => setPlanAction(e.target.value as typeof planAction)}>
                <option value="set_plan">Set Plan Directly</option>
                <option value="grant_pro_trial">Grant Pro Trial (7 days)</option>
                <option value="revoke_to_free">Revoke to Free</option>
              </Select>
            </Field>
            {planAction === 'set_plan' && (
              <Field label="Target Plan">
                <Select value={planId} onChange={(e) => setPlanId(e.target.value as typeof planId)}>
                  <option value="free">Free</option>
                  <option value="pro_monthly">Pro Monthly</option>
                  <option value="pro_annual">Pro Annual</option>
                  <option value="pro_lifetime">Pro Lifetime</option>
                </Select>
              </Field>
            )}
            <Field label="Audit Note">
              <Textarea rows={2} value={planNote} onChange={(e) => setPlanNote(e.target.value)} placeholder="Optional note for admin audit log" />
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
        <Modal open={Boolean(overrideTarget)} title={`Custom Pricing — ${overrideTarget.email}`} onClose={() => setOverrideTarget(null)}>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Pro Monthly (₹)">
                <Input type="number" min={1} value={overrideMonthly} onChange={(e) => setOverrideMonthly(e.target.value)} />
              </Field>
              <Field label="Pro Annual (₹)">
                <Input type="number" min={1} value={overrideAnnual} onChange={(e) => setOverrideAnnual(e.target.value)} />
              </Field>
              <Field label="Pro Lifetime (₹)">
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
        message={`This clears all accounts, transactions, budgets, and goals for ${resetTarget?.email}. This action is recorded in admin_audit_logs.`}
        confirmLabel="Reset Data"
        onConfirm={handleResetUserData}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}
