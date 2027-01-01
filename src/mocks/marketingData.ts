import { CalcId, CalcSlug, PlanEntitlements } from '../types';
import { LESSONS } from './seedData';

export interface PlanDefinition {
  id: 'free' | 'pro';
  name: string;
  tagline: string;
  monthlyInr: number;
  annualInr: number;
  lifetimeInr?: number;
  annualPerMonthInr: number;
  entitlements: PlanEntitlements;
  highlights: string[];
}

export const PLAN_DEFINITIONS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Core personal ledger, envelopes, and starter FIRE projections.',
    monthlyInr: 0,
    annualInr: 0,
    annualPerMonthInr: 0,
    entitlements: {
      tier: 'free',
      maxSubCategoriesPerBudget: 3,
      maxBudgetCategories: 7,
      arthurMonthlyLimit: 10,
      maxMonteCarloPaths: 250,
      maxMonthlyImports: 5,
    },
    highlights: [
      'Up to 10 accounts, manual transactions & SMS parsing',
      'Up to 7 budget categories · 3 sub-categories each',
      '10 Arthur AI prompts / month & 2 financial goals',
      '250-path Monte Carlo FIRE simulation',
      '5 CSV / XLSX statement imports / month',
      'Full access to all 10 calculators & academy',
    ],
  },
  {
    id: 'pro',
    name: 'PocketFi Pro',
    tagline: 'Built for households planning long-term wealth and early retirement.',
    monthlyInr: 49,
    annualInr: 499,
    lifetimeInr: 999,
    annualPerMonthInr: 42,
    entitlements: {
      tier: 'pro',
      maxSubCategoriesPerBudget: 20,
      maxBudgetCategories: 999,
      arthurMonthlyLimit: 500,
      maxMonteCarloPaths: 1500,
      maxMonthlyImports: 999,
    },
    highlights: [
      'Unlimited accounts, budgets, goals & statement imports',
      '500 Arthur AI prompts / month & Pro scenario proposals',
      'Up to 1,500-path Monte Carlo FIRE stress tests',
      'Unlimited CSV / XLSX import intelligence reviews',
      'Priority support & unlimited DPDP JSON/CSV exports',
      '₹49/month, ₹499/year, or ₹999 Lifetime options',
    ],
  },
];

export const PUBLIC_CALC_META: {
  slug: CalcSlug;
  id: CalcId;
  title: string;
  shortTitle: string;
  description: string;
}[] = [
  {
    slug: 'fire-calculator',
    id: 'fire',
    title: 'FIRE Number Calculator',
    shortTitle: 'FIRE',
    description: 'Estimate your inflation-adjusted Indian FIRE corpus using a 3.5% safe withdrawal rate.',
  },
  {
    slug: 'sip-calculator',
    id: 'sip',
    title: 'SIP Return Calculator',
    shortTitle: 'SIP',
    description: 'Project long-term mutual fund compounding for fixed monthly SIP contributions.',
  },
  {
    slug: 'step-up-sip-calculator',
    id: 'step_up_sip',
    title: 'Step-Up SIP Calculator',
    shortTitle: 'Step-Up SIP',
    description: 'Model how increasing your SIP each year accelerates wealth creation.',
  },
  {
    slug: 'goal-calculator',
    id: 'goal',
    title: 'Financial Goal Calculator',
    shortTitle: 'Goal',
    description: 'Find the exact monthly SIP needed to reach a target corpus on time.',
  },
  {
    slug: 'emi-calculator',
    id: 'emi',
    title: 'Loan EMI Calculator',
    shortTitle: 'EMI',
    description: 'Calculate monthly EMIs, total interest cost, and payable totals in INR.',
  },
  {
    slug: 'net-worth-calculator',
    id: 'net_worth',
    title: 'Net Worth Calculator',
    shortTitle: 'Net Worth',
    description: 'Compare total assets against outstanding liabilities and inspect your debt ratio.',
  },
  {
    slug: 'emergency-fund-calculator',
    id: 'emergency',
    title: 'Emergency Fund Calculator',
    shortTitle: 'Emergency Fund',
    description: 'Split your cash runway safely across savings sweep, liquid funds, and callable FDs.',
  },
  {
    slug: 'asset-allocation-calculator',
    id: 'allocation',
    title: 'Asset Allocation Calculator',
    shortTitle: 'Asset Allocation',
    description: 'Generate an age-aware Equity, Debt/EPF, and Gold/SGB portfolio split.',
  },
  {
    slug: 'retirement-calculator',
    id: 'retirement',
    title: 'Retirement Corpus Calculator',
    shortTitle: 'Retirement',
    description: 'Plan your post-retirement corpus with Indian CPI inflation and 4% SWR.',
  },
  {
    slug: 'financial-health-check',
    id: 'health',
    title: 'Financial Health Check',
    shortTitle: 'Health Check',
    description: 'Benchmark your savings rate, EMI-to-income, and debt-to-asset ratios.',
  },
];

export const PUBLIC_ARTICLES = LESSONS.map((lesson) => ({
  ...lesson,
  slug: lesson.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, ''),
  publishedAt: '2026-12-01',
}));

export const MARKETING_FEATURES = [
  {
    id: 'ledger',
    title: 'Precision Ledger & Sub-Categories',
    summary: 'Track income, expenses, and transfers across accounts with nested Category → Sub-Category hierarchy and instant stacked/donut charts.',
    points: ['Indian ₹ / L / Cr formatting with tabular numerals', 'Local UPI / bank SMS alert parser', 'Exempt rules for card bills and reimbursements'],
  },
  {
    id: 'budget',
    title: 'Expandable Envelope Budgeting',
    summary: 'Plan monthly spending with 50 / 30 / 20 allocation visibility and parent-to-sub-category envelopes.',
    points: ['Live spent vs. remaining per sub-category', 'Needs, Wants, and Savings split bar', 'Usage caps visible with one-click upgrade options'],
  },
  {
    id: 'portfolio',
    title: 'Net Worth & Multi-Asset Portfolio',
    summary: 'Monitor equities, mutual funds, EPF/PPF, FDs, SGBs, real estate, and loans in one calm balance sheet.',
    points: ['Manual accounts & CSV/XLSX imports (no AA live-sync)', 'Unrealized gains & liability amortization tracking', 'Dedicated Holdings review cards during import'],
  },
  {
    id: 'fire',
    title: 'Goals & Monte Carlo FIRE Planner',
    summary: 'Run inflation-aware Monte Carlo retirement simulations tailored to Indian CPI and safe withdrawal rates.',
    points: ['Goal linking across asset classes', '10th / 50th / 90th percentile wealth curves', '10 standalone financial calculators'],
  },
  {
    id: 'arthur',
    title: 'Arthur AI (Approval-Gated)',
    summary: 'Ask questions about your cash flow or draft updates. Every financial mutation appears as an explicit Approve / Reject card.',
    points: ['Never mutates your ledger without confirmation', 'Proposes transactions, sub-category budgets & SIP changes', 'Available full-page and as a mobile floating drawer'],
  },
];

export const SECURITY_CONTROLS = [
  {
    title: 'No Bank Credentials Required',
    detail: 'PocketFi uses manual account tracking and local CSV/XLSX statement imports only. We do not connect to Account Aggregator (AA) live-sync feeds or store net-banking passwords.',
  },
  {
    title: 'DPDP Act-Aligned Controls',
    detail: 'Explicit Terms & Privacy consent is mandatory before signup. Export your complete financial snapshot in JSON or erase all records permanently with confirmation.',
  },
  {
    title: 'Approval-Gated Assistant',
    detail: 'Arthur never writes directly to your accounts, ledger, budgets, or goals. Every suggested change requires an explicit click on Approve.',
  },
  {
    title: 'Client-Side Parsing & Privacy Masking',
    detail: 'Bank SMS snippets and uploaded CSV statements are parsed inside your browser session. One-click balance masking hides exact rupee figures when sharing your screen.',
  },
];

export const PUBLIC_FAQS = [
  {
    q: 'Does PocketFi require linking my bank via Account Aggregator (AA)?',
    a: 'No. PocketFi intentionally supports manual account tracking and CSV/XLSX statement imports so you stay in full control without sharing banking credentials or live-sync consent.',
  },
  {
    q: 'How does Arthur AI handle my financial records?',
    a: 'Arthur drafts Proposal Review Cards showing exact taxonomy (Category → Sub-Category) and rupee impact. Nothing changes in your workspace until you explicitly click Approve.',
  },
  {
    q: 'What is included in PocketFi Free vs. PocketFi Pro?',
    a: 'Free covers manual tracking, up to 6 budget categories (3 sub-categories each), 10 Arthur prompts/month, 250-path FIRE runs, and 2 CSV imports/month. Pro unlocks higher limits up to 1,500 Monte Carlo paths, 50 Arthur prompts/month, and unlimited imports.',
  },
  {
    q: 'Can I export or erase my data anytime?',
    a: 'Yes. From Settings → Privacy & Consent you can download a full JSON backup or erase all records behind a confirmation dialog.',
  },
  {
    q: 'Are billing and payments live in this preview?',
    a: 'No. Authentication, promo codes, and checkout statuses (Success, Failure, Pending) are simulated in this frontend preview.',
  },
  {
    q: 'How are Indian rupees formatted?',
    a: 'PocketFi uses Indian grouping (₹12,45,000), compact Lakh/Crore abbreviations (₹12.4 L, ₹1.8 Cr), tabular numerals, minus signs before ₹ (-₹12,450), and — for missing values.',
  },
];

export const LEGAL_DOCUMENTS: Record<
  'terms' | 'privacy' | 'refund-policy' | 'cancellation-policy',
  { title: string; updatedAt: string; sections: { heading: string; body: string }[] }
> = {
  terms: {
    title: 'Terms of Service',
    updatedAt: 'December 27, 2026',
    sections: [
      {
        heading: '1. Scope of Service',
        body: 'PocketFi provides personal finance tracking, budgeting envelopes, portfolio accounting, educational articles, calculators, and simulated planning workflows. Content is strictly informational and does not constitute SEBI-registered investment advice.',
      },
      {
        heading: '2. User Responsibilities',
        body: 'You are responsible for verifying imported CSV/XLSX statements, SMS parser drafts, and calculator assumptions before making real-world financial decisions.',
      },
      {
        heading: '3. Acceptable Use & Consent',
        body: 'Account creation requires explicit acceptance of both the Terms of Service and Privacy Notice. Automated scraping, credential sharing, or misuse of billing preview endpoints is prohibited.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Notice (DPDP Aligned)',
    updatedAt: 'December 27, 2026',
    sections: [
      {
        heading: '1. Data Minimization & Local Storage',
        body: 'In this preview environment, all financial records—accounts, transactions, budgets, holdings, goals, and preferences—remain inside your browser’s local storage. No live bank or Account Aggregator feeds are connected.',
      },
      {
        heading: '2. Purpose of Processing',
        body: 'Data is processed solely to render dashboards, compute cash-flow summaries, parse uploaded statements, and generate approval-gated assistant proposals.',
      },
      {
        heading: '3. Your Rights (Access, Export & Erasure)',
        body: 'You can inspect, export as JSON, or permanently erase your workspace records at any time from Settings → Privacy & Consent.',
      },
    ],
  },
  'refund-policy': {
    title: 'Refund Policy',
    updatedAt: 'December 27, 2026',
    sections: [
      {
        heading: '1. Preview Billing Notice',
        body: 'All checkout flows in this build are simulated. No actual INR charges are processed against any card or UPI mandate.',
      },
      {
        heading: '2. Standard Production Policy',
        body: 'When live billing is enabled, annual subscriptions are eligible for a prorated refund within 7 calendar days of initial purchase if requested through Feedback or Contact.',
      },
    ],
  },
  'cancellation-policy': {
    title: 'Cancellation Policy',
    updatedAt: 'December 27, 2026',
    sections: [
      {
        heading: '1. Cancel Anytime',
        body: 'You may cancel a PocketFi Pro subscription at any time from Settings → PocketFi Pro → Subscription without lock-in penalties.',
      },
      {
        heading: '2. Post-Cancellation Access',
        body: 'Existing records remain readable after downgrading to Free. Higher-tier quotas (Arthur prompts, sub-category limits, Monte Carlo paths) revert at the end of the billing cycle.',
      },
    ],
  },
};

export const MERCHANT_NORMALIZATION_RULES: {
  pattern: RegExp;
  merchant: string;
  category: string;
  subCategory: string;
  nature: 'income' | 'expense' | 'transfer' | 'investment';
}[] = [
  { pattern: /blue\s*tokai|third\s*wave|starbucks|cafe|coffee|restaurant/i, merchant: 'Cafe / Dining', category: 'Food', subCategory: 'Dining', nature: 'expense' },
  { pattern: /swiggy\s*instamart|blinkit|zepto|bigbasket|dmart/i, merchant: 'Online Groceries', category: 'Food', subCategory: 'Groceries', nature: 'expense' },
  { pattern: /swiggy|zomato/i, merchant: 'Food Delivery', category: 'Food', subCategory: 'Delivery', nature: 'expense' },
  { pattern: /uber|ola|rapido/i, merchant: 'Ride Hailing', category: 'Transport', subCategory: 'Cabs', nature: 'expense' },
  { pattern: /metro|bmtc|irctc/i, merchant: 'Public Transit', category: 'Transport', subCategory: 'Metro', nature: 'expense' },
  { pattern: /hpcl|bpcl|iocl|petrol|fuel/i, merchant: 'Fuel Station', category: 'Transport', subCategory: 'Fuel', nature: 'expense' },
  { pattern: /airtel|jio|bescom|electricity|broadband|fiber/i, merchant: 'Utilities & Broadband', category: 'Housing', subCategory: 'Utilities', nature: 'expense' },
  { pattern: /rent|lease|landlord/i, merchant: 'Home Rent', category: 'Housing', subCategory: 'Rent', nature: 'expense' },
  { pattern: /dividend|salary|bonus|consulting|freelance/i, merchant: 'Income Credit', category: 'Income', subCategory: 'Stock Dividends', nature: 'income' },
  { pattern: /sip|mutual\s*fund|zerodha|groww|kuvera|coin|index/i, merchant: 'Investment SIP', category: 'Investments', subCategory: 'Flexi Cap MF', nature: 'investment' },
  { pattern: /amazon|myntra|flipkart|ajio/i, merchant: 'Online Shopping', category: 'Lifestyle', subCategory: 'Shopping', nature: 'expense' },
  { pattern: /netflix|spotify|prime|youtube/i, merchant: 'Digital Subscription', category: 'Lifestyle', subCategory: 'Subscriptions', nature: 'expense' },
  { pattern: /bad_row|test/i, merchant: 'Unrecognized Entry', category: 'Lifestyle', subCategory: 'Shopping', nature: 'expense' },
];
