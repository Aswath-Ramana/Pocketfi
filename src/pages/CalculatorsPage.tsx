import React, { useMemo, useState } from 'react';
import { usePocketFi } from '../store/PocketFiContext';
import { CalcId } from '../types';
import { ViewStateGate } from '../components/ui';
import { CALCULATOR_TABS, CalculatorWorkbench } from '../components/CalculatorWorkbench';
import { computePortfolioSummary } from '../utils/finance';

export function CalculatorsPage() {
  const { state, dataViewMode, setDataViewMode } = usePocketFi();
  const [active, setActive] = useState<CalcId>('sip');

  const portfolio = useMemo(
    () => computePortfolioSummary(state.accounts, state.assets, state.liabilities),
    [state.accounts, state.assets, state.liabilities]
  );

  const hasLivePortfolio = portfolio.totalAssets > 0 || portfolio.totalLiabilities > 0;
  const recentTxIncome = useMemo(
    () => state.transactions.filter((t) => t.type === 'income' && !t.exempt).reduce((s, t) => s + t.amount, 0),
    [state.transactions]
  );
  const recentTxExpense = useMemo(
    () => state.transactions.filter((t) => t.type === 'expense' && !t.exempt).reduce((s, t) => s + t.amount, 0),
    [state.transactions]
  );
  const monthsWithTx = useMemo(
    () => Math.max(1, new Set(state.transactions.map((t) => t.date.slice(0, 7))).size),
    [state.transactions]
  );
  const totalMonthlyEmi = useMemo(
    () => state.liabilities.filter((l) => l.type !== 'credit_card').reduce((s, l) => s + l.emi, 0),
    [state.liabilities]
  );
  const avgIncome = recentTxIncome > 0 ? Math.round(recentTxIncome / monthsWithTx) : undefined;
  const avgExpense = recentTxExpense > 0 ? Math.round(recentTxExpense / monthsWithTx) : undefined;

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      <div className="space-y-2">
        <div className="relative">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 pr-6">
            {CALCULATOR_TABS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActive(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active === c.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-[#f8f9fa] dark:from-[#090d12] to-transparent" />
        </div>
        {!hasLivePortfolio && !avgIncome && (
          <div className="flex justify-start">
            <span className="shrink-0 whitespace-nowrap text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60">
              Sample assumptions
            </span>
          </div>
        )}
      </div>

      <ViewStateGate
        mode={dataViewMode}
        isEmpty={false}
        emptyTitle="No calculator selected"
        emptyDescription="Pick a financial calculator above to start modeling scenarios."
        emptyActionLabel="Open SIP Calculator"
        onEmptyAction={() => {
          setActive('sip');
          setDataViewMode('ready');
        }}
        onRetry={() => setDataViewMode('ready')}
      >
        <CalculatorWorkbench
          active={active}
          seedExpenses={avgExpense ?? state.fireFacts.monthlyExpenses}
          seedAge={state.fireFacts.currentAge}
          seedRetireAge={state.fireFacts.targetRetirementAge}
          seedAssets={hasLivePortfolio ? portfolio.totalAssets : undefined}
          seedLiabilities={hasLivePortfolio ? portfolio.totalLiabilities : undefined}
          seedIncome={avgIncome}
          seedEmi={totalMonthlyEmi > 0 ? totalMonthlyEmi : undefined}
        />
      </ViewStateGate>
    </div>
  );
}
