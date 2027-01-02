import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Download, Edit3, KeyRound, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import {
  BudgetBucket,
  CategoryDef,
  DensityMode,
  ExemptRule,
  RecurringEntry,
  SettingsTab,
  TextSize,
  ThemeMode,
} from '../types';
import { formatDateShort, formatINR, formatPlanLabel, todayISO } from '../utils/format';
import { authApi } from '../services/api/authApi';
import { logoutSession } from '../services/session';
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  SegmentedTabs,
  Select,
} from '../components/ui';
import { CheckoutPanel, UsageMeter } from '../components/BillingWidgets';
import {
  BillingManageResponse,
  BillingStatusResponse,
  cancelBillingSubscription,
  fetchBillingManage,
  fetchBillingStatus,
  reactivateBillingSubscription,
} from '../services/billing';
import { API_V1_BASE, apiRequest } from '../services/api/client';
import { PrivacyPreferencesDTO } from '../services/api/contracts';
import { SecurityCards } from '../components/settings/SecurityCards';
import { NotificationsTab } from '../components/settings/NotificationsTab';
import { IntegrationsMcpCard } from '../components/settings/IntegrationsMcpCard';
import { PwaInstallCard } from '../components/settings/PwaInstallCard';

type LocalSettingsTab = SettingsTab | 'integrations' | 'notifications';

const SETTINGS_TABS: { id: LocalSettingsTab; label: string }[] = [
  { id: 'profile', label: 'Profile & Security' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'privacy', label: 'Privacy & Data' },
  { id: 'pro', label: 'PocketFi Pro' },
  { id: 'appearance', label: 'Theme & Appearance' },
  { id: 'recurring', label: 'Recurring Entries' },
  { id: 'categories', label: 'Categories' },
  { id: 'exempt', label: 'Exempt Rules' },
  { id: 'integrations', label: 'Integrations (MCP)' },
];

const VALID_SETTINGS_TABS = new Set<string>(SETTINGS_TABS.map((t) => t.id));

export function SettingsPage() {
  const {
    state,
    route,
    navigate,
    entitlements,
    setTheme,
    setDensity,
    setTextSize,
    updateProfile,
    upsertRecurring,
    deleteRecurring,
    upsertCategory,
    deleteCategory,
    upsertExemptRule,
    deleteExemptRule,
    resetDemoData,
    eraseAllUserData,
    pushToast,
  } = usePocketFi();

  // Deep-linkable tab synced with #/app/settings?tab=...
  const rawRouteTab = route.hash === 'billing' ? 'pro' : route.hash;
  const tab: LocalSettingsTab = VALID_SETTINGS_TABS.has(rawRouteTab)
    ? (rawRouteTab as LocalSettingsTab)
    : 'profile';
  const setTab = (next: LocalSettingsTab) => navigate('/app/settings', next);
  const [proSubTab, setProSubTab] = useState<'overview' | 'subscription' | 'change_plan' | 'plans_promo'>('overview');
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [resetDataModalOpen, setResetDataModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetSecret, setResetSecret] = useState('');
  const [resettingData, setResettingData] = useState(false);

  const [recModal, setRecModal] = useState<Partial<RecurringEntry> | null>(null);
  const [catModal, setCatModal] = useState<Partial<CategoryDef> | null>(null);
  const [ruleModal, setRuleModal] = useState<Partial<ExemptRule> | null>(null);

  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({ cat_food: true });
  const [catKindFilter, setCatKindFilter] = useState<'all' | 'expense' | 'income' | 'investment'>('expense');
  const [inlineSubDraft, setInlineSubDraft] = useState<Record<string, string>>({});
  const [editingSub, setEditingSub] = useState<{ catId: string; index: number; value: string } | null>(null);

  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [billingManage, setBillingManage] = useState<BillingManageResponse | null>(null);
  const [billingBusy, setBillingBusy] = useState(false);
  const [privacyPrefs, setPrivacyPrefs] = useState<PrivacyPreferencesDTO>({
    store_bank_sms: true,
    store_full_loan_numbers: false,
    arthur_ledger_context: true,
    personalized_insights: state.profile.consents.analyticsOptIn,
  });

  const backendTier = (billingStatus?.plan_tier ?? '').toLowerCase();
  const isPro = state.profile.planTier === 'pro' || (backendTier !== '' && backendTier !== 'free');

  useEffect(() => {
    setProSubTab('overview');
  }, [isPro]);

  useEffect(() => {
    if (tab === 'privacy') {
      authApi.fetchPrivacyPreferences().then((res) => {
        if (res?.preferences) setPrivacyPrefs(res.preferences);
      }).catch(() => {});
      return;
    }
    if (tab !== 'pro') return;
    let cancelled = false;
    Promise.allSettled([fetchBillingStatus(), fetchBillingManage()]).then(([statusRes, manageRes]) => {
      if (cancelled) return;
      if (statusRes.status === 'fulfilled') {
        setBillingStatus(statusRes.value);
        const tier = (statusRes.value?.plan_tier ?? '').toLowerCase();
        const normalized: 'free' | 'pro' = tier && tier !== 'free' ? 'pro' : 'free';
        if (normalized !== state.profile.planTier) {
          updateProfile({ planTier: normalized });
        }
      }
      if (manageRes.status === 'fulfilled') setBillingManage(manageRes.value);
    });
    return () => {
      cancelled = true;
    };
  }, [tab, isPro]);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pocketfi_export_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Export downloaded', 'JSON backup saved locally.', 'success');
  };

  const handleAddInlineSub = (cat: CategoryDef) => {
    const name = (inlineSubDraft[cat.id] ?? '').trim();
    if (!name) return;
    if (cat.subCategories.some((s) => s.toLowerCase() === name.toLowerCase())) {
      pushToast('Sub-category already exists', name, 'error');
      return;
    }
    upsertCategory({ ...cat, subCategories: [...cat.subCategories, name] });
    setInlineSubDraft((prev) => ({ ...prev, [cat.id]: '' }));
    pushToast('Sub-category added', `${cat.name} → ${name}`, 'success');
  };

  const handleSaveEditedSub = (cat: CategoryDef) => {
    if (!editingSub || editingSub.catId !== cat.id) return;
    const nextName = editingSub.value.trim();
    if (!nextName) return;
    const updated = cat.subCategories.map((s, idx) => (idx === editingSub.index ? nextName : s));
    upsertCategory({ ...cat, subCategories: updated });
    setEditingSub(null);
    pushToast('Sub-category renamed', `${cat.name} → ${nextName}`, 'success');
  };

  const handleDeleteSub = (cat: CategoryDef, index: number) => {
    const removed = cat.subCategories[index];
    upsertCategory({ ...cat, subCategories: cat.subCategories.filter((_, i) => i !== index) });
    pushToast('Sub-category removed', `${cat.name} → ${removed}`, 'neutral');
  };

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start">
      {/* Left rail on desktop / horizontal chip bar with fade cue on mobile */}
      <div className="relative w-full lg:w-56 shrink-0">
        <nav
          aria-label="Settings navigation"
          className="w-full flex lg:flex-col gap-1 overflow-x-auto no-scrollbar pb-1 pr-6 lg:pb-0 lg:pr-0"
        >
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap text-left shrink-0 cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="lg:hidden pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-[#f8f9fa] dark:from-[#090d12] to-transparent" />
      </div>

      {/* Main settings panel */}
      <div className="flex-1 w-full min-w-0 max-w-3xl space-y-4">
        {/* 1. PROFILE */}
        {tab === 'profile' && (
          <>
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Profile & Preferences</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Manage account details, currency display, text size, and notifications.
                </p>
              </div>
              <span className="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60">
                Auto-saved
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full Name">
                <Input value={state.profile.name} onChange={(e) => updateProfile({ name: e.target.value })} />
              </Field>
              <Field label="Email">
                <Input type="email" value={state.profile.email} onChange={(e) => updateProfile({ email: e.target.value })} />
              </Field>
              <Field label="City">
                <Input value={state.profile.city} onChange={(e) => updateProfile({ city: e.target.value })} />
              </Field>
              <Field label="Primary Currency">
                <Select
                  value={state.profile.currency}
                  onChange={(e) => updateProfile({ currency: e.target.value as 'INR' | 'USD' | 'EUR' })}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($) — ref ₹{state.profile.fxUsdToInr}</option>
                  <option value="EUR">EUR (€) — ref ₹{state.profile.fxEurToInr}</option>
                </Select>
              </Field>
              <Field label="USD → INR FX Reference">
                <Input
                  type="number"
                  step="0.1"
                  value={state.profile.fxUsdToInr}
                  onChange={(e) => updateProfile({ fxUsdToInr: Number(e.target.value) || 84.5 })}
                  className="font-mono tabular-nums"
                />
              </Field>
              <Field label="Text Size">
                <Select value={state.textSize} onChange={(e) => setTextSize(e.target.value as TextSize)}>
                  <option value="compact">Compact</option>
                  <option value="normal">Normal (Default)</option>
                  <option value="large">Large</option>
                </Select>
              </Field>
            </div>

            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <Button size="sm" variant="secondary" onClick={() => setTab('notifications')}>
                Manage Notification & Reminder Preferences →
              </Button>
            </div>
          </Card>
          <div className="mt-4">
            <SecurityCards
              pushToast={pushToast}
              onLogoutAllComplete={async () => {
                await logoutSession();
                navigate('/app/login');
              }}
            />
          </div>
          </>
        )}

        {/* 1B. NOTIFICATIONS & REMINDERS */}
        {tab === 'notifications' && <NotificationsTab pushToast={pushToast} />}

        {/* 2. PRIVACY & CONSENT */}
        {tab === 'privacy' && (
          <div className="space-y-4">
            <Card className="p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold">Privacy & Consent</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Control local data preferences, export records, or reset the workspace.
                </p>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
                <div className="py-3 flex items-center justify-between">
                  <div>
                    <div className="font-medium">Terms of Service</div>
                    <div className="text-xs text-zinc-500">Required for workspace usage</div>
                  </div>
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {state.profile.consents.termsAccepted ? 'Accepted' : 'Pending'}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <div>
                    <div className="font-medium">Privacy Notice</div>
                    <div className="text-xs text-zinc-500">Data remains in local browser storage</div>
                  </div>
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {state.profile.consents.privacyAccepted ? 'Accepted' : 'Pending'}
                  </span>
                </div>
                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="font-medium">SMS &amp; Statement Parsing Consent</div>
                    <div className="text-xs text-zinc-500">Allow parsing of pasted bank SMS and CSV/XLSX statements</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyPrefs.store_bank_sms}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setPrivacyPrefs((p) => ({ ...p, store_bank_sms: val }));
                      void authApi.updatePrivacyPreferences({ store_bank_sms: val });
                    }}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="font-medium">Store Full Loan Account Numbers</div>
                    <div className="text-xs text-zinc-500">Retain full loan references on liability records</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyPrefs.store_full_loan_numbers}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setPrivacyPrefs((p) => ({ ...p, store_full_loan_numbers: val }));
                      void authApi.updatePrivacyPreferences({ store_full_loan_numbers: val });
                    }}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="font-medium">Arthur AI Financial Context</div>
                    <div className="text-xs text-zinc-500">Allow Arthur AI to read ledger &amp; goal summaries for advice</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyPrefs.arthur_ledger_context}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setPrivacyPrefs((p) => ({ ...p, arthur_ledger_context: val }));
                      void authApi.updatePrivacyPreferences({ arthur_ledger_context: val });
                    }}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="font-medium">Optional Product Analytics &amp; Insights</div>
                    <div className="text-xs text-zinc-500">Anonymous usage feedback and personalized insights</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyPrefs.personalized_insights}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setPrivacyPrefs((p) => ({ ...p, personalized_insights: val }));
                      updateProfile({
                        consents: { ...state.profile.consents, analyticsOptIn: val },
                      });
                      void authApi.updatePrivacyPreferences({ personalized_insights: val });
                    }}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      const { fileName, json } = await authApi.exportDpdpSnapshot();
                      const blob = new Blob([json], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = fileName;
                      a.click();
                      URL.revokeObjectURL(url);
                      pushToast('DPDP Export downloaded', 'Full account backup saved.', 'success');
                    } catch {
                      exportJson();
                    }
                  }}
                >
                  <Download className="h-4 w-4" />
                  Export DPDP JSON Backup
                </Button>
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      const res = await fetch(`${API_V1_BASE}/privacy/export-csv`, { credentials: 'include' });
                      if (!res.ok) throw new Error('Export failed');
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `pocketfi_csv_${new Date().toISOString().slice(0, 10)}.zip`;
                      a.click();
                      URL.revokeObjectURL(url);
                      pushToast('CSV ZIP exported', 'Sanitized CSV backup downloaded.', 'success');
                    } catch {
                      pushToast('Export failed', 'Could not generate CSV archive.', 'error');
                    }
                  }}
                >
                  <Download className="h-4 w-4" />
                  Export CSVs (ZIP)
                </Button>
                {state.profile.role === 'admin' && (
                  <Button variant="secondary" onClick={() => setConfirmReset(true)}>
                    <RotateCcw className="h-4 w-4" />
                    Preview Demo Workspace
                  </Button>
                )}
              </div>
            </Card>

            <Card className="p-5 sm:p-6 border-amber-300 dark:border-amber-700/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
              <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300">Reset Financial Data (Keep Account)</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Clears all accounts, transactions, holdings, liabilities, budgets, goals, and imports while preserving your login, Pro subscription, and preferences.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setResetConfirmText('');
                  setResetSecret('');
                  setResetDataModalOpen(true);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Financial Data
              </Button>
            </Card>

            <Card className="p-5 sm:p-6 border-red-200 dark:border-red-900/60 space-y-3">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">Danger Zone</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Permanently delete your PocketFi account and erase all associated financial records.
              </p>
              <Button variant="danger" size="sm" onClick={() => setConfirmErase(true)}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete Account & Erase Data
              </Button>
            </Card>
          </div>
        )}

        {/* 3. POCKETFI PRO */}
        {tab === 'pro' && (
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">PocketFi Pro</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Current plan:{' '}
                  <strong>
                    {formatPlanLabel(
                      billingManage?.current_plan?.name || billingStatus?.plan_tier || state.profile.planTier,
                      billingStatus?.subscription?.status
                    )}
                  </strong>
                </p>
              </div>
            </div>

            {isPro ? (
              <SegmentedTabs
                tabs={[
                  { value: 'overview', label: 'Overview' },
                  { value: 'subscription', label: 'Subscription' },
                  { value: 'change_plan', label: 'Change Plan' },
                ]}
                value={proSubTab as 'overview' | 'subscription' | 'change_plan'}
                onChange={setProSubTab}
              />
            ) : (
              <SegmentedTabs
                tabs={[
                  { value: 'overview', label: 'Overview' },
                  { value: 'plans_promo', label: 'Plans & Promo' },
                ]}
                value={proSubTab as 'overview' | 'plans_promo'}
                onChange={setProSubTab}
              />
            )}

            {proSubTab === 'overview' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <UsageMeter
                    label="Arthur AI Quota"
                    used={state.arthurQuotaUsed}
                    limit={isPro ? Math.max(entitlements.arthurMonthlyLimit, 500) : entitlements.arthurMonthlyLimit}
                  />
                </div>
                <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <UsageMeter
                    label="Budget Categories"
                    used={state.budgets.length}
                    limit={isPro ? 999 : entitlements.maxBudgetCategories}
                  />
                </div>
                <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <UsageMeter
                    label="CSV/XLSX Imports"
                    used={state.imports.length}
                    limit={isPro ? 999 : entitlements.maxMonthlyImports}
                  />
                </div>
              </div>
            )}

            {isPro && proSubTab === 'subscription' && (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                  <span className="text-zinc-500">Plan</span>
                  <span className="capitalize font-medium">
                    {(billingManage?.current_plan?.name || billingStatus?.plan_tier || 'pro').replace('_', ' ')}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                  <span className="text-zinc-500">Billing Cycle</span>
                  <span className="capitalize font-medium">
                    {billingManage?.subscription?.billing_cycle ||
                      billingStatus?.subscription?.billing_cycle ||
                      state.profile.billingCycle}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                  <span className="text-zinc-500">
                    {billingStatus?.lifetime ||
                    (billingManage?.subscription?.billing_cycle || billingStatus?.subscription?.billing_cycle) === 'lifetime'
                      ? 'Access'
                      : billingManage?.subscription?.cancelled_at_period_end ||
                          billingStatus?.subscription?.cancel_at_period_end
                        ? 'Ends On'
                        : 'Renews On'}
                  </span>
                  <span className="font-mono">
                    {billingStatus?.lifetime ||
                    (billingManage?.subscription?.billing_cycle || billingStatus?.subscription?.billing_cycle) === 'lifetime'
                      ? 'Lifetime (no renewal)'
                      : formatDateShort(
                          billingManage?.subscription?.current_period_end ||
                            billingStatus?.subscription?.current_period_end ||
                            state.profile.subscriptionRenewsAt
                        )}
                  </span>
                </div>
                {!billingStatus?.lifetime &&
                  (billingManage?.subscription?.billing_cycle || billingStatus?.subscription?.billing_cycle) !== 'lifetime' && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {billingManage?.subscription?.cancelled_at_period_end ||
                      billingStatus?.subscription?.cancel_at_period_end ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={billingBusy}
                          onClick={async () => {
                            setBillingBusy(true);
                            try {
                              await reactivateBillingSubscription();
                              const [s, m] = await Promise.all([fetchBillingStatus(), fetchBillingManage()]);
                              setBillingStatus(s);
                              setBillingManage(m);
                              pushToast('Subscription reactivated', 'Auto-renewal has been restored.', 'success');
                            } catch (err) {
                              pushToast(
                                'Reactivation failed',
                                err instanceof Error ? err.message : 'Unable to reactivate.',
                                'error'
                              );
                            } finally {
                              setBillingBusy(false);
                            }
                          }}
                        >
                          Reactivate Subscription
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={billingBusy}
                          onClick={async () => {
                            setBillingBusy(true);
                            try {
                              await cancelBillingSubscription(false);
                              const [s, m] = await Promise.all([fetchBillingStatus(), fetchBillingManage()]);
                              setBillingStatus(s);
                              setBillingManage(m);
                              pushToast(
                                'Cancellation scheduled',
                                'Pro access remains active until the end of your current period.',
                                'neutral'
                              );
                            } catch (err) {
                              pushToast(
                                'Cancellation failed',
                                err instanceof Error ? err.message : 'Unable to cancel.',
                                'error'
                              );
                            } finally {
                              setBillingBusy(false);
                            }
                          }}
                        >
                          Cancel at Period End
                        </Button>
                      )}
                    </div>
                  )}
              </div>
            )}

            {(proSubTab === 'change_plan' || proSubTab === 'plans_promo') && (
              <CheckoutPanel
                initialPlanId={state.profile.billingCycle === 'annual' ? 'pro_annual' : 'pro_monthly'}
              />
            )}
          </Card>
        )}

        {/* 4. THEME & APPEARANCE */}
        {tab === 'appearance' && (
          <>
          <Card className="p-5 sm:p-6 space-y-6">
            <div>
              <h2 className="text-base font-semibold">Theme & Appearance</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Choose color mode and table/card density across PocketFi.
              </p>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Mode</div>
              <div className="grid grid-cols-3 gap-3">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTheme(m)}
                    className={`p-3 rounded-xl border text-sm font-medium capitalize cursor-pointer ${
                      state.theme === m
                        ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                        : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Density</div>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { id: 'cozy', label: 'Cozy Fit', desc: 'Balanced breathing room for daily scanning' },
                    { id: 'compact', label: 'Compact Fit', desc: 'Higher row density for ledger reviews' },
                  ] as { id: DensityMode; label: string; desc: string }[]
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDensity(d.id)}
                    className={`p-4 rounded-xl border text-left cursor-pointer ${
                      state.density === d.id
                        ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <div className="text-sm font-semibold">{d.label}</div>
                    <div className="text-xs text-zinc-500 mt-0.5">{d.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          </Card>
          <div className="mt-4">
            <PwaInstallCard pushToast={pushToast} />
          </div>
          </>
        )}

        {/* 5. RECURRING ENTRIES (with Sub-Category) */}
        {tab === 'recurring' && (
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Recurring Entries</h2>
              <Button size="sm" onClick={() => setRecModal({ type: 'expense', frequency: 'monthly', active: true, nextDate: todayISO() })}>
                <Plus className="h-3.5 w-3.5" />
                Add Recurring
              </Button>
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {state.recurring.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <div className="text-sm font-medium text-zinc-800 dark:text-zinc-200">No recurring entries yet</div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    Add monthly rent, SIPs, EMIs, or salary to keep cashflow forecasts accurate.
                  </p>
                </div>
              ) : (
                state.recurring.map((r) => (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{r.name}</div>
                    <div className="text-xs text-zinc-500 truncate">
                      {r.category}
                      {r.subCategory ? ` → ${r.subCategory}` : ''} · {r.frequency} · Next {formatDateShort(r.nextDate)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`font-mono tabular-nums text-sm font-medium ${r.type === 'income' ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
                      {formatINR(r.type === 'expense' ? -r.amount : r.amount, { showPlus: r.type === 'income' })}
                    </span>
                    <button type="button" onClick={() => setRecModal(r)} className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer">
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteRecurring(r.id);
                        pushToast('Recurring removed', r.name, 'neutral');
                      }}
                      className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
              )}
            </div>
          </Card>
        )}

        {/* 6. CATEGORIES (with Nested Sub-Category Add/Edit/Delete) */}
        {tab === 'categories' && (
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Categories & Sub-Categories</h2>
                  <p className="text-xs text-zinc-500">Expand any parent category to add, rename, or remove sub-categories.</p>
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    setCatModal({
                      kind: catKindFilter === 'all' ? 'expense' : catKindFilter,
                      bucket: 'wants',
                      subCategories: [],
                    })
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Category
                </Button>
              </div>
              <SegmentedTabs<'expense' | 'income' | 'investment' | 'all'>
                tabs={[
                  { value: 'expense', label: 'Expense', count: state.categories.filter((c) => c.kind === 'expense').length },
                  { value: 'income', label: 'Income', count: state.categories.filter((c) => c.kind === 'income').length },
                  { value: 'investment', label: 'Investment', count: state.categories.filter((c) => c.kind === 'investment').length },
                  { value: 'all', label: 'All', count: state.categories.length },
                ]}
                value={catKindFilter}
                onChange={setCatKindFilter}
              />
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {state.categories
                .filter((c) => catKindFilter === 'all' || c.kind === catKindFilter)
                .map((c) => {
                const isOpen = Boolean(expandedCats[c.id]);
                return (
                  <div key={c.id}>
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedCats((prev) => ({ ...prev, [c.id]: !prev[c.id] }))}
                        className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        <span className="text-zinc-400 shrink-0">
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{c.name}</div>
                          <div className="text-xs text-zinc-500 capitalize">
                            {c.kind}
                            {c.bucket ? ` · ${c.bucket}` : ''} · {c.subCategories.length} {c.subCategories.length === 1 ? 'sub-category' : 'sub-categories'}
                          </div>
                        </div>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => setCatModal(c)} className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer">
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {!c.isDefault && (
                          <button
                            type="button"
                            onClick={() => {
                              deleteCategory(c.id);
                              pushToast('Category removed', c.name, 'neutral');
                            }}
                            className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="bg-zinc-50/70 dark:bg-zinc-950/60 border-t border-zinc-100 dark:border-zinc-800/80 pl-11 pr-5 py-3 space-y-2">
                        {c.subCategories.length === 0 ? (
                          <div className="text-xs text-zinc-500">No sub-categories yet.</div>
                        ) : (
                          <div className="divide-y divide-zinc-200/60 dark:divide-zinc-800/70">
                            {c.subCategories.map((sub, idx) => {
                              const isEditingThis = editingSub?.catId === c.id && editingSub.index === idx;
                              return (
                                <div key={`${sub}_${idx}`} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                                  {isEditingThis ? (
                                    <div className="flex items-center gap-2 flex-1">
                                      <Input
                                        value={editingSub.value}
                                        onChange={(e) => setEditingSub({ ...editingSub, value: e.target.value })}
                                        className="py-1 text-xs"
                                      />
                                      <Button size="sm" onClick={() => handleSaveEditedSub(c)}>
                                        Save
                                      </Button>
                                      <Button size="sm" variant="ghost" onClick={() => setEditingSub(null)}>
                                        Cancel
                                      </Button>
                                    </div>
                                  ) : (
                                    <>
                                      <span className="text-zinc-700 dark:text-zinc-300 truncate">{sub}</span>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          aria-label={`Edit ${sub}`}
                                          onClick={() => setEditingSub({ catId: c.id, index: idx, value: sub })}
                                          className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                                        >
                                          <Edit3 className="h-3 w-3" />
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Delete ${sub}`}
                                          onClick={() => handleDeleteSub(c, idx)}
                                          className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center gap-2 pt-2">
                          <Input
                            placeholder={`Add sub-category under ${c.name}...`}
                            value={inlineSubDraft[c.id] ?? ''}
                            onChange={(e) =>
                              setInlineSubDraft((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddInlineSub(c);
                              }
                            }}
                            className="py-1.5 text-xs"
                          />
                          <Button variant="secondary" size="sm" onClick={() => handleAddInlineSub(c)}>
                            <Plus className="h-3 w-3" />
                            Add
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* 7. EXEMPT RULES */}
        {tab === 'exempt' && (
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Exempt Rules</h2>
              <Button size="sm" onClick={() => setRuleModal({ matchField: 'merchant', action: 'exclude_reports', active: true })}>
                <Plus className="h-3.5 w-3.5" />
                Add Rule
              </Button>
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {state.exemptRules.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <div className="text-sm font-medium text-zinc-800 dark:text-zinc-200">No exempt rules yet</div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    Exclude self-transfers, reimbursements, or card bill payments from spending reports.
                  </p>
                </div>
              ) : (
                state.exemptRules.map((r) => (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{r.name}</div>
                    <div className="text-xs text-zinc-500">
                      If <span className="font-mono">{r.matchField}</span> contains{' '}
                      <span className="font-mono">"{r.pattern}"</span> · {r.action.replace('_', ' ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setRuleModal(r)} className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer">
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteExemptRule(r.id);
                        pushToast('Rule deleted', r.name, 'neutral');
                      }}
                      className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
              )}
            </div>
          </Card>
        )}

        {/* 8. INTEGRATIONS / MCP API KEYS */}
        {tab === 'integrations' && (
          <div className="space-y-4">
            <IntegrationsMcpCard pushToast={pushToast} />
            <IntegrationsPanel pushToast={pushToast} />
          </div>
        )}
      </div>

      {/* Confirm dialogs */}
      <ConfirmDialog
        open={confirmReset}
        title="Reset demo data"
        message="Restore default PocketFi accounts, transactions, budgets, goals, and holdings?"
        confirmLabel="Reset Data"
        onCancel={() => setConfirmReset(false)}
        onConfirm={resetDemoData}
      />
      <ConfirmDialog
        open={confirmErase}
        title="Erase all local financial data"
        message="This clears all saved financial records from your browser's localStorage. You can always restore demo data later."
        confirmLabel="Erase Records"
        onCancel={() => setConfirmErase(false)}
        onConfirm={eraseAllUserData}
      />

      <Modal
        open={resetDataModalOpen}
        title="Reset Financial Data"
        onClose={() => setResetDataModalOpen(false)}
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (resetConfirmText.trim() !== 'RESET') {
              pushToast('Confirmation required', 'Please type RESET exactly to proceed.', 'error');
              return;
            }
            setResettingData(true);
            try {
              const isPin = /^\d{4}$/.test(resetSecret.trim());
              await apiRequest('/privacy/reset-data', {
                method: 'POST',
                body: {
                  confirmation: 'RESET',
                  password: !isPin && resetSecret ? resetSecret : undefined,
                  pin: isPin ? resetSecret.trim() : undefined,
                },
              });
              setResetDataModalOpen(false);
              pushToast('Financial data reset', 'Your account, subscription, and preferences are preserved.', 'success');
            } catch (err) {
              pushToast('Reset failed', err instanceof Error ? err.message : 'Unable to reset financial data.', 'error');
            } finally {
              setResettingData(false);
            }
          }}
        >
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            This clears all accounts, transactions, holdings, liabilities, budgets, goals, and imports.
            Your login, Pro subscription, and preferences will remain intact.
          </p>
          <Field label='Type "RESET" to confirm'>
            <Input
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="RESET"
              required
            />
          </Field>
          <Field label="Current Password or 4-Digit PIN (if configured)">
            <Input
              type="password"
              value={resetSecret}
              onChange={(e) => setResetSecret(e.target.value)}
              placeholder="Enter password or 4-digit PIN"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetDataModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={resettingData || resetConfirmText.trim() !== 'RESET'}>
              {resettingData ? 'Resetting...' : 'Reset Financial Data'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Recurring Modal */}
      <RecurringModal
        initial={recModal}
        onClose={() => setRecModal(null)}
        onSave={(r) => {
          upsertRecurring(r);
          pushToast('Recurring saved', r.name, 'success');
          setRecModal(null);
        }}
      />

      {/* Category Modal */}
      <CategoryModal
        initial={catModal}
        onClose={() => setCatModal(null)}
        onSave={(c) => {
          upsertCategory(c);
          pushToast('Category saved', c.name, 'success');
          setCatModal(null);
        }}
      />

      {/* Exempt Rule Modal */}
      <ExemptRuleModal
        initial={ruleModal}
        onClose={() => setRuleModal(null)}
        onSave={(r) => {
          upsertExemptRule(r);
          pushToast('Rule saved', r.name, 'success');
          setRuleModal(null);
        }}
      />
    </div>
  );
}

function RecurringModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<RecurringEntry> | null;
  onClose: () => void;
  onSave: (r: RecurringEntry) => void;
}) {
  const { state } = usePocketFi();
  const [name, setName] = useState('');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Housing');
  const [subCategory, setSubCategory] = useState('Utilities');
  const [freq, setFreq] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [nextDate, setNextDate] = useState('2027-01-01');

  const categoryOptions = useMemo(
    () => state.categories.filter((c) => (type === 'income' ? c.kind === 'income' : c.kind === 'expense')),
    [state.categories, type]
  );

  const subOptions = useMemo(
    () => state.categories.find((c) => c.name === category)?.subCategories ?? [],
    [state.categories, category]
  );

  useEffect(() => {
    if (!initial) return;
    const t = initial.type ?? 'expense';
    setName(initial.name ?? '');
    setType(t);
    setAmount(initial.amount ? String(initial.amount) : '');
    const defaultCat = initial.category ?? (t === 'income' ? 'Income' : 'Housing');
    setCategory(defaultCat);
    const subs = state.categories.find((c) => c.name === defaultCat)?.subCategories ?? [];
    setSubCategory(initial.subCategory ?? subs[0] ?? '');
    setFreq(initial.frequency ?? 'monthly');
    setNextDate(initial.nextDate ?? '2027-01-01');
  }, [initial, state.categories]);

  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={initial?.id ? 'Edit Recurring Entry' : 'Add Recurring Entry'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave({
            id: initial?.id ?? `rec_${Date.now()}`,
            name: name.trim(),
            type,
            amount: Math.max(0, Number(amount) || 0),
            category,
            subCategory: subCategory || undefined,
            accountId: initial?.accountId ?? state.accounts[0]?.id ?? 'acc_hdfc',
            frequency: freq,
            nextDate,
            active: true,
          });
        }}
      >
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select
              value={type}
              onChange={(e) => {
                const nt = e.target.value as 'income' | 'expense';
                setType(nt);
                const firstCat = state.categories.find((c) => (nt === 'income' ? c.kind === 'income' : c.kind === 'expense'));
                if (firstCat) {
                  setCategory(firstCat.name);
                  setSubCategory(firstCat.subCategories[0] ?? '');
                }
              }}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </Select>
          </Field>
          <Field label="Amount (₹)">
            <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select
              value={category}
              onChange={(e) => {
                const nc = e.target.value;
                setCategory(nc);
                const subs = state.categories.find((c) => c.name === nc)?.subCategories ?? [];
                setSubCategory(subs[0] ?? '');
              }}
            >
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Sub-Category">
            <Select
              value={subCategory}
              onChange={(e) => setSubCategory(e.target.value)}
              disabled={subOptions.length === 0}
            >
              {subOptions.length === 0 ? (
                <option value="">None</option>
              ) : (
                subOptions.map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))
              )}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Frequency">
            <Select value={freq} onChange={(e) => setFreq(e.target.value as 'monthly' | 'quarterly' | 'yearly')}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </Select>
          </Field>
          <Field label="Next Due Date">
            <Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function CategoryModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<CategoryDef> | null;
  onClose: () => void;
  onSave: (c: CategoryDef) => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'income' | 'expense' | 'investment'>('expense');
  const [bucket, setBucket] = useState<BudgetBucket>('wants');
  const [subsText, setSubsText] = useState('');

  useEffect(() => {
    if (!initial) return;
    setName(initial.name ?? '');
    setKind(initial.kind ?? 'expense');
    setBucket(initial.bucket ?? 'wants');
    setSubsText((initial.subCategories ?? []).join(', '));
  }, [initial]);

  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={initial?.id ? 'Edit Category' : 'Add Category'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const parsedSubs = Array.from(
            new Set(
              subsText
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            )
          );
          onSave({
            id: initial?.id ?? `cat_${Date.now()}`,
            name: name.trim(),
            kind,
            bucket: kind === 'income' ? undefined : bucket,
            subCategories: parsedSubs,
            isDefault: initial?.isDefault,
          });
        }}
      >
        <Field label="Category Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pets & Care" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind">
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'income' | 'expense' | 'investment')}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="investment">Investment</option>
            </Select>
          </Field>
          {kind !== 'income' && (
            <Field label="Bucket">
              <Select value={bucket} onChange={(e) => setBucket(e.target.value as BudgetBucket)}>
                <option value="needs">Needs</option>
                <option value="wants">Wants</option>
                <option value="savings">Savings</option>
              </Select>
            </Field>
          )}
        </div>
        <Field label="Sub-Categories (comma-separated)" hint="Example: Vet, Food, Grooming">
          <Input
            value={subsText}
            onChange={(e) => setSubsText(e.target.value)}
            placeholder="Sub-category 1, Sub-category 2"
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function ExemptRuleModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<ExemptRule> | null;
  onClose: () => void;
  onSave: (r: ExemptRule) => void;
}) {
  const [name, setName] = useState('');
  const [pattern, setPattern] = useState('');
  const [matchField, setMatchField] = useState<'merchant' | 'notes' | 'category'>('merchant');
  const [action, setAction] = useState<'exclude_budget' | 'exclude_reports' | 'ignore_import'>('exclude_reports');

  useEffect(() => {
    if (!initial) return;
    setName(initial.name ?? '');
    setPattern(initial.pattern ?? '');
    setMatchField(initial.matchField ?? 'merchant');
    setAction(initial.action ?? 'exclude_reports');
  }, [initial]);

  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={initial?.id ? 'Edit Exempt Rule' : 'Add Exempt Rule'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !pattern.trim()) return;
          onSave({
            id: initial?.id ?? `ex_${Date.now()}`,
            name: name.trim(),
            pattern: pattern.trim(),
            matchField,
            action,
            active: true,
          });
        }}
      >
        <Field label="Rule Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Match Field">
            <Select value={matchField} onChange={(e) => setMatchField(e.target.value as 'merchant' | 'notes' | 'category')}>
              <option value="merchant">Merchant</option>
              <option value="notes">Notes</option>
              <option value="category">Category</option>
            </Select>
          </Field>
          <Field label="Action">
            <Select value={action} onChange={(e) => setAction(e.target.value as ExemptRule['action'])}>
              <option value="exclude_reports">Exclude from reports</option>
              <option value="exclude_budget">Exclude from budgets</option>
              <option value="ignore_import">Ignore during import</option>
            </Select>
          </Field>
        </div>
        <Field label="Contains Pattern">
          <Input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. Reimbursable" required />
        </Field>
        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

interface McpApiKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string;
  rate_limit_per_min: number;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string | null;
}

interface McpApiKeyCreated extends McpApiKeyItem {
  api_key: string;
}

function IntegrationsPanel({
  pushToast,
}: {
  pushToast: (title: string, message?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [keys, setKeys] = useState<McpApiKeyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [newKey, setNewKey] = useState<McpApiKeyCreated | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadKeys = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<McpApiKeyItem[]>('/integrations/api-keys');
      setKeys(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load MCP API keys.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadKeys();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyName.trim();
    if (!trimmed) return;
    setCreating(true);
    setError(null);
    try {
      const created = await apiRequest<McpApiKeyCreated>('/integrations/api-keys', {
        method: 'POST',
        body: { name: trimmed, rate_limit_per_min: 60 },
      });
      setNewKey(created);
      setKeyName('');
      pushToast('MCP key created', 'Copy it now — it will not be shown again.', 'success');
      await loadKeys();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create API key.';
      setError(msg);
      pushToast('Could not create key', msg, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string, name: string) => {
    try {
      await apiRequest(`/integrations/api-keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      pushToast('API key revoked', name, 'neutral');
      await loadKeys();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to revoke API key.';
      pushToast('Revocation failed', msg, 'error');
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      pushToast('Copied to clipboard', label, 'success');
    } catch {
      pushToast('Copy failed', 'Please copy the text manually.', 'error');
    }
  };

  const endpointUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/mcp` : 'https://pocketfi.in/api/mcp';

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold">MCP API Keys (Read-Only)</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Connect Claude Desktop, Cursor, or any MCP client to your PocketFi financial data over JSON-RPC 2.0.
              Keys are strictly read-only, stored as SHA-256 hashes, rate-limited, and revocable at any time.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2">
          <Input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="Key name (e.g. Claude Desktop)"
            aria-label="MCP API key name"
            maxLength={120}
            className="flex-1"
            required
          />
          <Button type="submit" disabled={creating || !keyName.trim()}>
            <Plus className="h-3.5 w-3.5" />
            {creating ? 'Creating…' : 'Create Key'}
          </Button>
        </form>

        {newKey && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 space-y-2">
            <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              Copy your new API key now — it will never be shown again.
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 rounded bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800 text-xs font-mono break-all">
                {newKey.api_key}
              </code>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void copyText(newKey.api_key, 'MCP API key')}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-400">
            {error}
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Active & Revoked Keys</h3>
          <span className="text-xs text-zinc-500">{keys.length} total</span>
        </div>
        {loading ? (
          <div className="px-5 py-6 text-xs text-zinc-500">Loading keys…</div>
        ) : keys.length === 0 ? (
          <div className="px-5 py-6 text-xs text-zinc-500">No MCP API keys yet. Create one above to get started.</div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {keys.map((k) => {
              const revoked = Boolean(k.revoked_at);
              return (
                <div key={k.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{k.name}</span>
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                        {k.key_prefix}…
                      </span>
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                        {k.scopes}
                      </span>
                      <span
                        className={`text-[11px] px-1.5 py-0.5 rounded ${
                          revoked
                            ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {revoked ? 'Revoked' : 'Active'}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      Limit: {k.rate_limit_per_min}/min
                      {k.last_used_at ? ` · Last used: ${formatDateShort(k.last_used_at)}` : ' · Never used'}
                    </div>
                  </div>
                  {!revoked && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleRevoke(k.id, k.name)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Endpoint Instructions</h3>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void copyText(endpointUrl, 'MCP endpoint URL')}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy URL
          </Button>
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Send JSON-RPC 2.0 requests (<code className="font-mono">initialize</code>,{' '}
          <code className="font-mono">tools/list</code>, <code className="font-mono">tools/call</code>) to{' '}
          <code className="font-mono">/api/mcp</code> with <code className="font-mono">Authorization: Bearer pf_...</code>.
        </p>
        <pre className="p-3 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto">{`curl -X POST ${endpointUrl} \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer pf_YOUR_KEY" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`}</pre>
      </Card>
    </div>
  );
}
