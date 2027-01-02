export type AppRoutePath =
  | '/app/overview'
  | '/app/assets'
  | '/app/ledger'
  | '/app/budget'
  | '/app/goals'
  | '/app/fire'
  | '/app/arthur'
  | '/app/import'
  | '/app/calculators'
  | '/app/learning'
  | '/app/settings'
  | '/app/feedback'
  | '/app/help'
  | '/app/admin'
  | '/app/login'
  | '/app/signup'
  | '/app/onboarding'
  | '/app/sso/callback'
  | '/app/billing/success'
  | '/app/billing/failure'
  | '/app/billing/pending';

export type CalcSlug =
  | 'fire-calculator'
  | 'sip-calculator'
  | 'step-up-sip-calculator'
  | 'financial-health-check'
  | 'goal-calculator'
  | 'emi-calculator'
  | 'net-worth-calculator'
  | 'emergency-fund-calculator'
  | 'asset-allocation-calculator'
  | 'retirement-calculator';

export type PublicRoutePath =
  | '/'
  | '/pricing'
  | '/features'
  | '/security'
  | '/about'
  | '/contact'
  | '/faq'
  | '/help'
  | '/terms'
  | '/privacy'
  | '/refund-policy'
  | '/cancellation-policy'
  | '/tools'
  | `/tools/${CalcSlug}`
  | '/learn'
  | `/learn/${string}`;

export type RoutePath = AppRoutePath | PublicRoutePath;

export type CalcId =
  | 'fire'
  | 'sip'
  | 'step_up_sip'
  | 'goal'
  | 'emi'
  | 'net_worth'
  | 'emergency'
  | 'allocation'
  | 'retirement'
  | 'health';

export interface PlanEntitlements {
  tier: 'free' | 'pro';
  maxSubCategoriesPerBudget: number;
  maxBudgetCategories: number;
  arthurMonthlyLimit: number;
  maxMonteCarloPaths: number;
  maxMonthlyImports: number;
}

export interface OfflineQueueItem {
  id: string;
  label: string;
  createdAt: string;
  retries: number;
}

export type ImportConfidence = 'high' | 'medium' | 'low';
export type ImportNature = 'income' | 'expense' | 'transfer' | 'investment';

export interface ImportReviewTxRow {
  idx: number;
  date: string;
  rawNarration: string;
  normalizedMerchant: string;
  category: string;
  subCategory: string;
  type: TransactionType;
  nature: ImportNature;
  amount: number;
  confidence: ImportConfidence;
  invalid: boolean;
  error: string;
}

export type AssetsTab = 'accounts' | 'assets' | 'liabilities';
export type LedgerTab = 'all' | 'needs_review' | 'recurring' | 'income' | 'expense' | 'transfer' | 'charts';
export type GoalsTab = 'goals' | 'fire';
export type SettingsTab =
  | 'profile'
  | 'privacy'
  | 'pro'
  | 'appearance'
  | 'recurring'
  | 'categories'
  | 'exempt';

export type TimeRange = '1M' | '3M' | '6M' | '1Y' | 'ALL';
export type ThemeMode = 'light' | 'dark' | 'system';
export type DensityMode = 'cozy' | 'compact';
export type TextSize = 'compact' | 'normal' | 'large';
export type DataViewMode = 'ready' | 'loading' | 'empty' | 'error';

export type AccountType = 'bank' | 'wallet' | 'credit_card' | 'investment';

export interface Account {
  id: string;
  name: string;
  institution: string;
  maskedNumber: string;
  type: AccountType;
  balance: number; // credit cards can be negative or debt
  lastUpdated: string;
  reconciled: boolean;
  notes?: string;
}

export type AssetCategory =
  | 'equity'
  | 'mutual_fund'
  | 'debt'
  | 'fd'
  | 'gold'
  | 'sgb'
  | 'epf_ppf'
  | 'ssy'
  | 'real_estate'
  | 'crypto'
  | 'cash';

export type AssetPriceStatus = 'fresh' | 'stale' | 'manual';

export interface AssetHolding {
  id: string;
  name: string;
  symbol?: string;
  category: AssetCategory;
  accountId: string;
  units: number;
  avgCost: number;
  investedValue: number;
  currentValue: number;
  snapshotDate: string;
  priceSource?: string;
  pricedAt?: string;
  priceStatus?: AssetPriceStatus;
  notes?: string;
}

export type LiabilityType = 'home_loan' | 'car_loan' | 'personal_loan' | 'credit_card' | 'education_loan' | 'other';

export interface Liability {
  id: string;
  name: string;
  lender: string;
  type: LiabilityType;
  principal: number;
  outstandingBalance: number;
  interestRate: number; // annual %
  emi: number;
  tenureMonthsRemaining: number;
  nextDueDate: string;
}

export type TransactionType = 'income' | 'expense' | 'transfer';

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  merchant: string;
  category: string;
  subCategory?: string;
  accountId: string;
  toAccountId?: string;
  type: TransactionType;
  amount: number; // always positive; direction determined by type
  notes?: string;
  recurringId?: string;
  exempt?: boolean;
}

export type BudgetBucket = 'needs' | 'wants' | 'savings';

export interface SubCategoryBudget {
  name: string;
  limit: number;
}

export interface BudgetCategory {
  id: string;
  category: string;
  bucket: BudgetBucket;
  limit: number;
  subCategories?: SubCategoryBudget[];
  sinkingFund?: boolean;
  notes?: string;
}

export interface Goal {
  id: string;
  name: string;
  category: string;
  targetAmount: number;
  currentSaved: number;
  targetDate: string; // YYYY-MM-DD
  expectedReturn: number; // annual %
  priority: 'high' | 'medium' | 'low';
  linkedAssetCategory: AssetCategory;
}

export interface FireFacts {
  currentAge: number;
  targetRetirementAge: number;
  lifeExpectancy: number;
  monthlyExpenses: number;
  currentCorpus: number;
  monthlySip: number;
  expectedReturn: number; // annual %
  inflationRate: number; // annual %
  volatility: number; // annual % std dev
  simulationCount: number;
  safeWithdrawalRate: number; // annual %
}

export type ProposalType =
  | 'add_transaction'
  | 'update_budget'
  | 'create_goal'
  | 'update_fire_sip'
  | 'transaction_recategorize'
  | 'transaction_update';

export interface ArthurProposal {
  id: string;
  type: ProposalType;
  title: string;
  summary: string;
  impactLabel: string;
  status: 'pending' | 'approved' | 'rejected';
  payload: Record<string, string | number | boolean | undefined>;
}

export interface ArthurMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  highlights?: { label: string; value: string }[];
  proposals?: ArthurProposal[];
}

export interface CategoryDef {
  id: string;
  name: string;
  kind: 'income' | 'expense' | 'investment';
  bucket?: BudgetBucket;
  subCategories: string[];
  isDefault?: boolean;
}

export interface RecurringEntry {
  id: string;
  name: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  subCategory?: string;
  accountId: string;
  frequency: 'monthly' | 'quarterly' | 'yearly';
  nextDate: string;
  active: boolean;
}

export interface ExemptRule {
  id: string;
  name: string;
  pattern: string;
  matchField: 'merchant' | 'notes' | 'category';
  action: 'exclude_budget' | 'exclude_reports' | 'ignore_import';
  active: boolean;
}

export interface ImportRecord {
  id: string;
  fileName: string;
  intent: 'transactions' | 'holdings';
  accountName: string;
  rowsProcessed: number;
  rowsImported: number;
  rowsSkipped: number;
  status: 'completed' | 'partial';
  importedAt: string;
}

export interface FeedbackEntry {
  id: string;
  category: 'bug' | 'feature' | 'ux' | 'data' | 'other';
  subject: string;
  message: string;
  createdAt: string;
  status: 'received' | 'reviewed';
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  date: string;
  read: boolean;
  route?: RoutePath;
}

export interface UserProfile {
  name: string;
  email: string;
  city: string;
  currency: 'INR' | 'USD' | 'EUR';
  fxUsdToInr: number;
  fxEurToInr: number;
  privacyMasked: boolean;
  notifications: {
    budgetAlerts: boolean;
    billReminders: boolean;
    weeklyDigest: boolean;
    fireCheckIn: boolean;
  };
  consents: {
    termsAccepted: boolean;
    privacyAccepted: boolean;
    analyticsOptIn: boolean;
    emailUpdates: boolean;
  };
  role: 'user' | 'admin';
  planTier: 'free' | 'pro';
  billingCycle: 'monthly' | 'annual';
  subscriptionRenewsAt: string;
  dailyStreak: number;
  lastCheckInDate: string;
}

export interface Lesson {
  id: string;
  topic: string;
  title: string;
  level: 'Foundation' | 'Intermediate' | 'Advanced';
  readMinutes: number;
  summary: string;
  keyPoints: string[];
  body: string[];
  example?: string;
}

export interface AdminPromoDiscount {
  code: string;
  discountPct: number;
  durationCycles: number;
  note: string;
  grantedAt: string;
}

export interface AdminUserUsage {
  transactionsCount: number;
  accountsCount: number;
  importsCount: number;
  arthurPromptsUsed: number;
  arthurPromptsLimit: number;
  budgetCategoriesUsed: number;
  budgetCategoriesLimit: number;
  fireRunsThisMonth: number;
  storageKb: number;
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro';
  billingCycle: 'monthly' | 'annual' | 'comped';
  status: 'active' | 'trial' | 'churned' | 'suspended';
  paymentStatus: 'paid' | 'pending' | 'failed' | 'none';
  lastPaymentRef?: string;
  lastPaymentDate?: string;
  lastPaymentAmountInr: number;
  mrrInr: number;
  joinedAt: string;
  lastActive: string;
  promoDiscount?: AdminPromoDiscount;
  usage: AdminUserUsage;
  dataResetCount: number;
  suspendedReason?: string;
}

export interface AdminAuditEntry {
  id: string;
  actor: string;
  targetUser: string;
  action: 'plan_change' | 'promo_grant' | 'promo_remove' | 'suspend' | 'reinstate' | 'reset_data' | 'role_change';
  detail: string;
  createdAt: string;
}

export interface PocketFiState {
  profile: UserProfile;
  theme: ThemeMode;
  density: DensityMode;
  textSize: TextSize;
  accounts: Account[];
  assets: AssetHolding[];
  liabilities: Liability[];
  transactions: Transaction[];
  budgets: BudgetCategory[];
  goals: Goal[];
  fireFacts: FireFacts;
  categories: CategoryDef[];
  recurring: RecurringEntry[];
  exemptRules: ExemptRule[];
  arthurMessages: ArthurMessage[];
  arthurQuotaUsed: number;
  arthurQuotaLimit: number;
  imports: ImportRecord[];
  completedLessons: string[];
  feedback: FeedbackEntry[];
  notifications: NotificationItem[];
  onboardingComplete: boolean;
  authenticated: boolean;
  hasSeenCheckInToday: boolean;
  weeklyQuestDone: Record<string, boolean>;
}

// --- Shared Phase 0–5 Roadmap Build Contract Interfaces ---

export interface NetWorthSnapshotPoint {
  date: string;
  netWorth: number;
  cashBank: number;
  investments: number;
  realEstate: number;
  loanBalances: number;
  netContributions: number;
  marketMovement: number;
  allocation?: Record<string, number>;
  snapshotType: 'daily' | 'month_end' | 'manual';
}

export type QuickFixSeverity = 'high' | 'medium' | 'low';

export interface QuickFixItem {
  id: string;
  kind:
    | 'double_count'
    | 'stale_price'
    | 'uncategorized'
    | 'unlinked_asset'
    | 'stale_loan';
  title: string;
  description: string;
  severity: QuickFixSeverity;
  count: number;
  route: AppRoutePath;
  routeHash?: string;
  actionLabel: string;
}

export interface OnboardingChecklistStep {
  id: string;
  stepNumber: number;
  title: string;
  description: string;
  completed: boolean;
  route: AppRoutePath;
  routeHash?: string;
  actionLabel: string;
}

export interface GoalAssetAllocation {
  id: string;
  goalId: string;
  assetId: string;
  allocationPct: number;
  allocatedValue?: number;
}

export interface AllocationTarget {
  id: string;
  assetClass: AssetCategory;
  targetPct: number;
  currentPct?: number;
  driftPct?: number;
}

export interface LoanPrepaymentScenario {
  label: string;
  totalInterest: number;
  interestSaved: number;
  monthsToClose: number;
  monthsSaved: number;
  monthlyEmi: number;
  foreclosureFee: number;
}

export interface LoanPrepaymentResult {
  loanId?: string;
  principal: number;
  annualRatePct: number;
  tenureMonths: number;
  normal: LoanPrepaymentScenario;
  oneTimePrepayment?: LoanPrepaymentScenario;
  extraMonthly?: LoanPrepaymentScenario;
  earlyClosure?: LoanPrepaymentScenario;
}

export interface McpApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}
