import React, { useState } from 'react';
import { usePocketFi } from '../store/PocketFiContext';
import { CalcId } from '../types';
import { ViewStateGate } from '../components/ui';
import { CALCULATOR_TABS, CalculatorWorkbench } from '../components/CalculatorWorkbench';

export function CalculatorsPage() {
  const { state, dataViewMode, setDataViewMode } = usePocketFi();
  const [active, setActive] = useState<CalcId>('sip');

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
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
          seedExpenses={state.fireFacts.monthlyExpenses}
          seedAge={state.fireFacts.currentAge}
          seedRetireAge={state.fireFacts.targetRetirementAge}
          seedAssets={state.assets.reduce((s, a) => s + a.currentValue, 0)}
          seedLiabilities={state.liabilities.reduce((s, l) => s + l.outstandingBalance, 0)}
        />
      </ViewStateGate>
    </div>
  );
}
