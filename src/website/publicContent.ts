import { PublicRoutePath } from '../types';

export const PUBLIC_SUPPORT_EMAIL = 'support@pocketfi.in';
export const LEGAL_LAST_UPDATED = '2026-12-30';
export const PRIVACY_CONSENT_VERSION = '2026.10.26';

export const HOME_FAQ_TEASER = [
  {
    q: 'What is PocketFi?',
    a: 'PocketFi is a personal finance management and financial planning workspace that helps you understand cash flow, budgets, goals, assets, liabilities, and long-term scenarios in INR.',
  },
  {
    q: 'Is PocketFi free?',
    a: 'Yes. Free includes up to 10 accounts, 7 budget categories (3 sub-categories each), 2 goals (earn up to 2 more), 5 statement uploads/month, 10 Arthur messages/month, and 1 export/month. Pro (₹49/mo, ₹499/yr, or ₹999 lifetime) unlocks unlimited planning and 500 Arthur messages/month.',
  },
  {
    q: 'Is my financial data secure?',
    a: 'PocketFi uses manual/CSV tracking with no bank-credential sharing, encrypted transport, and local browser storage in preview mode. See our Security page for full details.',
  },
  {
    q: 'Can I use PocketFi on my phone?',
    a: 'Yes. PocketFi is responsive from 360px up with a sticky bottom bar on mobile and a focused single-card sign-in screen.',
  },
  {
    q: 'Can I cancel my subscription?',
    a: 'Yes. Manage cancellation anytime from Settings → PocketFi Pro. Access continues until the end of your paid period, and lifetime plans have no renewal.',
  },
  {
    q: 'Does PocketFi provide investment advice?',
    a: 'No. PocketFi provides financial management and educational guidance — not regulated SEBI investment, tax, legal, or advisory services.',
  },
] as const;

export interface FaqItemData {
  q: string;
  a: string;
  link?: PublicRoutePath;
  linkLabel?: string;
}

export const FAQ_SECTIONS: { title: string; items: FaqItemData[] }[] = [
  {
    title: 'General',
    items: [
      {
        q: 'What is PocketFi?',
        a: 'PocketFi is a personal finance management, planning, and financial education platform for Indian households who want a clearer picture of their money.',
      },
      {
        q: 'How do I sign in?',
        a: 'PocketFi supports email/password and SSO sign-in flows. We never ask for bank passwords or Account Aggregator (AA) live-sync credentials.',
      },
      {
        q: 'Who is PocketFi for?',
        a: 'Anyone who wants to track spending, organize budgets, set goals, and understand long-term financial scenarios in INR.',
      },
      {
        q: 'Does PocketFi work on mobile?',
        a: 'Yes. PocketFi adapts cleanly to mobile browsers with bottom navigation, stacked tables, and a clean single login view.',
      },
    ],
  },
  {
    title: 'Accounts & data',
    items: [
      {
        q: 'What financial information can I track?',
        a: 'Transactions, categories, sub-categories, budgets, goals, portfolio holdings, liabilities, and net worth in Indian Rupee formatting (₹ / L / Cr).',
      },
      {
        q: 'Can I import statements?',
        a: 'Yes. Free includes 5 statement uploads per month; Pro includes unlimited uploads. Every parsed row is reviewed with confidence scoring before updating your ledger or portfolio.',
      },
      {
        q: 'Can I manually add transactions?',
        a: 'Yes. The ledger supports manual entry, sub-categorization, local SMS parsing, and exempt rules.',
      },
      {
        q: 'Can I export or delete my data?',
        a: 'Yes. Free includes 1 data export per month (unlimited on Pro), and full workspace reset/deletion is available inside Settings. See our Privacy Notice for DPDP details.',
        link: '/privacy',
        linkLabel: 'Privacy Notice',
      },
    ],
  },
  {
    title: 'Budgeting & planning',
    items: [
      {
        q: 'What is the 50/30/20 budget?',
        a: 'A framework that splits take-home income across needs (50%), wants (30%), and savings and investments (20%). Free supports 7 budget categories with 3 sub-categories each; Pro is unlimited.',
      },
      {
        q: 'How many goals can I track?',
        a: 'Free includes 2 active goals (and you can earn up to 2 more). Pro includes unlimited goals.',
      },
      {
        q: 'What is Monte Carlo FIRE analysis?',
        a: 'A probabilistic simulation (Pro) that models many Indian CPI-aware market outcomes to show a range of possible FIRE timelines — not a single guaranteed result.',
      },
      {
        q: 'Are PocketFi projections guaranteed?',
        a: 'No. Projections are illustrative scenarios based on assumptions you provide. They are not guarantees of future financial outcomes.',
      },
    ],
  },
  {
    title: 'Arthur',
    items: [
      {
        q: 'What is Arthur?',
        a: 'Arthur is PocketFi’s approval-gated AI financial planning and education assistant. It explains your data, explores scenarios, and drafts Proposal Review Cards.',
      },
      {
        q: 'Can Arthur make transactions or change my data?',
        a: 'No. Arthur cannot move money or modify financial records without your explicit click on Approve.',
      },
      {
        q: 'Does Arthur provide investment advice?',
        a: 'No. Arthur provides educational and informational guidance — not regulated investment advice.',
      },
      {
        q: 'How does PocketFi protect financial information when using AI?',
        a: 'Financial state changes remain strictly behind explicit user confirmation on Proposal Review Cards.',
      },
    ],
  },
  {
    title: 'Subscription',
    items: [
      {
        q: 'What does Pro cost and what does it include?',
        a: 'Pro is ₹49/month, ₹499/year (Best value), or ₹999 lifetime one-time. It unlocks unlimited categories & sub-categories, goals, uploads, exports, Monte Carlo FIRE, and 500 Arthur messages a month.',
        link: '/pricing',
        linkLabel: 'View pricing',
      },
      {
        q: 'How do I cancel?',
        a: 'Open PocketFi → Settings → PocketFi Pro. Access continues until the end of your current paid period. Lifetime plans have no renewal.',
        link: '/cancellation-policy',
        linkLabel: 'Cancellation Policy',
      },
      {
        q: 'What is the refund policy?',
        a: 'Annual plans are eligible for a 7-day prorated refund if requested, and lifetime plans are refundable within 7 days of purchase.',
        link: '/refund-policy',
        linkLabel: 'Refund Policy',
      },
      {
        q: 'What happens after cancellation?',
        a: 'Pro features remain active until the paid period ends, then revert to Free tier limits. Your data stays in your account unless you delete it.',
      },
    ],
  },
];

export const FEATURE_GROUPS = [
  {
    id: 'track',
    title: 'Track',
    summary: 'Know where every rupee goes with nested categories, local SMS parsing, and private CSV/XLSX imports.',
    items: ['Transactions & Ledger', 'Income, Expenses & Transfers', 'Categories & Sub-categories', 'Local bank/UPI SMS parser', '5 statement uploads/mo (Free) / Unlimited (Pro)'],
  },
  {
    id: 'budget',
    title: 'Budget',
    summary: 'Give every rupee a purpose using 50/30/20 allocation and expandable Category → Sub-Category envelopes.',
    items: ['50/30/20 framework', '7 budget categories & 3 sub-categories each (Free)', 'Unlimited categories & sub-categories (Pro)', 'Live spent vs. remaining', 'Cash-flow awareness'],
  },
  {
    id: 'plan',
    title: 'Plan',
    summary: 'Turn financial goals into an actionable roadmap with Indian CPI-aware FIRE and Monte Carlo modeling.',
    items: ['2 goals on Free (earn up to 2 more) / Unlimited on Pro', 'Savings targets', 'Debt & EMI planning', 'FIRE scenarios', 'Monte Carlo stress tests (Pro)'],
  },
  {
    id: 'understand',
    title: 'Understand',
    summary: 'See your complete balance sheet and how your net worth evolves over time.',
    items: ['Net worth tracking', 'Assets & Liabilities', 'Multi-asset portfolio (EPF, PPF, SGB, MF, Equity)', 'Advanced health score (Pro)', '1 export/mo (Free) / Unlimited (Pro)'],
  },
  {
    id: 'learn',
    title: 'Learn',
    summary: 'Build lasting financial habits with Arthur AI proposals, bite-sized guides, and daily check-ins.',
    items: ['Arthur AI (10 msgs/mo Free · 500 msgs/mo Pro)', 'Approval-gated AI proposals', 'Learning Hub guides', 'Daily check-in streaks', '10 standalone calculators'],
  },
] as const;

export const SECURITY_BLOCKS = [
  {
    title: 'Account security',
    body: 'Session-isolated sign-in, per-user authorization, role-based admin controls, and explicit Terms & Privacy consent before account creation.',
  },
  {
    title: 'Data protection',
    body: 'Manual tracking and local browser parsing keep your financial statements off third-party scraping servers. Payment secrets never ship to the browser.',
  },
  {
    title: 'Financial data integrity',
    body: 'Structured records and Import Intelligence review flows preserve consistency across transactions, sub-categories, balances, and FIRE calculations.',
  },
  {
    title: 'AI safety',
    body: 'Arthur drafts planning proposals inside Review Cards. Nothing in your ledger, budgets, or goals mutates until you explicitly click Approve.',
  },
  {
    title: 'Payment security',
    body: 'Production payments route through Razorpay without storing full card numbers, UPI VPAs, or payment contact details in PocketFi records.',
  },
  {
    title: 'Privacy controls (DPDP)',
    body: `DPDP-aligned consent controls (version ${PRIVACY_CONSENT_VERSION}), JSON data export, privacy masking, and permanent erasure live inside Settings.`,
  },
] as const;

export const ABOUT_PHILOSOPHY = [
  'Trust before intelligence',
  'Clarity before complexity',
  'User control',
  'Transparent calculations',
  'Privacy by design',
  'Progressive disclosure',
  'Actionable financial understanding',
] as const;

export const POCKETFI_OBJECTIVES = [
  {
    title: 'One calm balance sheet',
    detail: 'Bring bank balances, investments, liabilities, and monthly cash flow together in crisp tabular INR formatting.',
  },
  {
    title: 'Privacy without bank passwords',
    detail: 'Track manually and import CSV/XLSX statements locally—never hand over net-banking credentials.',
  },
  {
    title: 'Intentional budgeting & FIRE math',
    detail: 'Use nested Category → Sub-Category envelopes and CPI-aware Monte Carlo simulations built for India.',
  },
  {
    title: 'Approval-gated intelligence',
    detail: 'Arthur AI proposes changes inside explicit Review Cards so you stay 100% in control of your records.',
  },
] as const;

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export const TERMS_SECTIONS: LegalSection[] = [
  { heading: '1. Introduction', paragraphs: ['These Terms & Conditions govern your use of PocketFi. By creating an account or using the service, you agree to these terms.', 'PocketFi provides personal finance management and educational tools — not regulated investment, tax, legal, or financial advisory services.'] },
  { heading: '2. Definitions', paragraphs: ['"PocketFi", "we", "us" refers to the PocketFi platform.', '"User", "you" refers to the individual using PocketFi.', '"Subscription" or "Pro" refers to a paid Pro plan (₹49/month, ₹499/year, or ₹999 lifetime one-time).'] },
  { heading: '3. Eligibility & account responsibility', paragraphs: ['You must be at least 18 years old. You are responsible for the accuracy of financial information you enter or import via CSV/XLSX, and for decisions you make based on PocketFi outputs.'] },
  { heading: '4. Free & Pro plan limits', paragraphs: ['Free accounts include up to 10 accounts, 7 budget categories (3 sub-categories each), 2 goals (earn up to 2 more), 5 statement uploads/month, 10 Arthur messages/month, and 1 data export/month. Pro unlocks unlimited accounts, budgets, goals, uploads, exports, and 500 Arthur messages/month.'] },
  { heading: '5. AI features (Arthur)', paragraphs: ['Arthur provides AI-assisted financial planning and education. AI outputs may contain errors and must not be treated as professional advice. Arthur never executes financial transactions or mutates records without explicit user approval.'] },
  { heading: '6. Financial calculations & projections', paragraphs: ['Calculations and Monte Carlo FIRE projections use assumptions you supply. Results are illustrative scenarios, not guarantees.'] },
  { heading: '7. Renewals, cancellation & refunds', paragraphs: ['Monthly and annual subscriptions renew unless cancelled before renewal in Settings → PocketFi Pro. Lifetime plans are one-time with no renewal. Refunds follow our Refund Policy and cancellations follow our Cancellation Policy.'] },
  { heading: '8. Governing law & contact', paragraphs: [`These terms are governed by the laws of India, subject to applicable consumer protections. Questions: ${PUBLIC_SUPPORT_EMAIL}`] },
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  { heading: '1. Overview & DPDP alignment', paragraphs: [`This Privacy Notice explains how PocketFi collects, uses, retains, and protects personal data in alignment with India’s Digital Personal Data Protection (DPDP) Act. Current consent version: ${PRIVACY_CONSENT_VERSION}.`] },
  { heading: '2. Financial data you provide', paragraphs: ['PocketFi stores the transactions, budgets, goals, portfolio holdings, liabilities, and CSV/XLSX imports you enter. PocketFi does not require bank credentials or Account Aggregator (AA) live-sync access.'] },
  { heading: '3. Data minimization & retention schedules', paragraphs: [
    'Raw bank SMS text is parsed locally and not required to be retained permanently.',
    'Full account numbers are masked to the last 4 digits by default.',
    'Payment records do not store full card credentials, UPI VPAs, or payment contact details.',
  ] },
  { heading: '4. Data export & deletion (User rights)', paragraphs: [`You can export your complete financial data in JSON format or permanently erase your records anytime from Settings inside the app. For privacy requests, contact ${PUBLIC_SUPPORT_EMAIL}.`] },
  { heading: '5. Contact', paragraphs: [`Report any security or privacy concern to ${PUBLIC_SUPPORT_EMAIL}.`] },
];

export const REFUND_SECTIONS: LegalSection[] = [
  { heading: '1. Overview', paragraphs: ['This Refund Policy explains when PocketFi Pro payments (₹49/month, ₹499/year, or ₹999 lifetime one-time) may be refunded.'] },
  { heading: '2. Annual plan — 7-day prorated refund', paragraphs: ['For the ₹499/year annual plan, you may request a 7-day prorated refund within 7 days of purchase by contacting support.'] },
  { heading: '3. Lifetime plan — refundable within 7 days', paragraphs: ['For the ₹999 lifetime one-time plan, you may request a full refund within 7 days of purchase.'] },
  { heading: '4. Duplicate charges & failed activations', paragraphs: ['If you were charged twice or payment succeeded without activating Pro, contact us within 7 days with your payment ID for a full refund or activation fix.'] },
  { heading: '5. How to request a refund', paragraphs: [`Email ${PUBLIC_SUPPORT_EMAIL} with your registered email address, payment ID, and reason for the request.`] },
];

export const CANCELLATION_SECTIONS: LegalSection[] = [
  { heading: '1. Cancel anytime', paragraphs: ['You can cancel your monthly (₹49/mo) or annual (₹499/yr) PocketFi Pro subscription anytime from Settings → PocketFi Pro inside the app.'] },
  { heading: '2. Access continues until period end', paragraphs: ['When you cancel, future renewals are stopped immediately and your Pro features remain active until the end of your current paid billing period.'] },
  { heading: '3. Lifetime plan', paragraphs: ['The ₹999 lifetime one-time plan has no recurring renewal and does not require cancellation.'] },
  { heading: '4. After your paid period ends', paragraphs: ['Pro entitlements revert to Free tier limits. Your existing data remains in your account unless you delete it.'] },
  { heading: '5. Contact', paragraphs: [`Need help cancelling? Email ${PUBLIC_SUPPORT_EMAIL}.`] },
];
