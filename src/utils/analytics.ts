/**
 * Lightweight zero-PII behavioral analytics helper for Google Tag Manager (GTM-NN3QWJ7Z).
 *
 * Strict privacy invariants:
 * - Never sends rupee amounts, balances, merchant names, account names, emails, or any PII.
 * - Strips all query parameters except `utm_*` on virtual page views.
 * - Safe no-op / local dataLayer buffer outside production hosts.
 */

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
  }
}

export type FunnelEventName =
  | 'signup_completed'
  | 'onboarding_completed'
  | 'financial_data_uploaded'
  | 'arthur_prompt_sent'
  | 'goal_created'
  | 'pro_checkout_started';

const BLOCKED_PARAM_KEYS = /email|name|phone|amount|balance|merchant|account|memo|note|token|secret|key|password|pin/i;

function isProductionHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'pocketfi.in' || host === 'www.pocketfi.in';
}

function getDataLayer(): Record<string, unknown>[] {
  if (typeof window === 'undefined') return [];
  window.dataLayer = window.dataLayer || [];
  return window.dataLayer;
}

/**
 * Normalize a hash/SPA path, retaining only `utm_*` query parameters.
 */
export function normalizeAnalyticsPath(rawPath?: string): string {
  const source = rawPath ?? (typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') || '/' : '/');
  const [pathAndQuery] = source.split('#');
  const [cleanPathRaw, queryRaw] = (pathAndQuery || '/').split('?');
  const cleanPath = cleanPathRaw?.startsWith('/') ? cleanPathRaw : `/${cleanPathRaw || ''}`;

  if (!queryRaw) return cleanPath;
  const params = new URLSearchParams(queryRaw);
  const kept = new URLSearchParams();
  params.forEach((value, key) => {
    if (key.toLowerCase().startsWith('utm_')) {
      kept.set(key, value);
    }
  });
  const qs = kept.toString();
  return qs ? `${cleanPath}?${qs}` : cleanPath;
}

export function trackVirtualPageView(rawPath?: string): void {
  if (typeof window === 'undefined') return;
  const payload = {
    event: 'virtual_page_view',
    page_path: normalizeAnalyticsPath(rawPath),
    page_title: typeof document !== 'undefined' ? document.title : 'PocketFi',
  };
  if (isProductionHost()) {
    getDataLayer().push(payload);
  } else {
    getDataLayer().push({ ...payload, env: 'non_prod' });
  }
}

export function trackEvent(
  event: FunnelEventName,
  params?: Record<string, string | number | boolean>
): void {
  if (typeof window === 'undefined') return;
  const safeParams: Record<string, string | number | boolean> = {};
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (!BLOCKED_PARAM_KEYS.test(key)) {
        safeParams[key] = value;
      }
    });
  }
  const payload: Record<string, unknown> = {
    event,
    ...safeParams,
  };
  if (isProductionHost()) {
    getDataLayer().push(payload);
  } else {
    getDataLayer().push({ ...payload, env: 'non_prod' });
  }
}
