import React, { useEffect, useState } from 'react';
import { Bell, Mail } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { Card, LoadingSkeleton } from '../ui';

interface NotifPrefs {
  remind_bills_due: boolean;
  remind_budget_alerts: boolean;
  remind_deposit_maturity: boolean;
  email_reminders: boolean;
  email_weekly_summary: boolean;
  email_product_updates: boolean;
}

const DEFAULT_PREFS: NotifPrefs = {
  remind_bills_due: true,
  remind_budget_alerts: true,
  remind_deposit_maturity: true,
  email_reminders: true,
  email_weekly_summary: false,
  email_product_updates: true,
};

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b last:border-b-0 border-zinc-100 dark:border-zinc-800">
      <div className="min-w-0">
        <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{label}</div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
          checked ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function NotificationsTab({
  pushToast,
}: {
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiRequest<NotifPrefs>('/settings/notifications')
      .then((res) => {
        if (!cancelled && res) setPrefs({ ...DEFAULT_PREFS, ...res });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (key: keyof NotifPrefs) => {
    const prev = prefs;
    const nextValue = !prefs[key];
    setPrefs({ ...prefs, [key]: nextValue });
    try {
      const updated = await apiRequest<NotifPrefs>('/settings/notifications', {
        method: 'PATCH',
        body: { [key]: nextValue },
      });
      if (updated) setPrefs({ ...DEFAULT_PREFS, ...updated });
    } catch (err) {
      setPrefs(prev);
      pushToast('Save failed', err instanceof Error ? err.message : 'Could not update preference.', 'error');
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <h2 className="text-sm font-semibold flex items-center gap-2 mb-2">
          <Bell className="h-4 w-4 text-emerald-600" />
          Remind me about
        </h2>
        <div>
          <ToggleRow
            label="Bills & EMIs due"
            description="Alerts 3 days and 1 day before a recurring bill or EMI is due."
            checked={prefs.remind_bills_due}
            onToggle={() => toggle('remind_bills_due')}
          />
          <ToggleRow
            label="Budget envelope alerts"
            description="Alerts when a category crosses 80% or 100%, and on the 1st if no budget is set."
            checked={prefs.remind_budget_alerts}
            onToggle={() => toggle('remind_budget_alerts')}
          />
          <ToggleRow
            label="Deposit & bond maturities"
            description="Reminders 7 days before and on the maturity date of FDs, RDs, SGBs, or bonds."
            checked={prefs.remind_deposit_maturity}
            onToggle={() => toggle('remind_deposit_maturity')}
          />
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold flex items-center gap-2 mb-2">
          <Mail className="h-4 w-4 text-emerald-600" />
          Email me
        </h2>
        <div>
          <ToggleRow
            label="Reminders & renewal notices"
            description="Receive email alerts for upcoming bills, maturities, and Pro plan renewals."
            checked={prefs.email_reminders}
            onToggle={() => toggle('email_reminders')}
          />
          <ToggleRow
            label="Weekly wealth summary"
            description="Net Worth, holdings delta, and cashflow digest every Sunday morning (IST)."
            checked={prefs.email_weekly_summary}
            onToggle={() => toggle('email_weekly_summary')}
          />
          <ToggleRow
            label="Product updates"
            description="Occasional release notes and new Indian personal-finance calculators."
            checked={prefs.email_product_updates}
            onToggle={() => toggle('email_product_updates')}
          />
        </div>
      </Card>
    </div>
  );
}
