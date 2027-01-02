import { ArthurMessage, FeedbackEntry, PlanEntitlements, PocketFiState } from '../../types';
import { apiRequest } from './client';
import { fetchBillingPlans, fetchEntitlements, redeemBillingPromo } from '../billing';
import { runRazorpayPlanCheckout } from '../../utils/razorpayCheckout';
import { PLAN_DEFINITIONS } from '../../mocks/marketingData';

export function getEntitlementsForTier(tier: 'free' | 'pro'): PlanEntitlements {
  const def = PLAN_DEFINITIONS.find((p) => p.id === tier) ?? PLAN_DEFINITIONS[0];
  return def.entitlements;
}

export const billingEngagementApi = {
  async listPlans() {
    try {
      return await fetchBillingPlans();
    } catch {
      return [];
    }
  },

  async getEntitlements(tier: 'free' | 'pro' = 'free'): Promise<PlanEntitlements> {
    try {
      const res = await fetchEntitlements();
      const isPaid = res.plan_tier !== 'free';
      const limits = (res.limits ?? {}) as Record<string, number | undefined>;
      return {
        tier: isPaid ? 'pro' : 'free',
        maxSubCategoriesPerBudget: isPaid ? 20 : 3,
        maxBudgetCategories: Number(limits.budgets ?? (isPaid ? 999 : 7)),
        arthurMonthlyLimit: Number(limits.arthur_messages_per_month ?? (isPaid ? 500 : 10)),
        maxMonteCarloPaths: isPaid ? 1500 : 250,
        maxMonthlyImports: Number(limits.statement_uploads_per_month ?? (isPaid ? 999 : 5)),
      };
    } catch {
      return getEntitlementsForTier(tier);
    }
  },

  async validatePromoCode(code: string): Promise<{ valid: boolean; discountPct: number; label: string }> {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      return { valid: false, discountPct: 0, label: 'Enter a promo code.' };
    }
    try {
      const res = await redeemBillingPromo(trimmed);
      return {
        valid: res.status === 'ok' || res.status === 'success' || Boolean(res.message),
        discountPct: 100,
        label: res.message || `Promo ${trimmed} redeemed.`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid or expired promo code.';
      return { valid: false, discountPct: 0, label: message };
    }
  },

  async startCheckout(payload: {
    planId: string;
    name?: string;
    email?: string;
  }) {
    return runRazorpayPlanCheckout(payload.planId, {
      name: payload.name,
      email: payload.email,
    });
  },

  async sendArthurPrompt(
    prompt: string,
    _state?: PocketFiState,
    tone?: 'analyst' | 'coach'
  ): Promise<{
    message: ArthurMessage;
    usage?: { used?: number; limit?: number };
  }> {
    const res = await apiRequest<{
      reply?: string;
      response?: string;
      message?: string;
      summary?: string;
      highlights?: ArthurMessage['highlights'];
      proposals?: ArthurMessage['proposals'];
      usage?: { used?: number; count?: number; limit?: number };
      grounding?: { grounded?: boolean };
      model_routing?: { route_tier?: string };
      id?: string;
      timestamp?: string;
    }>('/ai/arthur-chat', {
      method: 'POST',
      body: { prompt, user_message: prompt, ...(tone ? { tone } : {}) },
    });
    const content =
      res.reply || res.response || res.message || res.summary || 'Arthur reviewed your financial context.';
    const msg: ArthurMessage & {
      grounding?: { grounded?: boolean };
      model_routing?: { route_tier?: string };
    } = {
      id: res.id || `art_${Date.now()}`,
      role: 'assistant',
      content,
      highlights: Array.isArray(res.highlights) ? res.highlights : undefined,
      proposals: Array.isArray(res.proposals) ? res.proposals : undefined,
      timestamp: res.timestamp || new Date().toISOString(),
      grounding: res.grounding,
      model_routing: res.model_routing,
    };
    const usedVal = res.usage?.used ?? res.usage?.count;
    return {
      message: msg,
      usage: res.usage
        ? {
            used: typeof usedVal === 'number' ? usedVal : undefined,
            limit: typeof res.usage.limit === 'number' ? res.usage.limit : undefined,
          }
        : undefined,
    };
  },

  async submitFeedback(entry: Omit<FeedbackEntry, 'id' | 'createdAt' | 'status'>): Promise<FeedbackEntry> {
    const res = await apiRequest<{ id?: number | string; created_at?: string; status?: string }>(
      '/support/tickets',
      {
        method: 'POST',
        body: {
          category: entry.category,
          subject: entry.subject,
          message: entry.message,
        },
      }
    );
    return {
      ...entry,
      id: String(res.id ?? `fb_${Date.now()}`),
      createdAt: res.created_at ? res.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
      status: res.status === 'resolved' ? 'reviewed' : 'received',
    };
  },

  async logDailyCheckIn(): Promise<{ date: string; streak?: number }> {
    const res = await apiRequest<{ checked_in_date?: string; date?: string; streak?: number }>(
      '/engagement/daily-checkin',
      { method: 'POST' }
    );
    return {
      date: res.checked_in_date || res.date || new Date().toISOString().slice(0, 10),
      streak: res.streak,
    };
  },

  async fetchAdminUsers(params?: { search?: string; limit?: number; offset?: number }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return apiRequest<{
      users: Array<{
        user_id: string;
        email: string;
        name: string;
        role?: string;
        plan_tier?: string;
        billing_cycle?: string;
        subscription_status?: string;
        created_at?: string;
      }>;
      total?: number;
    }>(`/admin/users${qs ? `?${qs}` : ''}`);
  },

  async fetchAdminMetrics() {
    return apiRequest<Record<string, unknown>>('/admin/metrics');
  },

  async fetchAdminBillingAnalytics() {
    return apiRequest<Record<string, unknown>>('/admin/billing/analytics');
  },

  async fetchAdminBillingPricing() {
    return apiRequest<{
      config: {
        pro_monthly_inr: number;
        pro_annual_inr: number;
        pro_lifetime_inr: number;
        trial_days: number;
      };
      overrides: Array<Record<string, unknown>>;
    }>('/admin/billing/pricing');
  },

  async updateAdminBillingPricing(payload: {
    pro_monthly_inr?: number;
    pro_annual_inr?: number;
    pro_lifetime_inr?: number;
    trial_days?: number;
  }) {
    return apiRequest('/admin/billing/pricing', {
      method: 'PUT',
      body: payload,
    });
  },
};
