import React, { useMemo, useState } from 'react';
import {
  Activity,
  RotateCcw,
  Search,
  Sliders,
  UserCog,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatDateShort, formatINR } from '../../utils/format';
import { Button, Card, EmptyState, Input } from '../ui';
import { AdminBillingUser, normalizePlanBadgeClass, normalizePlanLabel } from './types';

interface UserActivityDetail {
  user_id: string;
  name: string;
  email: string;
  status: string;
  plan_label: string;
  founder_member: boolean;
  onboarding_completed: boolean;
  created_at?: string | null;
  last_active_at?: string | null;
  counts: {
    accounts: number;
    transactions: number;
    budgets: number;
    goals: number;
    ai_calls: number;
    ai_tokens: number;
    arthur_quota_used_month: number;
  };
  beta_flags: Record<string, boolean>;
}

const BETA_FLAG_KEYS = [
  { key: 'arthur_v2', label: 'Arthur AI v2' },
  { key: 'mcp_beta', label: 'MCP Access Beta' },
  { key: 'advanced_tax', label: 'Advanced Tax View' },
];

export function UsersTab({
  users,
  onSelectPlan,
  onSelectPrice,
  onSelectReset,
  onRefresh,
  pushToast,
}: {
  users: AdminBillingUser[];
  onSelectPlan: (u: AdminBillingUser) => void;
  onSelectPrice: (u: AdminBillingUser) => void;
  onSelectReset: (u: AdminBillingUser) => void;
  onRefresh: () => Promise<void>;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'free' | 'pro_monthly' | 'pro_annual' | 'pro_lifetime'>('all');
  const [drawerUser, setDrawerUser] = useState<AdminBillingUser | null>(null);
  const [activity, setActivity] = useState<UserActivityDetail | null>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !(u.name || '').toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) {
        return false;
      }
      const label = normalizePlanLabel(u.plan_id, u.plan_tier, u.billing_cycle);
      if (filter === 'free') return label === 'Free';
      if (filter === 'pro_monthly') return label === 'Pro Monthly';
      if (filter === 'pro_annual') return label === 'Pro Annual';
      if (filter === 'pro_lifetime') return label === 'Pro Lifetime';
      return true;
    });
  }, [users, search, filter]);

  const openDrawer = async (u: AdminBillingUser) => {
    setDrawerUser(u);
    setLoadingActivity(true);
    setActivity(null);
    try {
      const res = await apiRequest<UserActivityDetail>(`/admin/users/${encodeURIComponent(u.user_id)}/activity`);
      setActivity(res);
    } catch (err) {
      pushToast('Failed to load activity', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoadingActivity(false);
    }
  };

  const toggleFlag = async (flagKey: string) => {
    if (!activity) return;
    const nextFlags = { ...(activity.beta_flags || {}), [flagKey]: !activity.beta_flags?.[flagKey] };
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(activity.user_id)}/flags`, {
        method: 'PATCH',
        body: { beta_flags: nextFlags },
      });
      setActivity({ ...activity, beta_flags: nextFlags });
      pushToast('Beta flag updated', `${flagKey} is now ${nextFlags[flagKey] ? 'enabled' : 'disabled'}.`, 'success');
    } catch (err) {
      pushToast('Flag update failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const resetQuota = async () => {
    if (!activity) return;
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(activity.user_id)}/reset-ai-quota`, {
        method: 'POST',
      });
      setActivity({
        ...activity,
        counts: { ...activity.counts, arthur_quota_used_month: 0 },
      });
      pushToast('AI quota reset', `Monthly Arthur AI quota reset for ${activity.email}.`, 'success');
    } catch (err) {
      pushToast('Quota reset failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const toggleSuspend = async () => {
    if (!activity) return;
    const nextStatus = activity.status === 'suspended' ? 'active' : 'suspended';
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(activity.user_id)}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setActivity({ ...activity, status: nextStatus });
      pushToast('User status updated', `${activity.email} is now ${nextStatus}.`, 'success');
      await onRefresh();
    } catch (err) {
      pushToast('Status update failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users by name or email..."
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['free', 'Free'],
                ['pro_monthly', 'Pro Monthly'],
                ['pro_annual', 'Pro Annual'],
                ['pro_lifetime', 'Pro Lifetime'],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                size="sm"
                variant={filter === val ? 'primary' : 'secondary'}
                onClick={() => setFilter(val)}
              >
                {label}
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
                  <th className="py-2 pr-4">Paid</th>
                  <th className="py-2 pr-4">Renews / Ends</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {filteredUsers.map((u) => {
                  const planLabel = normalizePlanLabel(u.plan_id, u.plan_tier, u.billing_cycle);
                  return (
                    <tr key={u.user_id} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-4">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{u.name || u.email}</div>
                        <div className="text-xs text-zinc-500">{u.email}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${normalizePlanBadgeClass(planLabel)}`}>
                          {planLabel}
                        </span>
                      </td>
                      <td className="py-3 pr-4 capitalize">
                        <span className={u.status === 'suspended' ? 'text-rose-600 font-medium' : 'text-zinc-600 dark:text-zinc-300'}>
                          {u.status || 'active'}
                        </span>
                      </td>
                      <td className="py-3 pr-4 tabular-nums font-mono text-xs">
                        {formatINR(Number(u.total_paid_inr ?? 0))}
                      </td>
                      <td className="py-3 pr-4 tabular-nums font-mono text-xs text-zinc-500">
                        {planLabel === 'Pro Lifetime'
                          ? 'Lifetime'
                          : u.current_period_end
                            ? formatDateShort(u.current_period_end)
                            : '—'}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex gap-1.5 flex-wrap justify-end">
                          <Button
                            size="sm"
                            variant="secondary"
                            title="View aggregate activity & beta flags"
                            onClick={() => openDrawer(u)}
                          >
                            <Activity className="h-3.5 w-3.5" />
                            Activity
                          </Button>
                          <Button size="sm" variant="secondary" title="Update user plan" onClick={() => onSelectPlan(u)}>
                            <UserCog className="h-3.5 w-3.5" />
                            Plan
                          </Button>
                          <Button size="sm" variant="secondary" title="Custom pricing override" onClick={() => onSelectPrice(u)}>
                            <Sliders className="h-3.5 w-3.5" />
                            Price
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            title={`Reset all financial data for ${u.email}`}
                            aria-label={`Reset data for ${u.email}`}
                            onClick={() => onSelectReset(u)}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset Data
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Slide-over User Activity Drawer */}
      {drawerUser && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 h-full shadow-2xl border-l border-zinc-200 dark:border-zinc-800 flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold">{drawerUser.name || drawerUser.email}</h3>
                <p className="text-xs text-zinc-500">{drawerUser.email}</p>
              </div>
              <button
                type="button"
                aria-label="Close activity drawer"
                onClick={() => setDrawerUser(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
              {loadingActivity || !activity ? (
                <div className="text-xs text-zinc-500">Loading aggregate activity counts...</div>
              ) : (
                <>
                  <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-xs text-zinc-500">
                    Privacy guard: aggregate counts only. Raw transaction descriptions and balances are never exposed in Admin.
                  </div>

                  <div className="grid grid-cols-2 gap-3 tabular-nums">
                    {[
                      ['Accounts', activity.counts.accounts],
                      ['Transactions', activity.counts.transactions],
                      ['Budgets', activity.counts.budgets],
                      ['Goals', activity.counts.goals],
                      ['AI Calls (All)', activity.counts.ai_calls],
                      ['AI Quota (Mo)', activity.counts.arthur_quota_used_month],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
                        <div className="text-xs text-zinc-500">{label}</div>
                        <div className="text-lg font-semibold mt-0.5">{val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">Beta Feature Flags</div>
                    {BETA_FLAG_KEYS.map((f) => {
                      const on = Boolean(activity.beta_flags?.[f.key]);
                      return (
                        <div key={f.key} className="flex items-center justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                          <span className="text-sm">{f.label}</span>
                          <Button size="sm" variant={on ? 'primary' : 'secondary'} onClick={() => toggleFlag(f.key)}>
                            {on ? 'Enabled' : 'Disabled'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2 pt-2">
                    <Button size="sm" variant="secondary" className="w-full" onClick={resetQuota}>
                      Reset Monthly Arthur AI Quota
                    </Button>
                    <Button
                      size="sm"
                      variant={activity.status === 'suspended' ? 'primary' : 'danger'}
                      className="w-full"
                      onClick={toggleSuspend}
                    >
                      {activity.status === 'suspended' ? 'Reactivate User Account' : 'Suspend User Account'}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
