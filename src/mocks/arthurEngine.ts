import { ArthurMessage, PocketFiState } from '../types';
import { formatINR } from '../utils/format';

export const ARTHUR_QUICK_PROMPTS = [
  'Analyze my savings rate and suggest one cut',
  'Log a ₹1,250 dinner expense on Regalia card',
  'Create a ₹5 L laptop & home office goal',
  'How do I reach FIRE 2 years earlier?',
];

export function generateArthurReply(prompt: string, state: PocketFiState): ArthurMessage {
  const q = prompt.toLowerCase();
  const idBase = `msg_${Date.now()}`;
  const totalAssets = state.assets.reduce((s, a) => s + a.currentValue, 0);
  const totalLiabilities = state.liabilities.reduce((s, l) => s + l.outstandingBalance, 0);
  const netWorth = totalAssets - totalLiabilities;

  const decTxs = state.transactions.filter((t) => t.date.startsWith('2026-12') && !t.exempt);
  const decIncome = decTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const decExpense = decTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const savingsRate = decIncome > 0 ? Math.round(((decIncome - decExpense) / decIncome) * 100) : 0;

  if (q.includes('log') || q.includes('dinner') || q.includes('add expense') || q.includes('coffee') || q.includes('transaction')) {
    const amountMatch = prompt.match(/([0-9][0-9,]*)/);
    const amount = amountMatch ? Math.max(100, parseInt(amountMatch[1].replace(/,/g, ''), 10)) : 1250;
    const account = state.accounts.find((a) => a.type === 'credit_card') ?? state.accounts[0];
    return {
      id: idBase,
      role: 'assistant',
      content:
        'I drafted a transaction entry based on your prompt. Nothing has been added to your Ledger yet—review the category, sub-category, and amount, then click Approve.',
      timestamp: new Date().toISOString(),
      proposals: [
        {
          id: `prop_${Date.now()}_tx`,
          type: 'add_transaction',
          title: `Add Food → Dining expense of ${formatINR(amount)}`,
          summary: `Logs expense under ${account?.name ?? 'Default Account'} dated 2026-12-27.`,
          impactLabel: `-${formatINR(amount)} cash flow`,
          status: 'pending',
          payload: {
            type: 'expense',
            amount,
            merchant: q.includes('coffee') ? 'Cafe Coffee Run' : 'Dinner Out',
            category: 'Food',
            subCategory: 'Dining',
            accountId: account?.id ?? 'acc_hdfc',
            date: '2026-12-27',
            notes: 'Drafted by Arthur AI',
          },
        },
      ],
    };
  }

  if (q.includes('goal') || q.includes('laptop') || q.includes('office') || q.includes('car') || q.includes('save for')) {
    const amount = q.includes('laptop') || q.includes('office') ? 500000 : 1000000;
    const name = q.includes('laptop') || q.includes('office') ? 'Home Office & Laptop Upgrade' : 'New Milestone Fund';
    return {
      id: idBase,
      role: 'assistant',
      content:
        'I structured a new goal with a realistic return assumption for short-to-medium horizon debt funds. Approve to add it directly to your Goals board.',
      timestamp: new Date().toISOString(),
      proposals: [
        {
          id: `prop_${Date.now()}_goal`,
          type: 'create_goal',
          title: `Create goal: ${name}`,
          summary: `Target ${formatINR(amount)} by Dec 2028 using low-volatility debt/arbitrage funds (7.0% expected return).`,
          impactLabel: `Target ${formatINR(amount)}`,
          status: 'pending',
          payload: {
            name,
            category: 'Lifestyle',
            targetAmount: amount,
            currentSaved: 50000,
            targetDate: '2028-12-01',
            expectedReturn: 7.0,
            priority: 'medium',
            linkedAssetCategory: 'debt',
          },
        },
      ],
    };
  }

  if (q.includes('fire') || q.includes('retire') || q.includes('earlier') || q.includes('sip')) {
    const newSip = state.fireFacts.monthlySip + 15000;
    return {
      id: idBase,
      role: 'assistant',
      content:
        `Your current corpus is ${formatINR(state.fireFacts.currentCorpus)} with a ${formatINR(state.fireFacts.monthlySip)} monthly SIP targeting retirement at age ${state.fireFacts.targetRetirementAge}. Stepping up your SIP by ₹15,000/month meaningfully compresses the timeline and buffers Conservative-path volatility.`,
      timestamp: new Date().toISOString(),
      highlights: [
        { label: 'Current Net Worth', value: formatINR(netWorth) },
        { label: 'Current SIP', value: `${formatINR(state.fireFacts.monthlySip)}/mo` },
        { label: 'Proposed SIP', value: `${formatINR(newSip)}/mo` },
      ],
      proposals: [
        {
          id: `prop_${Date.now()}_fire`,
          type: 'update_fire_sip',
          title: `Increase FIRE monthly SIP to ${formatINR(newSip)}`,
          summary: 'Updates your Monte Carlo planner assumptions immediately so you can compare updated survival probabilities.',
          impactLabel: '+₹15,000 / mo SIP',
          status: 'pending',
          payload: { monthlySip: newSip },
        },
      ],
    };
  }

  // Default cashflow / savings analysis targeting Lifestyle -> Shopping sub-category
  const lifestyleBudget = state.budgets.find((b) => b.category === 'Lifestyle');
  const shoppingSub = lifestyleBudget?.subCategories?.find((s) => s.name === 'Shopping');
  const nextShopLimit = Math.max(6000, (shoppingSub?.limit ?? 12000) - 2000);
  return {
    id: idBase,
    role: 'assistant',
    content: `In December 2026 you recorded ${formatINR(decIncome)} income and ${formatINR(decExpense)} core expenses (a ${savingsRate}% savings rate before investments). Trimming your Lifestyle → Shopping sub-category by ₹2,000 frees up ₹24,000 annually for goal SIPs without affecting fixed Needs.`,
    timestamp: new Date().toISOString(),
    highlights: [
      { label: 'Net Worth', value: formatINR(netWorth) },
      { label: 'Dec Savings Rate', value: `${savingsRate}%` },
      { label: 'Annual Freed Cash', value: '₹24,000' },
    ],
    proposals: [
      {
        id: `prop_${Date.now()}_budget`,
        type: 'update_budget',
        title: `Set Lifestyle → Shopping cap to ${formatINR(nextShopLimit)}`,
        summary: 'Tightens discretionary Shopping sub-category limit while preserving room for essentials.',
        impactLabel: '-₹2,000 / mo limit',
        status: 'pending',
        payload: { category: 'Lifestyle', subCategory: 'Shopping', limit: nextShopLimit, bucket: 'wants' },
      },
    ],
  };
}
