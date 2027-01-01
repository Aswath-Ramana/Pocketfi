import {
  Account,
  AssetCategory,
  AssetHolding,
  BudgetBucket,
  BudgetCategory,
  CategoryDef,
  ExemptRule,
  FireFacts,
  Goal,
  Liability,
  LiabilityType,
  RecurringEntry,
  SubCategoryBudget,
  Transaction,
  UserProfile,
} from '../../types';

export function mapAccountFromApi(raw: Record<string, unknown>): Account {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? 'Account'),
    institution: String(raw.institution ?? raw.bank_name ?? 'PocketFi'),
    maskedNumber: String(raw.masked_number ?? raw.account_number_mask ?? raw.account_number ?? '••••'),
    type: (raw.type as Account['type']) ?? 'bank',
    balance: Number(raw.balance ?? 0),
    lastUpdated: raw.updated_at
      ? String(raw.updated_at).slice(0, 10)
      : raw.balance_as_of
        ? String(raw.balance_as_of).slice(0, 10)
        : raw.created_at
          ? String(raw.created_at).slice(0, 10)
          : new Date().toISOString().slice(0, 10),
    reconciled: Boolean(raw.reconciled ?? true),
    notes: raw.notes ? String(raw.notes) : undefined,
  };
}

export function mapTransactionFromApi(raw: Record<string, unknown>): Transaction {
  const sub = raw.sub_category ?? raw.subcategory ?? raw.subCategory;
  const noteVal = raw.notes ?? raw.description;
  return {
    id: String(raw.id ?? ''),
    date: String(raw.date ?? raw.tx_date ?? raw.transaction_date ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
    merchant: String(raw.merchant ?? raw.description ?? 'Transaction'),
    category: String(raw.category ?? 'General'),
    subCategory: sub ? String(sub) : undefined,
    accountId: String(raw.account_id ?? raw.accountId ?? ''),
    toAccountId: raw.to_account_id ? String(raw.to_account_id) : undefined,
    type: (raw.type as Transaction['type']) ?? 'expense',
    amount: Number(raw.amount ?? 0),
    notes: noteVal ? String(noteVal) : undefined,
    recurringId: raw.recurring_id ? String(raw.recurring_id) : undefined,
    exempt: Boolean(raw.exempt_from_budget ?? raw.exempt ?? false),
  };
}

export function mapAssetFromApi(raw: Record<string, unknown>): AssetHolding {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? 'Asset'),
    symbol: raw.symbol ? String(raw.symbol) : undefined,
    category: (raw.category ?? raw.asset_class ?? 'equity') as AssetCategory,
    accountId: String(raw.account_id ?? raw.held_in_account_id ?? raw.accountId ?? ''),
    units: Number(raw.units ?? raw.quantity ?? 1),
    avgCost: Number(raw.avg_cost ?? raw.avg_buy_price ?? raw.invested_value ?? raw.invested_amount ?? 0),
    investedValue: Number(raw.invested_value ?? raw.investedValue ?? raw.invested_amount ?? 0),
    currentValue: Number(raw.current_value ?? raw.currentValue ?? 0),
    snapshotDate: String(
      raw.snapshot_date ?? raw.value_recorded_on ?? raw.updated_at ?? raw.created_at ?? new Date().toISOString()
    ).slice(0, 10),
    notes: raw.notes ? String(raw.notes) : undefined,
  };
}

export function mapLiabilityFromApi(raw: Record<string, unknown>): Liability {
  const rawType = String(raw.type ?? raw.liability_type ?? 'other').toLowerCase().trim().replace(/\s+/g, '_');
  const knownTypes = new Set<string>(['home_loan', 'auto_loan', 'personal_loan', 'education_loan', 'credit_card', 'other']);
  const type = (knownTypes.has(rawType) ? rawType : 'other') as LiabilityType;
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? 'Liability'),
    lender: String(raw.lender ?? raw.lender_bank ?? 'Bank'),
    type,
    principal: Number(raw.principal ?? raw.original_amount ?? raw.principal_remaining ?? raw.amount ?? 0),
    outstandingBalance: Number(
      raw.outstanding_balance ?? raw.outstanding_amount ?? raw.principal_remaining ?? raw.amount ?? 0
    ),
    interestRate: Number(raw.interest_rate ?? raw.interest_rate_pct ?? 0),
    emi: Number(raw.emi ?? raw.emi_amount ?? raw.monthly_emi ?? 0),
    tenureMonthsRemaining: Number(raw.tenure_months_remaining ?? raw.tenure_months ?? 0),
    nextDueDate: String(raw.next_due_date ?? raw.due_date ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
  };
}

export function mapGoalFromApi(raw: Record<string, unknown>): Goal {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? raw.title ?? 'Goal'),
    category: String(raw.category ?? 'Wealth'),
    targetAmount: Number(raw.target_amount ?? raw.targetAmount ?? 0),
    currentSaved: Number(raw.current_saved ?? raw.current_amount ?? raw.currentAmount ?? 0),
    targetDate: String(raw.target_date ?? raw.targetDate ?? '2028-12-31').slice(0, 10),
    expectedReturn: Number(raw.expected_return ?? 12),
    priority: (raw.priority as Goal['priority']) ?? 'medium',
    linkedAssetCategory: (raw.linked_asset_category as AssetCategory) ?? 'mutual_fund',
  };
}

export function mapBudgetFromApi(raw: Record<string, unknown>): BudgetCategory {
  const rawSubs = raw.sub_categories ?? raw.subCategories;
  const subCategories: SubCategoryBudget[] = Array.isArray(rawSubs)
    ? rawSubs.map((s) =>
        typeof s === 'string'
          ? { name: s, limit: 0 }
          : {
              name: String((s as Record<string, unknown>).name ?? ''),
              limit: Number((s as Record<string, unknown>).limit ?? 0),
            }
      )
    : [];
  const rawBucket = String(raw.bucket ?? 'wants');
  const bucket: BudgetBucket =
    rawBucket === 'needs' || rawBucket === 'savings' ? rawBucket : 'wants';

  return {
    id: String(raw.id ?? ''),
    category: String(raw.category ?? raw.name ?? 'General'),
    bucket,
    limit: Number(raw.limit ?? raw.monthly_limit ?? raw.allocated_amount ?? 0),
    subCategories,
    notes: raw.notes ? String(raw.notes) : undefined,
  };
}

export function mapCategoryFromApi(raw: Record<string, unknown>): CategoryDef {
  const rawBucket = String(raw.bucket ?? 'wants');
  const bucket: BudgetBucket =
    rawBucket === 'needs' || rawBucket === 'savings' ? rawBucket : 'wants';
  const rawKind = String(raw.kind ?? raw.type ?? 'expense');
  const kind: CategoryDef['kind'] =
    rawKind === 'income' || rawKind === 'investment' ? rawKind : 'expense';
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? raw.main_category ?? 'Category'),
    kind,
    bucket,
    subCategories: Array.isArray(raw.sub_categories)
      ? raw.sub_categories.map(String)
      : Array.isArray(raw.subCategories)
        ? raw.subCategories.map(String)
        : raw.subcategory
          ? [String(raw.subcategory)]
          : [],
    isDefault: Boolean(raw.is_default ?? false),
  };
}

export function mapRecurringFromApi(raw: Record<string, unknown>): RecurringEntry {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? raw.title ?? 'Recurring'),
    type: (raw.type as RecurringEntry['type']) ?? 'expense',
    amount: Number(raw.amount ?? 0),
    category: String(raw.category ?? 'General'),
    subCategory: raw.sub_category ? String(raw.sub_category) : raw.subCategory ? String(raw.subCategory) : undefined,
    accountId: String(raw.account_id ?? raw.accountId ?? ''),
    frequency: (raw.frequency as RecurringEntry['frequency']) ?? 'monthly',
    nextDate: String(raw.next_date ?? raw.next_due_date ?? raw.nextDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
    active: Boolean(raw.active ?? true),
  };
}

export function mapExemptRuleFromApi(raw: Record<string, unknown>): ExemptRule {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? raw.category ?? raw.keyword ?? 'Rule'),
    pattern: String(raw.pattern ?? raw.reason ?? raw.keyword ?? raw.category ?? ''),
    matchField: (raw.match_field as ExemptRule['matchField']) ?? 'merchant',
    action: (raw.action as ExemptRule['action']) ?? 'exclude_budget',
    active: Boolean(raw.active ?? true),
  };
}

export function mapFireFactsFromApi(raw: Record<string, unknown>): Partial<FireFacts> {
  return {
    currentAge: raw.current_age != null ? Number(raw.current_age) : undefined,
    targetRetirementAge: raw.retirement_age != null ? Number(raw.retirement_age) : undefined,
    monthlyExpenses: raw.monthly_expenses != null ? Number(raw.monthly_expenses) : undefined,
    monthlySip: raw.monthly_savings != null ? Number(raw.monthly_savings) : undefined,
    currentCorpus: raw.current_corpus != null ? Number(raw.current_corpus) : undefined,
    expectedReturn: raw.expected_return_pct != null ? Number(raw.expected_return_pct) : undefined,
    inflationRate: raw.inflation_pct != null ? Number(raw.inflation_pct) : undefined,
    safeWithdrawalRate: raw.safe_withdrawal_pct != null ? Number(raw.safe_withdrawal_pct) : undefined,
  };
}

export function mapProfileFromApi(raw: Record<string, unknown>): Partial<UserProfile> {
  const tierRaw = String(raw.plan_tier ?? 'free').toLowerCase();
  const planTier: 'free' | 'pro' = tierRaw === 'free' ? 'free' : 'pro';
  const cycleRaw = String(raw.billing_cycle ?? 'monthly').toLowerCase();
  const billingCycle: UserProfile['billingCycle'] = cycleRaw === 'annual' ? 'annual' : 'monthly';
  return {
    name: raw.name ? String(raw.name) : undefined,
    email: raw.email ? String(raw.email) : undefined,
    role: raw.is_admin || raw.role === 'admin' ? 'admin' : 'user',
    planTier,
    billingCycle,
    subscriptionRenewsAt: raw.current_period_end ? String(raw.current_period_end).slice(0, 10) : undefined,
  };
}
