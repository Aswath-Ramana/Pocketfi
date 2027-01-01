import { AssetHolding, BudgetCategory, FireFacts, Goal, ImportRecord, Liability } from '../../types';
import { runFireMonteCarlo } from '../../utils/finance';
import { apiRequest } from './client';
import { ENDPOINTS } from './endpoints';
import {
  mapAssetFromApi,
  mapBudgetFromApi,
  mapGoalFromApi,
  mapLiabilityFromApi,
} from './mappers';

export const portfolioGoalsApi = {
  async listAssets(): Promise<AssetHolding[]> {
    const res = await apiRequest<Record<string, unknown>[] | { assets: Record<string, unknown>[] }>(
      ENDPOINTS.PORTFOLIO.ASSETS
    );
    const rows = Array.isArray(res) ? res : res.assets ?? [];
    return rows.map(mapAssetFromApi);
  },

  async upsertAsset(asset: AssetHolding): Promise<AssetHolding> {
    const isExisting = asset.id && !asset.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.PORTFOLIO.ASSET_ITEM(asset.id) : ENDPOINTS.PORTFOLIO.ASSETS,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: asset,
      }
    );
    return mapAssetFromApi(res);
  },

  async deleteAsset(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.PORTFOLIO.ASSET_ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async commitBulkAssets(holdings: AssetHolding[], importRec: ImportRecord) {
    const res = await apiRequest<{ holdings?: Record<string, unknown>[] }>(
      ENDPOINTS.PORTFOLIO.ASSETS_BULK,
      {
        method: 'POST',
        body: { holdings, import_record: importRec },
      }
    );
    return {
      holdings: Array.isArray(res?.holdings) ? res.holdings.map(mapAssetFromApi) : holdings,
      importRec,
    };
  },

  async listLiabilities(): Promise<Liability[]> {
    const res = await apiRequest<Record<string, unknown>[] | { liabilities: Record<string, unknown>[] }>(
      ENDPOINTS.PORTFOLIO.LIABILITIES
    );
    const rows = Array.isArray(res) ? res : res.liabilities ?? [];
    return rows.map(mapLiabilityFromApi);
  },

  async upsertLiability(liability: Liability): Promise<Liability> {
    const isExisting = liability.id && !liability.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.PORTFOLIO.LIABILITY_ITEM(liability.id) : ENDPOINTS.PORTFOLIO.LIABILITIES,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: liability,
      }
    );
    return mapLiabilityFromApi(res);
  },

  async deleteLiability(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.PORTFOLIO.LIABILITY_ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async listGoals(): Promise<Goal[]> {
    const res = await apiRequest<Record<string, unknown>[] | { goals: Record<string, unknown>[] }>(
      ENDPOINTS.GOALS.LIST
    );
    const rows = Array.isArray(res) ? res : res.goals ?? [];
    return rows.map(mapGoalFromApi);
  },

  async upsertGoal(goal: Goal): Promise<Goal> {
    const isExisting = goal.id && !goal.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.GOALS.ITEM(goal.id) : ENDPOINTS.GOALS.CREATE,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: goal,
      }
    );
    return mapGoalFromApi(res);
  },

  async deleteGoal(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.GOALS.ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async listBudgets(): Promise<BudgetCategory[]> {
    const res = await apiRequest<Record<string, unknown>[] | { budgets: Record<string, unknown>[] }>(
      ENDPOINTS.BUDGET.LIST
    );
    const rows = Array.isArray(res) ? res : res.budgets ?? [];
    return rows.map(mapBudgetFromApi);
  },

  async upsertBudget(budget: BudgetCategory): Promise<BudgetCategory> {
    const isExisting = budget.id && !budget.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.BUDGET.ITEM(budget.id) : ENDPOINTS.BUDGET.LIST,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: budget,
      }
    );
    return mapBudgetFromApi(res);
  },

  async deleteBudget(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.BUDGET.ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async fetchFireFacts(): Promise<Partial<FireFacts>> {
    // Backend fire router only exposes POST /fire/monte-carlo (no /fire/facts endpoint yet)
    return {};
  },

  async updateFireFacts(patch: Partial<FireFacts>): Promise<Partial<FireFacts>> {
    return patch;
  },

  async simulateFire(facts: FireFacts) {
    try {
      return await apiRequest<ReturnType<typeof runFireMonteCarlo>>(ENDPOINTS.FIRE.MONTE_CARLO, {
        method: 'POST',
        body: {
          current_age: facts.currentAge,
          retirement_age: facts.targetRetirementAge,
          monthly_expenses: facts.monthlyExpenses,
          monthly_savings: facts.monthlySip,
          current_corpus: facts.currentCorpus,
          expected_return_pct: facts.expectedReturn,
          inflation_pct: facts.inflationRate,
          safe_withdrawal_pct: facts.safeWithdrawalRate,
        },
      });
    } catch {
      return runFireMonteCarlo(facts);
    }
  },
};
