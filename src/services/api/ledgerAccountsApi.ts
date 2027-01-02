import {
  Account,
  CategoryDef,
  ExemptRule,
  ImportConfidence,
  ImportNature,
  ImportRecord,
  ImportReviewTxRow,
  RecurringEntry,
  Transaction,
} from '../../types';
import { MERCHANT_NORMALIZATION_RULES } from '../../mocks/marketingData';
import { parseIndianBankSms } from '../../utils/finance';
import { apiRequest } from './client';
import { ENDPOINTS } from './endpoints';
import {
  mapAccountFromApi,
  mapCategoryFromApi,
  mapExemptRuleFromApi,
  mapRecurringFromApi,
  mapTransactionFromApi,
} from './mappers';

export function normalizeStatementMerchant(rawNarration: string): {
  normalizedMerchant: string;
  matchedRule: boolean;
  suggestedCategory?: string;
  suggestedSubCategory?: string;
  suggestedNature?: ImportNature;
} {
  const cleaned = rawNarration
    .replace(/\b(upi|imps|neft|rtgs|pos|ref\s*\w+|xx\d+)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const hit = MERCHANT_NORMALIZATION_RULES.find((r) => r.pattern.test(rawNarration));
  if (hit) {
    return {
      normalizedMerchant: cleaned.length >= 4 && cleaned.length <= 36 ? cleaned : hit.merchant,
      matchedRule: true,
      suggestedCategory: hit.category,
      suggestedSubCategory: hit.subCategory,
      suggestedNature: hit.nature,
    };
  }
  return {
    normalizedMerchant: cleaned || rawNarration.trim() || 'Imported Entry',
    matchedRule: false,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ledgerAccountsApi = {
  async listAccounts(): Promise<Account[]> {
    const res = await apiRequest<Record<string, unknown>[] | { accounts: Record<string, unknown>[] }>(
      ENDPOINTS.ACCOUNTS.LIST
    );
    const rows = Array.isArray(res) ? res : res.accounts ?? [];
    return rows.map(mapAccountFromApi);
  },

  async upsertAccount(account: Account): Promise<Account> {
    const isExisting = Boolean(account.id && UUID_RE.test(account.id));
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.ACCOUNTS.ITEM(account.id) : ENDPOINTS.ACCOUNTS.CREATE,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: account,
      }
    );
    return mapAccountFromApi(res);
  },

  async deleteAccount(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.ACCOUNTS.ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async listTransactions(): Promise<Transaction[]> {
    const pageSize = 1000;
    const maxPages = 10;
    const allRows: Record<string, unknown>[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const res = await apiRequest<
        | Record<string, unknown>[]
        | { items?: Record<string, unknown>[]; transactions?: Record<string, unknown>[]; total?: number }
      >(`${ENDPOINTS.LEDGER.LIST}?period=all&limit=${pageSize}&page=${page}`);
      if (Array.isArray(res)) {
        allRows.push(...res);
        break;
      }
      const rows = res.items ?? res.transactions ?? [];
      allRows.push(...rows);
      const total = typeof res.total === 'number' ? res.total : allRows.length;
      if (rows.length === 0 || allRows.length >= total) {
        break;
      }
    }
    return allRows.map(mapTransactionFromApi);
  },

  async upsertTransaction(tx: Transaction): Promise<Transaction> {
    const isExisting = Boolean(tx.id && UUID_RE.test(tx.id));
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.LEDGER.ITEM(tx.id) : ENDPOINTS.LEDGER.CREATE,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: tx,
      }
    );
    return mapTransactionFromApi(res);
  },

  async deleteTransaction(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.LEDGER.ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async commitBulkTransactions(txs: Transaction[], importRec: ImportRecord) {
    const res = await apiRequest<{ transactions?: Record<string, unknown>[] }>(ENDPOINTS.LEDGER.BULK, {
      method: 'POST',
      body: { transactions: txs, import_record: importRec },
    });
    return {
      txs: Array.isArray(res?.transactions) ? res.transactions.map(mapTransactionFromApi) : txs,
      importRec,
    };
  },

  async listCategories(): Promise<CategoryDef[]> {
    const res = await apiRequest<Record<string, unknown>[] | { categories: Record<string, unknown>[] }>(
      ENDPOINTS.LEDGER.CATEGORIES
    );
    const rows = Array.isArray(res) ? res : res.categories ?? [];
    return rows.map(mapCategoryFromApi);
  },

  async upsertCategory(cat: CategoryDef): Promise<CategoryDef> {
    const isExisting = cat.id && !cat.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.LEDGER.CATEGORY_ITEM(cat.id) : ENDPOINTS.LEDGER.CATEGORIES,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: cat,
      }
    );
    return mapCategoryFromApi(res);
  },

  async deleteCategory(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.LEDGER.CATEGORY_ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async listRecurring(): Promise<RecurringEntry[]> {
    const res = await apiRequest<Record<string, unknown>[] | { recurring: Record<string, unknown>[] }>(
      ENDPOINTS.LEDGER.RECURRING
    );
    const rows = Array.isArray(res) ? res : res.recurring ?? [];
    return rows.map(mapRecurringFromApi);
  },

  async upsertRecurring(rec: RecurringEntry): Promise<RecurringEntry> {
    const isExisting = rec.id && !rec.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.LEDGER.RECURRING_ITEM(rec.id) : ENDPOINTS.LEDGER.RECURRING,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: rec,
      }
    );
    return mapRecurringFromApi(res);
  },

  async deleteRecurring(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.LEDGER.RECURRING_ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async listExemptRules(): Promise<ExemptRule[]> {
    const res = await apiRequest<Record<string, unknown>[] | { rules: Record<string, unknown>[] }>(
      ENDPOINTS.LEDGER.EXEMPT_RULES
    );
    const rows = Array.isArray(res) ? res : res.rules ?? [];
    return rows.map(mapExemptRuleFromApi);
  },

  async upsertExemptRule(rule: ExemptRule): Promise<ExemptRule> {
    const isExisting = rule.id && !rule.id.startsWith('tmp_');
    const res = await apiRequest<Record<string, unknown>>(
      isExisting ? ENDPOINTS.LEDGER.EXEMPT_RULE_ITEM(rule.id) : ENDPOINTS.LEDGER.EXEMPT_RULES,
      {
        method: isExisting ? 'PUT' : 'POST',
        body: rule,
      }
    );
    return mapExemptRuleFromApi(res);
  },

  async deleteExemptRule(id: string): Promise<{ deletedId: string }> {
    await apiRequest(ENDPOINTS.LEDGER.EXEMPT_RULE_ITEM(id), { method: 'DELETE' });
    return { deletedId: id };
  },

  async parseSmsAlert(rawSms: string) {
    try {
      return await apiRequest<ReturnType<typeof parseIndianBankSms>>(ENDPOINTS.PARSER.SMS, {
        method: 'POST',
        body: { text: rawSms },
      });
    } catch {
      return parseIndianBankSms(rawSms);
    }
  },

  analyzeImportRows(rows: string[][], colMap: Record<string, number>): ImportReviewTxRow[] {
    return rows.map((r, i) => {
      const amountRaw = r[colMap.amount ?? 5] ?? '';
      const amount = Number(amountRaw.replace(/[^0-9.-]/g, ''));
      const date = r[colMap.date ?? 0] || new Date().toISOString().slice(0, 10);
      const rawNarration = r[colMap.merchant ?? 1] || 'Imported Entry';
      const norm = normalizeStatementMerchant(rawNarration);

      const mappedCat = r[colMap.category ?? 2] || '';
      const category = mappedCat || norm.suggestedCategory || 'Food';
      const subIdx = colMap.subCategory;
      const mappedSub = typeof subIdx === 'number' && subIdx >= 0 ? r[subIdx] || '' : '';
      const subCategory = mappedSub || norm.suggestedSubCategory || '';

      const rawType = (r[colMap.type ?? 4] || 'expense').toLowerCase();
      const type: 'income' | 'expense' | 'transfer' =
        rawType.includes('inc') || rawType.includes('cr')
          ? 'income'
          : rawType.includes('tr') || rawType.includes('inv')
            ? 'transfer'
            : 'expense';

      const nature: ImportNature =
        category.toLowerCase() === 'investments' || norm.suggestedNature === 'investment'
          ? 'investment'
          : type === 'income'
            ? 'income'
            : type === 'transfer'
              ? 'transfer'
              : 'expense';

      const invalid = !Number.isFinite(amount) || amount <= 0;
      const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(date) || /\d{2}[-/]\d{2}[-/]\d{2,4}/.test(date);

      let confidence: ImportConfidence = 'medium';
      if (invalid) {
        confidence = 'low';
      } else if (norm.matchedRule && hasDate && mappedCat) {
        confidence = 'high';
      } else if (hasDate && (mappedCat || subCategory)) {
        confidence = 'medium';
      } else {
        confidence = 'low';
      }

      return {
        idx: i,
        date,
        rawNarration,
        normalizedMerchant: norm.normalizedMerchant,
        category,
        subCategory,
        type,
        nature,
        amount: invalid ? 0 : Math.round(amount),
        confidence,
        invalid,
        error: invalid ? `Invalid amount "${amountRaw || 'empty'}"` : '',
      };
    });
  },

  async computeSpendingInsights(transactions: Transaction[]) {
    const expenses = transactions.filter((t) => t.type === 'expense' && !t.exempt);
    const bySub = new Map<string, number>();
    expenses.forEach((t) => {
      const key = `${t.category} → ${t.subCategory || 'General'}`;
      bySub.set(key, (bySub.get(key) ?? 0) + t.amount);
    });
    const top = Array.from(bySub.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    return { topSubCategories: top.map(([label, amount]) => ({ label, amount })) };
  },
};
