export type AdminTab =
  | 'overview'
  | 'users'
  | 'ai'
  | 'spendings'
  | 'promos'
  | 'payments'
  | 'support'
  | 'system';

export const ADMIN_TABS: { value: AdminTab; label: string }[] = [
  { value: 'overview', label: 'Exec Overview' },
  { value: 'users', label: 'Users & Activity' },
  { value: 'ai', label: 'AI & Tokens' },
  { value: 'spendings', label: 'Org Spendings' },
  { value: 'promos', label: 'Promos & Pricing' },
  { value: 'payments', label: 'Payments & GST' },
  { value: 'support', label: 'Support Inbox' },
  { value: 'system', label: 'Health & Audit' },
];

export interface AdminBillingUser {
  user_id: string;
  email: string;
  name?: string;
  plan_id?: string;
  plan_label?: string;
  plan_tier?: string;
  billing_cycle?: string | null;
  status?: string;
  founder_member?: boolean;
  beta_flags?: Record<string, boolean>;
  created_at?: string | null;
  last_active_at?: string | null;
  current_period_end?: string | null;
  total_paid_inr?: number;
}

export interface AdminPaymentRow {
  id?: string;
  provider_txn_id?: string;
  razorpay_payment_id?: string | null;
  user_id?: string;
  user_name?: string;
  user_email?: string;
  plan_id?: string;
  amount_inr?: number;
  status?: string;
  provider?: string;
  paid_at?: string | null;
  created_at?: string | null;
}

export interface AdminPricingConfig {
  pro_monthly_inr?: number;
  pro_annual_inr?: number;
  pro_lifetime_inr?: number;
  founder_seat_cap?: number;
  founder_seats_claimed?: number;
  trial_days?: number;
}

export interface AdminPricingOverride {
  user_id: string;
  email?: string;
  pro_monthly_inr?: number | null;
  pro_annual_inr?: number | null;
  pro_lifetime_inr?: number | null;
  note?: string | null;
}

export function normalizePlanLabel(raw?: string | null, tier?: string | null, cycle?: string | null): string {
  const p = (raw || '').toLowerCase();
  const c = (cycle || '').toLowerCase();
  const t = (tier || '').toLowerCase();
  if (p === 'pro_lifetime' || p === 'founder_lifetime' || c === 'lifetime') return 'Pro Lifetime';
  if (p === 'pro_annual' || p === 'wealth_annual' || p === 'founder_annual' || c === 'annual') return 'Pro Annual';
  if (p === 'pro_monthly' || p === 'wealth_monthly' || c === 'monthly') return 'Pro Monthly';
  if (t === 'pro' || t === 'wealth') return 'Pro Monthly';
  return 'Free';
}

export function normalizePlanBadgeClass(label: string): string {
  if (label === 'Pro Lifetime') {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300';
  }
  if (label === 'Pro Annual' || label === 'Pro Monthly') {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
  }
  return 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300';
}
