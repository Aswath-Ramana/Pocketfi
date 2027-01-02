/**
 * Reproducible Playwright script to capture real dark-mode 1440×900 screenshots
 * of PocketFi's upgraded workspace pages into public/images/demo/*.png.
 *
 * Uses Playwright route interception solely during capture to supply clean,
 * realistic Indian personal finance sample data (no changes to app code or DB).
 *
 * Usage:
 *   BASE_URL=http://localhost:4173 node scripts/capture_demo_screenshots.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'http://localhost:4173';
const OUT_DIR = path.resolve(process.cwd(), 'public/images/demo');

const now = new Date();
const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
const dayStr = (d) => `${ym}-${String(Math.min(d, now.getDate() || 1)).padStart(2, '0')}`;
const todayStr = `${ym}-${String(now.getDate()).padStart(2, '0')}`;
const nextDue = new Date(now.getTime() + 4 * 86_400_000).toISOString().slice(0, 10);

const MOCK_PROFILE = {
  user_id: 'demo_showcase',
  email: 'aarav.mehta@pocketfi.in',
  name: 'Aarav Mehta',
  city: 'Bengaluru',
  currency: 'INR',
  is_admin: false,
  plan_tier: 'pro',
  onboarding_completed: true,
};

const MOCK_ACCOUNTS = [
  { id: 'acc_hdfc', name: 'HDFC Savings', institution: 'HDFC Bank', masked_number: '•••• 4821', type: 'bank', balance: 420000, updated_at: todayStr, reconciled: true },
  { id: 'acc_icici', name: 'ICICI Salary', institution: 'ICICI Bank', masked_number: '•••• 9134', type: 'bank', balance: 185000, updated_at: todayStr, reconciled: true },
  { id: 'acc_cc', name: 'HDFC Regalia Card', institution: 'HDFC Bank', masked_number: '•••• 7702', type: 'credit_card', balance: -24500, updated_at: todayStr, reconciled: true },
];

const MOCK_ASSETS = [
  { id: 'as_nifty', name: 'UTI Nifty 50 Index Direct', category: 'mutual_fund', held_in_account_id: 'demat_zerodha', units: 620, avg_cost: 128, invested_value: 793600, current_value: 985000, snapshot_date: todayStr },
  { id: 'as_ppf', name: 'Public Provident Fund (PPF)', category: 'epf_ppf', held_in_account_id: 'acc_hdfc', units: 1, avg_cost: 540000, invested_value: 540000, current_value: 620000, snapshot_date: todayStr },
  { id: 'as_sgb', name: 'Sovereign Gold Bond 2032', category: 'sgb', held_in_account_id: 'demat_zerodha', units: 28, avg_cost: 6450, invested_value: 180600, current_value: 239500, snapshot_date: todayStr },
  { id: 'as_eq', name: 'Bluechip Direct Equity', category: 'equity', held_in_account_id: 'demat_zerodha', units: 120, avg_cost: 1950, invested_value: 234000, current_value: 315000, snapshot_date: todayStr },
];

const MOCK_LIABILITIES = [
  { id: 'li_home', name: 'HDFC Home Loan', lender: 'HDFC Bank', type: 'home_loan', principal: 1600000, outstanding_amount: 900000, interest_rate: 8.5, emi: 26500, tenure_months_remaining: 42, next_due_date: nextDue },
];

const MOCK_TRANSACTIONS = [
  { id: 'tx_1', transaction_date: dayStr(1), merchant: 'Monthly Salary — Acme Labs', category: 'Income', subcategory: 'Salary', account_id: 'acc_icici', type: 'income', amount: 150000 },
  { id: 'tx_2', transaction_date: dayStr(2), merchant: 'Apartment Rent — Indiranagar', category: 'Housing', subcategory: 'Rent', account_id: 'acc_hdfc', type: 'expense', amount: 34000 },
  { id: 'tx_3', transaction_date: dayStr(2), merchant: 'SIP — Nifty 50 Index Fund', category: 'Investments', subcategory: 'Index Funds', account_id: 'acc_hdfc', type: 'transfer', amount: 30000 },
  { id: 'tx_4', transaction_date: dayStr(2), merchant: 'BigBasket Weekly Groceries', category: 'Food', subcategory: 'Groceries', account_id: 'acc_hdfc', type: 'expense', amount: 6800 },
  { id: 'tx_5', transaction_date: dayStr(2), merchant: 'Third Wave Coffee', category: 'Food', subcategory: 'Dining', account_id: 'acc_cc', type: 'expense', amount: 1450 },
  { id: 'tx_6', transaction_date: dayStr(2), merchant: 'Uber Airport Transfer', category: 'Transport', subcategory: 'Cabs', account_id: 'acc_cc', type: 'expense', amount: 1120 },
  { id: 'tx_7', transaction_date: dayStr(2), merchant: 'BESCOM Electricity & Fiber', category: 'Housing', subcategory: 'Utilities', account_id: 'acc_hdfc', type: 'expense', amount: 3250 },
  { id: 'tx_p1', transaction_date: `${prevYm}-01`, merchant: 'Monthly Salary — Acme Labs', category: 'Income', subcategory: 'Salary', account_id: 'acc_icici', type: 'income', amount: 150000 },
  { id: 'tx_p2', transaction_date: `${prevYm}-05`, merchant: 'Apartment Rent — Indiranagar', category: 'Housing', subcategory: 'Rent', account_id: 'acc_hdfc', type: 'expense', amount: 34000 },
  { id: 'tx_p3', transaction_date: `${prevYm}-08`, merchant: 'Swiggy & Groceries', category: 'Food', subcategory: 'Groceries', account_id: 'acc_hdfc', type: 'expense', amount: 14200 },
  { id: 'tx_p4', transaction_date: `${prevYm}-12`, merchant: 'Lifestyle & Travel', category: 'Lifestyle', subcategory: 'Shopping', account_id: 'acc_cc', type: 'expense', amount: 11800 },
  { id: 'tx_p5', transaction_date: `${prevYm}-18`, merchant: 'Fuel & Metro', category: 'Transport', subcategory: 'Fuel', account_id: 'acc_hdfc', type: 'expense', amount: 4600 },
];

const MOCK_BUDGETS = [
  { id: 'bg_housing', category: 'Housing', bucket: 'needs', limit: 42000, sub_categories: [{ name: 'Rent', limit: 34000 }, { name: 'Utilities', limit: 8000 }] },
  { id: 'bg_food', category: 'Food', bucket: 'needs', limit: 18000, sub_categories: [{ name: 'Groceries', limit: 12000 }, { name: 'Dining', limit: 6000 }] },
  { id: 'bg_transport', category: 'Transport', bucket: 'needs', limit: 7000, sub_categories: [{ name: 'Cabs', limit: 3500 }, { name: 'Fuel', limit: 3500 }] },
  { id: 'bg_lifestyle', category: 'Lifestyle', bucket: 'wants', limit: 14000, sub_categories: [{ name: 'Shopping', limit: 9000 }, { name: 'Travel', limit: 5000 }] },
  { id: 'bg_invest', category: 'Investments', bucket: 'savings', limit: 35000, sub_categories: [{ name: 'Index Funds', limit: 35000 }] },
];

const MOCK_GOALS = [
  { id: 'gl_emg', name: 'Emergency Fund', category: 'Safety', target_amount: 600000, current_saved: 420000, target_date: `${now.getFullYear() + 1}-06-30`, expected_return: 6.5, priority: 'high' },
  { id: 'gl_car', name: 'EV Upgrade', category: 'Lifestyle', target_amount: 1200000, current_saved: 310000, target_date: `${now.getFullYear() + 3}-12-31`, expected_return: 11, priority: 'medium' },
];

const MOCK_RECURRING = [
  { id: 'rec_1', name: 'HDFC Home Loan EMI', type: 'expense', category: 'Housing', subcategory: 'EMI', amount: 26500, frequency: 'monthly', next_date: nextDue, active: true },
  { id: 'rec_2', name: 'Airtel Fiber Broadband', type: 'expense', category: 'Housing', subcategory: 'Utilities', amount: 1179, frequency: 'monthly', next_date: nextDue, active: true },
];

const MOCK_CATEGORIES = [
  { id: 'cat_inc', name: 'Income', kind: 'income', bucket: 'savings', sub_categories: ['Salary', 'Dividends', 'Bonus'] },
  { id: 'cat_hou', name: 'Housing', kind: 'expense', bucket: 'needs', sub_categories: ['Rent', 'Utilities', 'Maintenance', 'EMI'] },
  { id: 'cat_foo', name: 'Food', kind: 'expense', bucket: 'needs', sub_categories: ['Groceries', 'Dining', 'Delivery'] },
  { id: 'cat_tra', name: 'Transport', kind: 'expense', bucket: 'needs', sub_categories: ['Cabs', 'Fuel', 'Metro'] },
  { id: 'cat_lif', name: 'Lifestyle', kind: 'expense', bucket: 'wants', sub_categories: ['Shopping', 'Travel', 'Subscriptions'] },
  { id: 'cat_inv', name: 'Investments', kind: 'investment', bucket: 'savings', sub_categories: ['Index Funds', 'PPF', 'Gold'] },
];

const MOCK_FIRE = {
  current_age: 31,
  target_retirement_age: 46,
  life_expectancy: 85,
  monthly_expenses: 78000,
  current_corpus: 2159500,
  monthly_sip: 45000,
  expected_return: 12,
  inflation_rate: 6,
  volatility: 14,
  safe_withdrawal_rate: 3.5,
  simulation_count: 500,
};

const PAGES = [
  { name: 'overview', hash: '#/app/overview' },
  { name: 'ledger', hash: '#/app/ledger' },
  { name: 'budget', hash: '#/app/budget' },
  { name: 'portfolio', hash: '#/app/assets?tab=assets' },
  { name: 'fire', hash: '#/app/fire' },
  { name: 'arthur', hash: '#/app/arthur' },
];

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
  });
  const page = await context.newPage();

  await page.addInitScript(() => {
    localStorage.setItem(
      'pocketfi_ui_prefs_v1',
      JSON.stringify({ theme: 'dark', density: 'cozy', textSize: 'normal', privacyMasked: false })
    );
    localStorage.setItem('pf_reviewed_txs_aarav.mehta@pocketfi.in', JSON.stringify(['tx_1', 'tx_2', 'tx_p1', 'tx_p2']));
  });

  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    const json = (data) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });

    if (url.includes('/auth/me')) return json(MOCK_PROFILE);
    if (url.includes('/accounts')) return json(MOCK_ACCOUNTS);
    if (url.includes('/portfolio/assets') || url.includes('/assets')) return json(MOCK_ASSETS);
    if (url.includes('/portfolio/liabilities') || url.includes('/liabilities')) return json(MOCK_LIABILITIES);
    if (url.includes('/ledger')) return json({ items: MOCK_TRANSACTIONS, total: MOCK_TRANSACTIONS.length });
    if (url.includes('/budget')) return json(MOCK_BUDGETS);
    if (url.includes('/goals')) return json(MOCK_GOALS);
    if (url.includes('/categories')) return json(MOCK_CATEGORIES);
    if (url.includes('/recurring')) return json(MOCK_RECURRING);
    if (url.includes('/exempt')) return json([]);
    if (url.includes('/fire')) return json(MOCK_FIRE);
    return json({ status: 'ok' });
  });

  for (const item of PAGES) {
    const url = `${BASE_URL}/${item.hash}`;
    console.log(`Capturing ${item.name} -> ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const dest = path.join(OUT_DIR, `${item.name}.png`);
    await page.screenshot({ path: dest, fullPage: false });
  }

  await browser.close();
  console.log(`Saved ${PAGES.length} screenshots to ${OUT_DIR}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
