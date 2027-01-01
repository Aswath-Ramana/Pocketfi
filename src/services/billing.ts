import { apiRequest } from './api/client';
import { BillingEntitlementsDTO, BillingPlanDTO } from './api/contracts';

export const PAYWALL_EVENT_NAME = 'pocketfi:paywall';
export const LAST_TXNID_KEY = 'pocketfi.billing.last_txnid';

export interface BillingStatusResponse {
  plan_tier: string;
  premium: boolean;
  lifetime?: boolean;
  payment_provider?: string;
  payments_enabled?: boolean;
  subscription?: {
    billing_cycle: string | null;
    status: string;
    current_period_start: string | null;
    current_period_end: string | null;
    provider: string | null;
    cancel_at_period_end?: boolean;
    premium?: boolean;
    lifetime?: boolean;
  };
  manage?: BillingManageResponse;
  entitlements?: BillingEntitlementsDTO;
}

export interface BillingManageResponse {
  can_manage: boolean;
  subscription: {
    plan_tier: string;
    billing_cycle: string | null;
    status: string;
    current_period_start: string | null;
    current_period_end: string | null;
    remaining_days: number;
    cancelled_at_period_end: boolean;
  } | null;
  current_plan: BillingPlanDTO | null;
  credit_inr: number;
  upgrade_options: Array<{
    plan_id: string;
    plan_name: string;
    cycle: string;
    list_price_inr: number;
    credit_inr: number;
    amount_due_inr: number;
  }>;
  can_cancel: boolean;
  can_reactivate?: boolean;
}

export interface BillingPaymentStatusResponse {
  txnid: string;
  status: string;
  premium: boolean;
  plan_id?: string;
  amount_inr?: number;
}

export async function fetchBillingPlans(): Promise<{ plans: BillingPlanDTO[] }> {
  return apiRequest<{ plans: BillingPlanDTO[] }>('/billing/plans');
}

export async function fetchEntitlements(): Promise<BillingEntitlementsDTO> {
  return apiRequest<BillingEntitlementsDTO>('/billing/entitlements');
}

export async function fetchBillingStatus(): Promise<BillingStatusResponse> {
  return apiRequest<BillingStatusResponse>('/billing/status');
}

export async function fetchBillingManage(): Promise<BillingManageResponse> {
  return apiRequest<BillingManageResponse>('/billing/manage');
}

export async function redeemBillingPromo(promoCode: string): Promise<{ status: string; message: string }> {
  return apiRequest<{ status: string; message: string }>('/billing/redeem-promo', {
    method: 'POST',
    body: JSON.stringify({ promo_code: promoCode.trim() }),
  });
}

export async function changeBillingPlan(planId: string): Promise<{ status: string; message: string }> {
  return apiRequest<{ status: string; message: string }>('/billing/change-plan', {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId }),
  });
}

export async function cancelBillingSubscription(immediate = false): Promise<{ status: string; message: string }> {
  return apiRequest<{ status: string; message: string }>('/billing/cancel', {
    method: 'POST',
    body: JSON.stringify({ immediate }),
  });
}

export async function reactivateBillingSubscription(): Promise<{ status: string; message: string }> {
  return apiRequest<{ status: string; message: string }>('/billing/reactivate', {
    method: 'POST',
  });
}

export async function fetchBillingPaymentStatus(txnid: string): Promise<BillingPaymentStatusResponse> {
  return apiRequest<BillingPaymentStatusResponse>(`/billing/payment-status/${encodeURIComponent(txnid)}`);
}
