export const PLAN_SUMMARY = {
  free: {
    name: 'Free',
    price: '₹0',
    monthlyFrom: '₹0',
    tagline: 'Start managing your finances with calm clarity',
  },
  pro: {
    name: 'Pro',
    price: '₹49',
    monthly: '₹49/mo',
    annual: '₹499/yr',
    lifetime: '₹999 once',
    tagline: 'Unlimited planning and 500 Arthur messages a month',
  },
} as const;

export type BillingCycle = 'monthly' | 'annual' | 'lifetime';

export const PRO_BILLING_OPTIONS: {
  id: BillingCycle;
  label: string;
  price: string;
  sublabel: string;
  badge?: string;
}[] = [
  {
    id: 'monthly',
    label: 'Monthly',
    price: '₹49/mo',
    sublabel: 'Billed monthly, cancel anytime',
  },
  {
    id: 'annual',
    label: 'Annual',
    price: '₹499/yr',
    sublabel: '₹41.58/mo · Save 15%',
    badge: 'Best value',
  },
  {
    id: 'lifetime',
    label: 'Lifetime',
    price: '₹999 once',
    sublabel: 'One-time payment, no renewal',
  },
];

type PlanKey = 'free' | 'pro';

export type PlanFeatureRow = {
  label: string;
  free: boolean | string;
  pro: boolean | string;
};

export const PLAN_FEATURE_MATRIX: PlanFeatureRow[] = [
  { label: 'Transaction ledger & categories', free: true, pro: true },
  { label: 'Accounts & net worth', free: 'Up to 10 accounts', pro: 'Unlimited' },
  { label: '50/30/20 budgeting', free: '7 categories, 3 sub-categories each', pro: 'Unlimited' },
  { label: 'Financial goals', free: '2 goals (earn up to 2 more)', pro: 'Unlimited' },
  { label: 'Statement uploads (CSV/XLSX)', free: '5/mo', pro: 'Unlimited' },
  { label: 'Data exports', free: '1/mo', pro: 'Unlimited' },
  { label: 'FIRE calculator', free: true, pro: true },
  { label: 'Monte Carlo FIRE', free: false, pro: true },
  { label: 'Investment allocation planner', free: false, pro: true },
  { label: 'Advanced health score', free: false, pro: true },
  { label: 'Monthly financial review', free: false, pro: true },
  { label: 'Arthur AI messages', free: '10/mo', pro: '500/mo' },
  { label: 'AI scenario planning', free: false, pro: true },
  { label: 'Learning center & daily quests', free: true, pro: true },
];

export function cellLabel(value: boolean | string): string {
  if (value === true) return 'Included';
  if (value === false) return '—';
  return value;
}

export function planColumnClass(plan: PlanKey): string {
  if (plan === 'pro') return 'border-emerald-500/40 bg-emerald-50/30 dark:bg-emerald-950/20';
  return 'border-zinc-200 dark:border-zinc-800';
}
