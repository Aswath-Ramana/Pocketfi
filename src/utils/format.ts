/**
 * Indian Rupee formatting utilities enforcing:
 * - Indian grouping (₹12,45,000)
 * - Negative sign before ₹ (-₹12,450)
 * - Never rendering -₹0
 * - Em-dash (—) for missing/NaN values
 */

const inrFullFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

const inrDecimalFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || Number.isNaN(value) || !Number.isFinite(value);
}

function cleanZero(value: number, precision = 0): number {
  const threshold = precision === 0 ? 0.5 : Math.pow(10, -precision) / 2;
  return Math.abs(value) < threshold ? 0 : value;
}

export function formatINR(
  value: number | null | undefined,
  options?: { showDecimals?: boolean; showPlus?: boolean; masked?: boolean }
): string {
  if (isMissing(value)) return '—';
  if (options?.masked) return '₹ ••••••';

  const precision = options?.showDecimals ? 2 : 0;
  const cleaned = cleanZero(value, precision);
  const abs = Math.abs(cleaned);
  const formatted = options?.showDecimals
    ? inrDecimalFormatter.format(abs)
    : inrFullFormatter.format(Math.round(abs));

  if (cleaned < 0) return `-₹${formatted}`;
  if (cleaned > 0 && options?.showPlus) return `+₹${formatted}`;
  return `₹${formatted}`;
}

export function formatINRCompact(
  value: number | null | undefined,
  options?: { showPlus?: boolean; masked?: boolean }
): string {
  if (isMissing(value)) return '—';
  if (options?.masked) return '₹ ••••';

  const cleaned = cleanZero(value, 0);
  const abs = Math.abs(cleaned);
  const sign = cleaned < 0 ? '-' : cleaned > 0 && options?.showPlus ? '+' : '';

  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(2)} Cr`;
  }
  if (abs >= 1_00_000) {
    const val = abs / 1_00_000;
    return `${sign}₹${val >= 10 ? val.toFixed(1) : val.toFixed(2)} L`;
  }
  if (abs >= 1_000) {
    const val = abs / 1_000;
    return `${sign}₹${val >= 100 ? Math.round(val) : val.toFixed(1)}K`;
  }
  return `${sign}₹${inrFullFormatter.format(Math.round(abs))}`;
}

export function formatPercent(
  value: number | null | undefined,
  options?: { digits?: number; showPlus?: boolean }
): string {
  if (isMissing(value)) return '—';
  const digits = options?.digits ?? 1;
  const cleaned = cleanZero(value, digits);
  const sign = cleaned < 0 ? '-' : cleaned > 0 && options?.showPlus ? '+' : '';
  return `${sign}${Math.abs(cleaned).toFixed(digits)}%`;
}

export function formatDateShort(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatMonthShort(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  return todayISO().slice(0, 7);
}

export function buildMonthRange(fromYm: string, toYm: string): string[] {
  const result: string[] = [];
  if (!fromYm || !toYm || fromYm > toYm) return result;
  let [y, m] = fromYm.split('-').map(Number);
  const [ey, em] = toYm.split('-').map(Number);
  if (!y || !m || !ey || !em) return result;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 240) {
    result.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return result;
}

export function shiftMonthKey(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, (m - 1) + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
}

export function daysUntil(dateStr: string): number {
  const target = new Date(`${dateStr}T00:00:00`).getTime();
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const now = d.getTime();
  return Math.max(0, Math.round((target - now) / (1000 * 60 * 60 * 24)));
}

export function monthsUntil(dateStr: string): number {
  return Math.max(1, Math.round(daysUntil(dateStr) / 30.44));
}

export const ASSET_CATEGORY_LABELS: Record<string, string> = {
  equity: 'Direct Equity',
  mutual_fund: 'Mutual Funds',
  debt: 'Debt & Bonds',
  fd: 'Fixed Deposits',
  gold: 'Gold & ETFs',
  sgb: 'Sovereign Gold Bonds',
  epf_ppf: 'EPF / PPF / NPS',
  ssy: 'Sukanya Samriddhi (SSY)',
  real_estate: 'Real Estate',
  crypto: 'Crypto',
  cash: 'Cash & Liquid',
};

export function formatDateTimeShort(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  if (!dateStr.includes('T')) {
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const LIABILITY_TYPE_LABELS: Record<string, string> = {
  home_loan: 'Home Loan',
  car_loan: 'Car Loan',
  personal_loan: 'Personal Loan',
  credit_card: 'Credit Card',
  education_loan: 'Education Loan',
  other: 'Other',
};

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  bank: 'Bank Account',
  wallet: 'UPI / Wallet',
  credit_card: 'Credit Card',
  investment: 'Demat / MF',
};

export function formatPlanLabel(tier?: string | null, status?: string | null): string {
  const normalized = (tier ?? 'free').trim().toLowerCase().replace(/_/g, ' ');
  let base = 'Free';
  if (normalized.includes('lifetime') || normalized.includes('founder')) {
    base = 'Pro Lifetime';
  } else if (normalized.includes('annual')) {
    base = 'Pro Annual';
  } else if (normalized.includes('monthly')) {
    base = 'Pro Monthly';
  } else if (normalized.includes('pro') || normalized.includes('wealth')) {
    base = 'Pro';
  } else if (normalized.includes('trial')) {
    base = 'Pro Trial';
  }
  const st = (status ?? '').trim().toLowerCase();
  return st && st !== 'active' && st !== 'none' ? `${base} · ${st}` : base;
}
