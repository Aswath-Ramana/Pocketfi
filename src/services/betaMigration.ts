import { PocketFiState } from '../types';
import { INITIAL_STATE } from '../mocks/seedData';
import { apiRequest } from './api/client';
import { ENDPOINTS } from './api/endpoints';

export const BETA_STATE_KEY = 'pocketfi_state_v2';
export const BETA_BACKUP_KEY = 'pocketfi_beta_backup_v2';
export const BETA_MIGRATED_KEY = 'pocketfi_beta_migrated_v1';

export interface BetaMigrationAssessment {
  hasBetaData: boolean;
  alreadyMigrated: boolean;
  isSeedOnly: boolean;
  counts: {
    accounts: number;
    transactions: number;
    assets: number;
    liabilities: number;
    budgets: number;
    goals: number;
  };
}

export interface BetaMigrationResult {
  backupKey: string;
  migrated: Record<string, number>;
  failed: number;
}

const SEED_ACCOUNT_IDS = new Set(INITIAL_STATE.accounts.map((a) => a.id));
const SEED_TX_IDS = new Set(INITIAL_STATE.transactions.map((t) => t.id));
const SEED_GOAL_IDS = new Set(INITIAL_STATE.goals.map((g) => g.id));

function readBetaState(): Partial<PocketFiState> | null {
  try {
    const raw = localStorage.getItem(BETA_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<PocketFiState>) : null;
  } catch {
    return null;
  }
}

export function ensureBetaBackup(): void {
  try {
    const raw = localStorage.getItem(BETA_STATE_KEY);
    if (raw && !localStorage.getItem(BETA_BACKUP_KEY)) {
      localStorage.setItem(BETA_BACKUP_KEY, raw);
    }
  } catch {
    // Non-fatal
  }
}

export function assessBetaLocalData(): BetaMigrationAssessment {
  const alreadyMigrated = Boolean(localStorage.getItem(BETA_MIGRATED_KEY));
  const parsed = readBetaState();
  if (!parsed) {
    return {
      hasBetaData: false,
      alreadyMigrated,
      isSeedOnly: true,
      counts: { accounts: 0, transactions: 0, assets: 0, liabilities: 0, budgets: 0, goals: 0 },
    };
  }

  ensureBetaBackup();

  const customAccounts = (parsed.accounts ?? []).filter((a) => !SEED_ACCOUNT_IDS.has(a.id));
  const customTxs = (parsed.transactions ?? []).filter((t) => !SEED_TX_IDS.has(t.id));
  const customGoals = (parsed.goals ?? []).filter((g) => !SEED_GOAL_IDS.has(g.id));
  const assets = parsed.assets ?? [];
  const liabilities = parsed.liabilities ?? [];
  const budgets = parsed.budgets ?? [];

  const isSeedOnly =
    customAccounts.length === 0 && customTxs.length === 0 && customGoals.length === 0;

  return {
    hasBetaData: !isSeedOnly,
    alreadyMigrated,
    isSeedOnly,
    counts: {
      accounts: customAccounts.length,
      transactions: customTxs.length,
      assets: assets.length,
      liabilities: liabilities.length,
      budgets: budgets.length,
      goals: customGoals.length,
    },
  };
}

export async function migrateBetaDataToAccount(): Promise<BetaMigrationResult> {
  ensureBetaBackup();
  const parsed = readBetaState();
  if (!parsed) {
    return { backupKey: BETA_BACKUP_KEY, migrated: {}, failed: 0 };
  }

  const migrated = { accounts: 0, transactions: 0, assets: 0, liabilities: 0, goals: 0 };
  let failed = 0;

  const customAccounts = (parsed.accounts ?? []).filter((a) => !SEED_ACCOUNT_IDS.has(a.id));
  for (const acc of customAccounts) {
    try {
      await apiRequest(ENDPOINTS.ACCOUNTS.CREATE, { method: 'POST', body: acc });
      migrated.accounts += 1;
    } catch {
      failed += 1;
    }
  }

  const customTxs = (parsed.transactions ?? []).filter((t) => !SEED_TX_IDS.has(t.id));
  if (customTxs.length > 0) {
    try {
      await apiRequest(ENDPOINTS.LEDGER.BULK, {
        method: 'POST',
        body: { transactions: customTxs },
      });
      migrated.transactions = customTxs.length;
    } catch {
      failed += customTxs.length;
    }
  }

  for (const asset of parsed.assets ?? []) {
    try {
      await apiRequest(ENDPOINTS.PORTFOLIO.ASSETS, { method: 'POST', body: asset });
      migrated.assets += 1;
    } catch {
      failed += 1;
    }
  }

  for (const liability of parsed.liabilities ?? []) {
    try {
      await apiRequest(ENDPOINTS.PORTFOLIO.LIABILITIES, { method: 'POST', body: liability });
      migrated.liabilities += 1;
    } catch {
      failed += 1;
    }
  }

  const customGoals = (parsed.goals ?? []).filter((g) => !SEED_GOAL_IDS.has(g.id));
  for (const goal of customGoals) {
    try {
      await apiRequest(ENDPOINTS.GOALS.CREATE, { method: 'POST', body: goal });
      migrated.goals += 1;
    } catch {
      failed += 1;
    }
  }

  if (failed === 0) {
    try {
      localStorage.setItem(
        BETA_MIGRATED_KEY,
        JSON.stringify({ migratedAt: new Date().toISOString(), migrated })
      );
    } catch {
      // Non-fatal
    }
  }

  return { backupKey: BETA_BACKUP_KEY, migrated, failed };
}
