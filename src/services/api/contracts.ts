/**
 * Shared TypeScript API Contracts matching backend Pydantic schemas (`backend/app/schemas/*`).
 */

export interface BackendProfileDTO {
  user_id: string;
  email: string;
  name?: string;
  type?: string;
  currency?: string;
  is_admin?: boolean;
  status?: string;
  onboarding_completed?: boolean;
  plan_tier?: string;
  founder_member?: boolean;
}

export interface AuthEnvelopeDTO {
  status: string;
  message?: string;
  email?: string;
  resend_cooldown_seconds?: number;
  profile?: BackendProfileDTO;
}

export interface PrivacyPreferencesDTO {
  store_bank_sms: boolean;
  store_full_loan_numbers: boolean;
  arthur_ledger_context: boolean;
  personalized_insights: boolean;
}

export interface PrivacyPolicyItemDTO {
  data_type?: string;
  label?: string;
  period?: string;
  detail?: string;
}

export interface PrivacyResponseDTO {
  policy_version?: string;
  preferences: PrivacyPreferencesDTO;
  retention_policy?: PrivacyPolicyItemDTO[];
}

export interface OnboardingStateDTO {
  completed: boolean;
  current_step?: number;
  profile?: Record<string, unknown>;
  household?: Record<string, unknown>;
  goal?: Record<string, unknown>;
}

export interface AccountDTO {
  id: string;
  user_id: string;
  name: string;
  type: string;
  balance: number;
  opening_balance?: number;
  balance_as_of?: string | null;
  currency: string;
  account_number?: string | null;
  institution?: string | null;
  created_at: string;
  sync_source?: string | null;
}

export interface TransactionDTO {
  id: string;
  user_id: string;
  account_id?: string | null;
  to_account_id?: string | null;
  account_name?: string | null;
  to_account_name?: string | null;
  amount: number;
  type: 'income' | 'expense' | 'transfer';
  category: string;
  subcategory?: string | null;
  merchant?: string | null;
  description?: string | null;
  transaction_date?: string | null;
  parsed_from_sms?: boolean;
  created_at: string;
  operation_id?: string | null;
}

export interface AssetDTO {
  id: string;
  user_id: string;
  name: string;
  asset_class: string;
  current_value: number;
  invested_value: number;
  interest_rate?: number | null;
  units?: number | null;
  isin?: string | null;
  symbol?: string | null;
  held_in_account_id?: string | null;
  created_at: string;
}

export interface LiabilityDTO {
  id: string;
  user_id: string;
  name: string;
  liability_type: string;
  outstanding_amount: number;
  original_amount: number;
  interest_rate: number;
  emi_amount?: number | null;
  tenure_months?: number | null;
  lender_bank?: string | null;
  loan_account_no?: string | null;
  created_at: string;
}

export interface GoalDTO {
  id: string;
  user_id: string;
  title: string;
  target_amount: number;
  current_amount: number;
  target_year: number;
  inflation_rate: number;
  monthly_sip: number;
  progress_percentage?: number | null;
  created_at: string;
}

export interface BillingPlanDTO {
  id: string;
  name: string;
  price_inr: number;
  cycle: 'monthly' | 'annual' | 'lifetime' | null;
  badge?: string;
}

export interface BillingEntitlementsDTO {
  plan_tier: string;
  plan_label: string;
  limits: Record<string, unknown>;
  usage: Record<string, number>;
  features: Record<string, boolean>;
}
