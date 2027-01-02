import { Account, AssetHolding, FireFacts, Liability, Transaction } from '../types';
import { todayISO } from './format';

export type FireOutcomeStatus = 'on_track' | 'tight' | 'shortfall';

export function getFireOutcomeStatus(corpus: number, targetCorpus: number): FireOutcomeStatus {
  if (targetCorpus <= 0) return 'on_track';
  const ratio = corpus / targetCorpus;
  if (ratio >= 1.0) return 'on_track';
  if (ratio >= 0.85) return 'tight';
  return 'shortfall';
}

export interface PortfolioSummary {
  bankCashBalance: number;
  standaloneAccountBalances: number;
  creditCardDebt: number;
  holdingsValue: number;
  investedValue: number;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  debtToAssetRatio: number | null;
}

/**
 * Mirrors backend compute_portfolio_totals:
 * includes active bank/wallet/cash account balances without double-counting
 * accounts already mirrored as holdings (by accountId or lowercased name).
 */
export function computePortfolioSummary(
  accounts: Account[],
  assets: AssetHolding[],
  liabilities: Liability[]
): PortfolioSummary {
  const linkedAccountIds = new Set(assets.map((a) => a.accountId).filter(Boolean));
  const assetNames = new Set(assets.map((a) => a.name.trim().toLowerCase()));
  const liabilityNames = new Set(liabilities.map((l) => l.name.trim().toLowerCase()));

  const holdingsValue = assets.reduce((s, a) => s + a.currentValue, 0);
  const investedValue = assets.reduce((s, a) => s + a.investedValue, 0);

  let bankCashBalance = 0;
  let standaloneAccountBalances = 0;
  let creditCardDebt = 0;

  for (const acc of accounts) {
    const bal = acc.balance ?? 0;
    const isCard = acc.type === 'credit_card';
    if (!isCard && bal > 0) {
      bankCashBalance += bal;
    }
    const nameKey = acc.name.trim().toLowerCase();
    const mirrored = linkedAccountIds.has(acc.id) || assetNames.has(nameKey) || liabilityNames.has(nameKey);
    if (isCard) {
      if (!liabilityNames.has(nameKey) && bal < 0) {
        creditCardDebt += Math.abs(bal);
      }
      continue;
    }
    if (!mirrored && bal > 0) {
      standaloneAccountBalances += bal;
    }
  }

  const totalAssets = holdingsValue + standaloneAccountBalances;
  const totalLiabilities =
    liabilities.reduce((s, l) => s + l.outstandingBalance, 0) + creditCardDebt;
  const netWorth = totalAssets - totalLiabilities;
  const debtToAssetRatio = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : null;

  return {
    bankCashBalance,
    standaloneAccountBalances,
    creditCardDebt,
    holdingsValue,
    investedValue,
    totalAssets,
    totalLiabilities,
    netWorth,
    debtToAssetRatio,
  };
}

/**
 * Applies (direction=1) or reverses (direction=-1) a transaction's balance
 * effect on linked accounts (opening_balance + income - expense + net_transfers).
 */
export function applyTxBalanceDelta(
  accounts: Account[],
  tx: Transaction,
  direction: 1 | -1 = 1
): Account[] {
  const amt = tx.amount ?? 0;
  if (!amt) return accounts;
  return accounts.map((acc) => {
    let delta = 0;
    if (tx.type === 'income' && acc.id === tx.accountId) {
      delta = amt * direction;
    } else if (tx.type === 'expense' && acc.id === tx.accountId) {
      delta = -amt * direction;
    } else if (tx.type === 'transfer') {
      if (acc.id === tx.accountId) delta -= amt * direction;
      if (tx.toAccountId && acc.id === tx.toAccountId) delta += amt * direction;
    }
    if (delta === 0) return acc;
    return {
      ...acc,
      balance: Number((acc.balance + delta).toFixed(2)),
      lastUpdated: todayISO(),
    };
  });
}

export interface FirePoint {
  age: number;
  year: number;
  p10: number; // Conservative
  p50: number; // Most likely
  p90: number; // Optimistic
}

export interface FireSimulationResult {
  successRate: number; // % hitting target corpus by target retirement age
  postRetirementSurvivalRate: number; // % staying positive until life expectancy
  targetFireCorpus: number;
  projectedMedianAtRetirement: number;
  projectedP10AtRetirement: number;
  projectedP90AtRetirement: number;
  yearsToRetirement: number;
  depletionAgeP10: number | null;
  fanSeries: FirePoint[];
  outcomes: {
    label: string;
    percentile: string;
    corpusAtRetirement: number;
    corpusAtLifeExpectancy: number;
    monthlyPassiveIncome: number;
    status: 'on_track' | 'tight' | 'shortfall';
    summary: string;
  }[];
}

// Seeded PRNG (Mulberry32) so slider edits feel crisp and reproducible
function mulberry32(seed: number): () => number {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function boxMuller(rand: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function runFireMonteCarlo(facts: FireFacts): FireSimulationResult {
  const yearsToRetirement = Math.max(1, facts.targetRetirementAge - facts.currentAge);
  const totalYears = Math.max(yearsToRetirement + 1, facts.lifeExpectancy - facts.currentAge);
  const sims = Math.max(100, Math.min(2000, Math.round(facts.simulationCount)));
  const mu = facts.expectedReturn / 100;
  const inf = facts.inflationRate / 100;
  const sigma = facts.volatility / 100;
  const swr = Math.max(0.02, facts.safeWithdrawalRate / 100);

  // Target corpus in future rupees at retirement age
  const annualExpToday = facts.monthlyExpenses * 12;
  const annualExpAtRetirement = annualExpToday * Math.pow(1 + inf, yearsToRetirement);
  const targetFireCorpus = annualExpAtRetirement / swr;

  const seed = Math.round(
    facts.currentAge * 17 +
      facts.targetRetirementAge * 31 +
      facts.currentCorpus * 0.001 +
      facts.monthlySip * 0.1 +
      facts.expectedReturn * 100 +
      facts.volatility * 13
  );
  const rand = mulberry32(seed || 42);

  // Store values by year index
  const yearlyBuckets: number[][] = Array.from({ length: totalYears + 1 }, () => []);
  let hitTargetCount = 0;
  let survivedCount = 0;
  const baseYear = new Date().getFullYear();

  for (let s = 0; s < sims; s++) {
    let corpus = facts.currentCorpus;
    let annualSip = facts.monthlySip * 12;
    let annualDraw = annualExpToday;
    yearlyBuckets[0].push(corpus);

    for (let y = 1; y <= totalYears; y++) {
      const shock = boxMuller(rand);
      const annualReturn = mu - 0.5 * sigma * sigma + sigma * shock;
      const growthFactor = Math.max(0.55, Math.exp(annualReturn));

      if (y <= yearsToRetirement) {
        corpus = corpus * growthFactor + annualSip;
        annualSip *= 1 + Math.min(inf, 0.07); // modest annual SIP step-up with inflation
        if (y === yearsToRetirement && corpus >= targetFireCorpus) {
          hitTargetCount++;
        }
      } else {
        annualDraw = annualExpToday * Math.pow(1 + inf, y);
        corpus = Math.max(0, corpus * growthFactor - annualDraw);
      }

      yearlyBuckets[y].push(corpus);
    }

    if (corpus > 0) survivedCount++;
  }

  const fanSeries: FirePoint[] = yearlyBuckets.map((vals, y) => {
    const sorted = vals.slice().sort((a, b) => a - b);
    return {
      age: facts.currentAge + y,
      year: baseYear + y,
      p10: Math.round(percentile(sorted, 0.1)),
      p50: Math.round(percentile(sorted, 0.5)),
      p90: Math.round(percentile(sorted, 0.9)),
    };
  });

  const retPoint = fanSeries[yearsToRetirement] ?? fanSeries[fanSeries.length - 1];
  const endPoint = fanSeries[fanSeries.length - 1];

  const depletionPoint = fanSeries.find((pt, idx) => idx > yearsToRetirement && pt.p10 <= 0);
  const statusFor = (val: number): FireOutcomeStatus =>
    getFireOutcomeStatus(val, targetFireCorpus);

  return {
    successRate: Number(((hitTargetCount / sims) * 100).toFixed(1)),
    postRetirementSurvivalRate: Number(((survivedCount / sims) * 100).toFixed(1)),
    targetFireCorpus: Math.round(targetFireCorpus),
    projectedMedianAtRetirement: retPoint.p50,
    projectedP10AtRetirement: retPoint.p10,
    projectedP90AtRetirement: retPoint.p90,
    yearsToRetirement,
    depletionAgeP10: depletionPoint ? depletionPoint.age : null,
    fanSeries,
    outcomes: [
      {
        label: 'Conservative Path',
        percentile: '10th percentile',
        corpusAtRetirement: retPoint.p10,
        corpusAtLifeExpectancy: endPoint.p10,
        monthlyPassiveIncome: Math.round((retPoint.p10 * swr) / 12),
        status: statusFor(retPoint.p10),
        summary: depletionPoint
          ? `Sequence-of-returns risk draws down the buffer around age ${depletionPoint.age}. Consider +10% SIP or flexible spending.`
          : `Even under sustained muted returns, corpus stays positive through age ${facts.lifeExpectancy}.`,
      },
      {
        label: 'Most Likely Path',
        percentile: '50th percentile (Median)',
        corpusAtRetirement: retPoint.p50,
        corpusAtLifeExpectancy: endPoint.p50,
        monthlyPassiveIncome: Math.round((retPoint.p50 * swr) / 12),
        status: statusFor(retPoint.p50),
        summary: `Tracks near your target FIRE corpus of ₹${Math.round(targetFireCorpus / 1_00_000) / 100} Cr with steady annual step-ups.`,
      },
      {
        label: 'Optimistic Path',
        percentile: '90th percentile',
        corpusAtRetirement: retPoint.p90,
        corpusAtLifeExpectancy: endPoint.p90,
        monthlyPassiveIncome: Math.round((retPoint.p90 * swr) / 12),
        status: statusFor(retPoint.p90),
        summary: `Strong equity compounding opens an earlier retirement window or legacy buffer beyond age ${facts.lifeExpectancy}.`,
      },
    ],
  };
}

export function computeRequiredMonthlySIP(
  targetAmount: number,
  currentSaved: number,
  monthsRemaining: number,
  annualReturnPct: number
): number {
  const n = Math.max(1, monthsRemaining);
  const r = annualReturnPct / 100 / 12;
  const futureOfCurrent = currentSaved * Math.pow(1 + r, n);
  const gap = targetAmount - futureOfCurrent;
  if (gap <= 0) return 0;
  if (r === 0) return Math.ceil(gap / n);
  return Math.ceil((gap * r) / (Math.pow(1 + r, n) - 1));
}

export function computeEMI(principal: number, annualRatePct: number, tenureMonths: number): number {
  if (principal <= 0 || tenureMonths <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  if (r === 0) return Math.round(principal / tenureMonths);
  const factor = Math.pow(1 + r, tenureMonths);
  return Math.round((principal * r * factor) / (factor - 1));
}

export function parseIndianBankSms(raw: string): {
  type: 'income' | 'expense' | 'transfer';
  amount: number;
  merchant: string;
  date: string;
  accountHint: string;
  category: string;
  subCategory: string;
  notes: string;
} | null {
  const text = raw.trim();
  if (!text) return null;

  // Amount match: Rs. 1,245.50 / INR 2400 / ₹12,500
  const amountMatch = text.match(/(?:rs\.?|inr|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
  const amount = amountMatch ? Math.round(parseFloat(amountMatch[1].replace(/,/g, ''))) : 0;

  const isCredit = /\b(credited|received|deposited|refund|salary)\b/i.test(text);
  const isTransfer = /\b(transferred to self|own account|imps transfer to self)\b/i.test(text);
  const type: 'income' | 'expense' | 'transfer' = isTransfer
    ? 'transfer'
    : isCredit
      ? 'income'
      : 'expense';

  // Merchant extraction
  let merchant = '';
  const atMatch = text.match(/(?:at|to|towards|by)\s+([A-Za-z0-9 &._'-]{2,32})(?:\s+on|\s+ref|\s+upi|\.|$)/i);
  if (atMatch) merchant = atMatch[1].trim();
  if (!merchant) merchant = type === 'income' ? 'Bank Credit' : 'UPI / Card Payment';

  // Category & Sub-Category inference
  const low = `${merchant} ${text}`.toLowerCase();
  let category = type === 'income' ? 'Income' : type === 'transfer' ? 'Investments' : 'Food';
  let subCategory = type === 'income' ? 'Monthly Salary' : type === 'transfer' ? 'Index Funds' : 'Groceries';
  if (type === 'expense') {
    if (/instamart|blinkit|bigbasket|zepto|dmart/.test(low)) {
      category = 'Food';
      subCategory = 'Groceries';
    } else if (/swiggy|zomato/.test(low)) {
      category = 'Food';
      subCategory = 'Delivery';
    } else if (/cafe|coffee|restaurant|starbucks|third wave/.test(low)) {
      category = 'Food';
      subCategory = 'Dining';
    } else if (/uber|ola|rapido/.test(low)) {
      category = 'Transport';
      subCategory = 'Cabs';
    } else if (/metro|rail/.test(low)) {
      category = 'Transport';
      subCategory = 'Metro';
    } else if (/petrol|fuel|hpcl|bpcl|iocl/.test(low)) {
      category = 'Transport';
      subCategory = 'Fuel';
    } else if (/airtel|jio|bescom|electric|broadband/.test(low)) {
      category = 'Housing';
      subCategory = 'Utilities';
    } else if (/amazon|myntra|flipkart/.test(low)) {
      category = 'Lifestyle';
      subCategory = 'Shopping';
    }
  } else if (type === 'income') {
    if (/dividend/.test(low)) subCategory = 'Stock Dividends';
    else if (/bonus/.test(low)) subCategory = 'Variable Bonus';
    else if (/freelance|consult/.test(low)) subCategory = 'Consulting';
  }

  // Date extraction (DD-MM-YY or DD/MM/YYYY)
  let date = todayISO();
  const dateMatch = text.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dateMatch) {
    const dd = dateMatch[1].padStart(2, '0');
    const mm = dateMatch[2].padStart(2, '0');
    const yyyy = dateMatch[3].length === 2 ? `20${dateMatch[3]}` : dateMatch[3];
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      date = `${yyyy}-${mm}-${dd}`;
    }
  }

  // Last 4 digits hint
  const acctMatch = text.match(/(?:a\/c|acct|card|ending)\s*[x*]*([0-9]{4})/i);
  const accountHint = acctMatch ? acctMatch[1] : '';

  return {
    type,
    amount,
    merchant,
    date,
    accountHint,
    category,
    subCategory,
    notes: text.slice(0, 140),
  };
}
