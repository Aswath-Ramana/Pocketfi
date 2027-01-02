import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileUp,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { API_V1_BASE, apiRequest } from '../services/api/client';
import { ENDPOINTS } from '../services/api/endpoints';
import { SAMPLE_HOLDINGS_CSV, SAMPLE_TRANSACTIONS_CSV } from '../mocks/seedData';
import { formatINR } from '../utils/format';
import { Button, Card, Input, Select, ViewStateGate } from '../components/ui';

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

interface DetectedColumn {
  index: number;
  header: string;
  semantic: string;
  source?: string;
  confidence: string;
  requires_review?: boolean;
  evidence?: string[];
}

interface PreviewTx {
  date: string;
  merchant: string;
  amount: number;
  type: 'income' | 'expense' | 'transfer' | 'investment';
  category: string;
  subcategory?: string;
  raw_category?: string;
  raw_subcategory?: string;
  source?: string;
  direction_raw?: string;
  is_duplicate?: boolean;
  nature?: {
    nature?: string;
    confidence?: string;
    requires_review?: boolean;
    evidence?: string[];
  };
  excluded?: boolean;
}

interface PreviewResponse {
  tabular?: {
    filename?: string;
    format?: string;
    primary_sheet?: string;
    sheet_kind?: string;
    sheets?: Array<{ name: string; row_count: number; detected_header_index: number }>;
    institution_hints?: string[];
  };
  column_mapping?: {
    requires_manual_mapping?: boolean;
    document_type?: string;
    columns?: DetectedColumn[];
  };
  row_stats?: {
    total_rows?: number;
    header_row_index?: number;
    parsed_rows?: number;
    skipped_rows?: number;
    duplicate_rows?: number;
    importable_rows?: number;
    nature_counts?: Record<string, number>;
    category_counts?: Record<string, number>;
    confidence_band_counts?: Record<string, number>;
    transfer_pairs_linked?: number;
    pending_one_sided_transfers?: number;
  };
  unmapped_sources?: string[];
  existing_accounts?: Array<{ id: string; name: string; type: string }>;
  preview_transactions?: PreviewTx[];
  holdings?: Array<Record<string, unknown>>;
  total_records?: number;
  duplicate_count?: number;
}

interface AccountResolutionState {
  action: 'existing' | 'create';
  account_id?: string;
  new_name: string;
  classification: 'asset' | 'liability';
  account_type: string;
  subcategory?: string;
  opening_balance?: number;
  invested_value?: number;
  interest_rate?: number;
  original_amount?: number;
  emi_amount?: number;
  start_date?: string;
  balance_as_of?: string;
}

const INVESTMENT_SUBCATS = [
  'Fixed Deposit',
  'Recurring Deposit',
  'Chit Fund',
  'Gold',
  'Mutual Fund',
  'Stocks',
  'Insurance',
];

const LOAN_SUBCATS = ['Personal Loan', 'Vehicle Loan', 'Gold Loan', 'Home Loan', 'Education Loan'];

const STEP_LABELS = ['Intent', 'Upload', 'Detect', 'Account Map', 'Review', 'Import'];
const PAGE_SIZE = 50;

function inferAccountType(name: string): {
  classification: 'asset' | 'liability';
  account_type: string;
  subcategory?: string;
} {
  const n = name.toLowerCase();
  if (/card|rupay|visa|mastercard|credit/.test(n)) {
    return { classification: 'liability', account_type: 'credit_card', subcategory: 'Credit Card' };
  }
  if (/jewel|gold loan/.test(n)) {
    return { classification: 'liability', account_type: 'loan', subcategory: 'Gold Loan' };
  }
  if (/car loan|vehicle|auto loan/.test(n)) {
    return { classification: 'liability', account_type: 'loan', subcategory: 'Vehicle Loan' };
  }
  if (/home loan|mortgage/.test(n)) {
    return { classification: 'liability', account_type: 'loan', subcategory: 'Home Loan' };
  }
  if (/loan|outstanding|emi/.test(n)) {
    return { classification: 'liability', account_type: 'loan', subcategory: 'Personal Loan' };
  }
  if (/cash|wallet/.test(n)) {
    return { classification: 'asset', account_type: 'cash', subcategory: 'Cash' };
  }
  if (/\bfd\b|fixed deposit/.test(n)) {
    return { classification: 'asset', account_type: 'investment', subcategory: 'Fixed Deposit' };
  }
  if (/\brd\b|recurring deposit/.test(n)) {
    return { classification: 'asset', account_type: 'investment', subcategory: 'Recurring Deposit' };
  }
  if (/chit/.test(n)) {
    return { classification: 'asset', account_type: 'investment', subcategory: 'Chit Fund' };
  }
  if (/gold/.test(n)) {
    return { classification: 'asset', account_type: 'investment', subcategory: 'Gold' };
  }
  if (/insurance/.test(n)) {
    return { classification: 'asset', account_type: 'investment', subcategory: 'Insurance' };
  }
  if (/mf|mutual|demat|stock/.test(n)) {
    return { classification: 'asset', account_type: 'investment', subcategory: 'Mutual Fund' };
  }
  return { classification: 'asset', account_type: 'bank', subcategory: 'Savings Account' };
}

function confidenceBadgeClass(level?: string): string {
  const up = (level || '').toUpperCase();
  if (up === 'HIGH') return 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900';
  if (up === 'MEDIUM') return 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900';
  return 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900';
}

export function ImportPage() {
  const { state, dataViewMode, setDataViewMode, pushToast, navigate, refreshData } = usePocketFi();

  const [step, setStep] = useState<WizardStep>(1);
  const [selectedSource, setSelectedSource] = useState<string>('HDFC Bank');
  const [intent, setIntent] = useState<'transactions' | 'holdings'>('transactions');
  const [fileName, setFileName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [rows, setRows] = useState<PreviewTx[]>([]);
  const [resolutions, setResolutions] = useState<Record<string, AccountResolutionState>>({});

  // Review controls
  const [search, setSearch] = useState('');
  const [hideDuplicates, setHideDuplicates] = useState(true);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkSubCategory, setBulkSubCategory] = useState('');
  const [pageIdx, setPageIdx] = useState(0);

  // Commit state
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<Record<string, unknown> | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);

  const accountOptions = useMemo(() => {
    const apiAccs = preview?.existing_accounts ?? [];
    if (apiAccs.length > 0) return apiAccs;
    return state.accounts.map((a) => ({ id: a.id, name: a.name, type: a.type }));
  }, [preview, state.accounts]);

  const initResolutions = (data: PreviewResponse) => {
    const map: Record<string, AccountResolutionState> = {};
    const existing = data.existing_accounts ?? [];
    const today = new Date().toISOString().slice(0, 10);
    for (const src of data.unmapped_sources ?? []) {
      const inferred = inferAccountType(src);
      const exact = existing.find((a) => a.name.toLowerCase() === src.toLowerCase());
      if (exact) {
        map[src] = {
          action: 'existing',
          account_id: exact.id,
          new_name: src,
          ...inferred,
          opening_balance: 0,
          balance_as_of: today,
        };
      } else {
        map[src] = {
          action: 'create',
          new_name: src,
          ...inferred,
          opening_balance: 0,
          invested_value: 0,
          interest_rate: 0,
          original_amount: 0,
          emi_amount: 0,
          start_date: today,
          balance_as_of: today,
        };
      }
    }
    setResolutions(map);
  };

  const uploadToBackend = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    setCommitResult(null);
    setCommitError(null);
    setFileName(file.name);

    try {
      const form = new FormData();
      form.append('file', file);
      form.append('import_intent', intent === 'holdings' ? 'investments' : 'transactions');

      const res = await fetch(`${API_V1_BASE}${ENDPOINTS.PARSER.STATEMENT_PREVIEW}`, {
        method: 'POST',
        credentials: 'include',
        body: form,
      });

      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        const msg =
          errPayload?.detail || `Server rejected file upload (${res.status} ${res.statusText}).`;
        throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
      }

      const data = (await res.json()) as PreviewResponse;
      setPreview(data);
      const parsedRows = (data.preview_transactions ?? []).map((t) => ({
        ...t,
        excluded: Boolean(t.is_duplicate),
      }));
      setRows(parsedRows);
      setPageIdx(0);
      setSearch('');
      initResolutions(data);
      setStep(3);
      pushToast(
        'File parsed by backend',
        `${data.tabular?.filename ?? file.name} · ${parsedRows.length} rows detected`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload statement.';
      setUploadError(msg);
      pushToast('Upload failed', msg, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    void uploadToBackend(file);
  };

  const loadSample = (kind: 'transactions' | 'holdings') => {
    setIntent(kind);
    const csv = kind === 'transactions' ? SAMPLE_TRANSACTIONS_CSV : SAMPLE_HOLDINGS_CSV;
    const sampleName =
      kind === 'transactions' ? 'sample_bank_statement_dec2026.csv' : 'sample_demat_holdings.csv';
    const blob = new Blob([csv], { type: 'text/csv' });
    const file = new File([blob], sampleName, { type: 'text/csv' });
    void uploadToBackend(file);
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => {
        if (hideDuplicates && r.is_duplicate) return false;
        if (!q) return true;
        return (
          (r.merchant || '').toLowerCase().includes(q) ||
          (r.category || '').toLowerCase().includes(q) ||
          (r.subcategory || '').toLowerCase().includes(q) ||
          (r.source || '').toLowerCase().includes(q) ||
          (r.date || '').toLowerCase().includes(q)
        );
      });
  }, [rows, search, hideDuplicates]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pagedRows = filteredRows.slice(pageIdx * PAGE_SIZE, (pageIdx + 1) * PAGE_SIZE);
  const includedCount = useMemo(() => rows.filter((r) => !r.excluded).length, [rows]);
  const dupCount = useMemo(() => rows.filter((r) => r.is_duplicate).length, [rows]);

  const applyBulkCategory = () => {
    if (!bulkCategory) return;
    setRows((prev) =>
      prev.map((r) =>
        r.excluded
          ? r
          : { ...r, category: bulkCategory, subcategory: bulkSubCategory || r.subcategory }
      )
    );
    pushToast(
      'Bulk category applied',
      `Updated all included rows to ${bulkCategory}${bulkSubCategory ? ` → ${bulkSubCategory}` : ''}.`,
      'success'
    );
  };

  const commitImport = async () => {
    setCommitting(true);
    setCommitError(null);
    setStep(6);

    try {
      const selectedTx = rows.filter((r) => !r.excluded);
      if (intent === 'transactions') {
        const res = await apiRequest<Record<string, unknown>>(ENDPOINTS.PARSER.STATEMENT_COMMIT, {
          method: 'POST',
          timeoutMs: 60_000,
          body: {
            account_resolutions: resolutions,
            transactions: selectedTx.map((t) => {
              const { excluded: _excluded, ...rest } = t;
              return {
                ...rest,
                date: t.date,
                merchant: t.merchant,
                amount: t.amount,
                type: t.type,
                category: t.category,
                subcategory: t.subcategory || '',
                source: t.source || '',
                direction_raw: t.direction_raw || '',
              };
            }),
          },
        });
        setCommitResult(res);
        await refreshData();
        pushToast('Statement imported', `${selectedTx.length} rows submitted to backend ledger.`, 'success');
      } else {
        const res = await apiRequest<Record<string, unknown>>(ENDPOINTS.PARSER.HOLDINGS_COMMIT, {
          method: 'POST',
          timeoutMs: 60_000,
          body: {
            holdings: preview?.holdings ?? [],
            account_resolutions: resolutions,
          },
        });
        setCommitResult(res);
        await refreshData();
        pushToast('Holdings imported', 'Portfolio holdings committed to backend.', 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Commit failed.';
      setCommitError(msg);
      pushToast('Import failed', msg, 'error');
    } finally {
      setCommitting(false);
    }
  };

  const unmappedSources = preview?.unmapped_sources ?? [];
  const detectedCols = preview?.column_mapping?.columns ?? [];
  const stats = preview?.row_stats;

  return (
    <div className="space-y-[var(--section-gap,1.5rem)] max-w-6xl mx-auto">
      <ViewStateGate
        mode={dataViewMode}
        emptyTitle="No statement uploaded"
        emptyDescription="Upload a real .xlsx, .xls, .csv, or .pdf bank/expense export to run the backend Import Intelligence pipeline."
        emptyActionLabel="Upload File"
        onEmptyAction={() => {
          setDataViewMode('ready');
          setStep(2);
        }}
        onRetry={() => setDataViewMode('ready')}
      >
        <div className="space-y-6">
          {/* Stepper */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {STEP_LABELS.map((label, idx) => {
              const num = (idx + 1) as WizardStep;
              const active = step === num;
              const done = step > num;
              return (
                <div key={label} className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={num > step && !preview}
                    onClick={() => (preview || num <= 2 ? setStep(num) : undefined)}
                    className={`h-6 w-6 rounded-full text-xs font-mono flex items-center justify-center cursor-pointer disabled:cursor-not-allowed ${
                      active
                        ? 'bg-emerald-600 text-white'
                        : done
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : num}
                  </button>
                  <span className={`text-xs ${active ? 'font-semibold text-zinc-900 dark:text-zinc-100' : 'text-zinc-500'}`}>
                    {label}
                  </span>
                  {idx < STEP_LABELS.length - 1 && <span className="h-px w-5 bg-zinc-300 dark:bg-zinc-700" />}
                </div>
              );
            })}
          </div>

          {/* Step 1: Intent */}
          {step === 1 && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold">1. Choose Source & Import Intent</h2>
                <p className="text-sm text-zinc-500 mt-1">
                  Pick your bank, broker, or statement type. Supported formats:
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {['.xlsx', '.xls', '.csv', '.pdf', '.tsv'].map((fmt) => (
                    <span
                      key={fmt}
                      className="font-mono text-[10px] px-2 py-0.5 rounded-full border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-white/[0.04] text-zinc-600 dark:text-zinc-300"
                    >
                      {fmt}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                {[
                  { name: 'HDFC Bank', hint: 'Transactions', targetIntent: 'transactions' as const },
                  { name: 'ICICI Bank', hint: 'Transactions', targetIntent: 'transactions' as const },
                  { name: 'SBI', hint: 'Transactions', targetIntent: 'transactions' as const },
                  { name: 'Axis Bank', hint: 'Transactions', targetIntent: 'transactions' as const },
                  { name: 'Zerodha', hint: 'Holdings / Console', targetIntent: 'holdings' as const },
                  { name: 'Groww', hint: 'Holdings / MF', targetIntent: 'holdings' as const },
                  { name: 'CAMS / KFintech CAS', hint: 'Consolidated MF', targetIntent: 'holdings' as const },
                  { name: 'Other CSV/XLSX', hint: 'Any statement', targetIntent: intent },
                ].map((src) => {
                  const active = selectedSource === src.name;
                  return (
                    <button
                      key={src.name}
                      type="button"
                      onClick={() => {
                        setSelectedSource(src.name);
                        setIntent(src.targetIntent);
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10 text-zinc-900 dark:text-zinc-50'
                          : 'border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#090d12]/40 hover:border-zinc-400 dark:hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{src.name}</div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">{src.hint}</div>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setIntent('transactions')}
                  className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                    intent === 'transactions'
                      ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400'
                  }`}
                >
                  <div className="font-semibold text-sm">Bank / Expense Transactions</div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Excel exports (Money Manager, HDFC, ICICI, SBI, Axis), CSV statements, and PDFs.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setIntent('holdings')}
                  className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                    intent === 'holdings'
                      ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400'
                  }`}
                >
                  <div className="font-semibold text-sm">Investment Holdings</div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Demat, broker, or mutual fund portfolio exports.
                  </p>
                </button>
              </div>
              <div className="flex justify-end">
                <Button onClick={() => setStep(2)}>
                  Continue <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 2: Upload */}
          {step === 2 && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold">2. Upload Statement (.xlsx, .xls, .csv, .pdf)</h2>
                <p className="text-sm text-zinc-500 mt-1">
                  Your real file is uploaded directly to the backend parser (max 10 MB). No demo data is substituted.
                </p>
              </div>

              <label className="flex flex-col items-center justify-center border-2 border-dashed border-zinc-300 dark:border-zinc-700 rounded-xl p-10 cursor-pointer hover:border-emerald-500 transition-colors">
                {uploading ? (
                  <>
                    <Loader2 className="h-8 w-8 text-emerald-600 animate-spin mb-2" />
                    <span className="text-sm font-medium">Parsing {fileName} on backend…</span>
                  </>
                ) : (
                  <>
                    <FileUp className="h-8 w-8 text-zinc-400 mb-2" />
                    <span className="text-sm font-medium">Choose a .xlsx, .xls, .csv, or .pdf file</span>
                    <span className="text-xs text-zinc-500 mt-1">Up to 10 MB · Secure Statement Parser</span>
                  </>
                )}
                <input
                  type="file"
                  accept=".csv,.tsv,.xlsx,.xls,.pdf,.txt,text/csv"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>

              {uploadError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <Button variant="ghost" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
                <Button variant="secondary" disabled={uploading} onClick={() => loadSample(intent)}>
                  <Sparkles className="h-4 w-4" /> Load Sample CSV (optional)
                </Button>
              </div>
            </Card>
          )}

          {/* Step 3: Detect & Column Map */}
          {step === 3 && preview && (
            <Card className="p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">3. Detection & Column Mapping</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    File: <span className="font-mono text-zinc-800 dark:text-zinc-200">{preview.tabular?.filename ?? fileName}</span>
                    {' · '}Format: <span className="font-mono uppercase">{preview.tabular?.format ?? '—'}</span>
                    {' · '}Sheet: <span className="font-mono">{preview.tabular?.primary_sheet ?? '—'}</span>
                    {' · '}Header row: <span className="font-mono">{stats?.header_row_index ?? 0}</span>
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  {preview.column_mapping?.requires_manual_mapping ? 'Review mapping' : 'Auto-detected'}
                </span>
              </div>

              {/* Row stats KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[11px] text-zinc-500">Parsed Rows</div>
                  <div className="text-lg font-mono font-semibold">{stats?.parsed_rows ?? rows.length}</div>
                </div>
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[11px] text-zinc-500">Importable</div>
                  <div className="text-lg font-mono font-semibold text-emerald-600">{stats?.importable_rows ?? includedCount}</div>
                </div>
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[11px] text-zinc-500">Duplicates Found</div>
                  <div className="text-lg font-mono font-semibold text-amber-600">{stats?.duplicate_rows ?? dupCount}</div>
                </div>
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[11px] text-zinc-500">Accounts Detected</div>
                  <div className="text-lg font-mono font-semibold">{unmappedSources.length}</div>
                </div>
              </div>

              {/* Detected columns table */}
              <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-xs">
                  <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500">
                    <tr>
                      <th className="text-left px-3 py-2">#</th>
                      <th className="text-left px-3 py-2">Header</th>
                      <th className="text-left px-3 py-2">Detected Semantic</th>
                      <th className="text-left px-3 py-2">Confidence</th>
                      <th className="text-left px-3 py-2">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {detectedCols.map((col) => (
                      <tr key={`${col.index}-${col.header}`}>
                        <td className="px-3 py-2 font-mono text-zinc-500">{col.index}</td>
                        <td className="px-3 py-2 font-medium">{col.header || '(blank)'}</td>
                        <td className="px-3 py-2 font-mono">{col.semantic}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${confidenceBadgeClass(col.confidence)}`}>
                            {col.confidence}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-zinc-500 font-mono text-[11px]">
                          {(col.evidence ?? []).join(', ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between">
                <Button variant="ghost" onClick={() => setStep(2)}>
                  <ArrowLeft className="h-4 w-4" /> Upload Another
                </Button>
                <Button onClick={() => setStep(4)}>
                  Map Accounts <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 4: Account Map */}
          {step === 4 && preview && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold">4. Account Mapping ({unmappedSources.length} detected)</h2>
                <p className="text-xs text-zinc-500 mt-1">
                  Map each account name from the file to an existing PocketFi account, or create it automatically during import.
                </p>
              </div>

              {unmappedSources.length === 0 ? (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 text-xs text-emerald-800 dark:text-emerald-300">
                  All accounts in this file are already matched to your existing accounts.
                </div>
              ) : (
                <div className="space-y-3">
                  {unmappedSources.map((src) => {
                    const today = new Date().toISOString().slice(0, 10);
                    const res = resolutions[src] ?? {
                      action: 'create',
                      new_name: src,
                      ...inferAccountType(src),
                      opening_balance: 0,
                      balance_as_of: today,
                    };
                    const patchRes = (patch: Partial<AccountResolutionState>) =>
                      setResolutions((prev) => ({ ...prev, [src]: { ...res, ...patch } }));
                    const isAsset = res.classification === 'asset';
                    return (
                      <div
                        key={src}
                        className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/40 p-4 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                          <span className="font-semibold text-sm">
                            Source: <span className="font-mono text-emerald-700 dark:text-emerald-400">"{src}"</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                patchRes({
                                  classification: 'asset',
                                  account_type: res.account_type === 'credit_card' || res.account_type === 'loan' ? 'bank' : res.account_type,
                                  subcategory: 'Savings Account',
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border ${
                                isAsset
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-500'
                              }`}
                            >
                              Asset
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                patchRes({
                                  classification: 'liability',
                                  account_type: res.account_type === 'credit_card' || res.account_type === 'loan' ? res.account_type : 'credit_card',
                                  subcategory: 'Credit Card',
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border ${
                                !isAsset
                                  ? 'bg-red-50 dark:bg-red-950/60 border-red-400 text-red-700 dark:text-red-300'
                                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-500'
                              }`}
                            >
                              Liability
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] text-zinc-500 mb-1">Action</label>
                            <Select
                              value={res.action}
                              onChange={(e) => {
                                const action = e.target.value as 'existing' | 'create';
                                patchRes({
                                  action,
                                  account_id: action === 'existing' ? (accountOptions[0]?.id ?? '') : undefined,
                                });
                              }}
                            >
                              <option value="create">Create new account</option>
                              {accountOptions.length > 0 && (
                                <option value="existing">Map to existing account</option>
                              )}
                            </Select>
                          </div>

                          {res.action === 'existing' ? (
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-zinc-500 mb-1">Existing Account</label>
                              <Select
                                value={res.account_id ?? ''}
                                onChange={(e) => patchRes({ account_id: e.target.value })}
                              >
                                {accountOptions.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name} ({a.type})
                                  </option>
                                ))}
                              </Select>
                            </div>
                          ) : (
                            <>
                              <div>
                                <label className="block text-[11px] text-zinc-500 mb-1">Account Name</label>
                                <Input
                                  value={res.new_name}
                                  placeholder={src}
                                  onChange={(e) => patchRes({ new_name: e.target.value })}
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-zinc-500 mb-1">Account Type</label>
                                <Select
                                  value={res.account_type}
                                  onChange={(e) => {
                                    const account_type = e.target.value;
                                    const classification =
                                      account_type === 'credit_card' || account_type === 'loan'
                                        ? 'liability'
                                        : 'asset';
                                    const subcategory =
                                      account_type === 'investment'
                                        ? INVESTMENT_SUBCATS[0]
                                        : account_type === 'loan'
                                          ? LOAN_SUBCATS[0]
                                          : account_type === 'credit_card'
                                            ? 'Credit Card'
                                            : account_type === 'cash'
                                              ? 'Cash'
                                              : 'Savings Account';
                                    patchRes({ account_type, classification, subcategory });
                                  }}
                                >
                                  {isAsset ? (
                                    <>
                                      <option value="bank">Bank Account</option>
                                      <option value="cash">Cash / Wallet</option>
                                      <option value="investment">Investment (FD / RD / Chit / Gold)</option>
                                    </>
                                  ) : (
                                    <>
                                      <option value="credit_card">Credit Card</option>
                                      <option value="loan">Loan / Outstanding</option>
                                    </>
                                  )}
                                </Select>
                              </div>
                            </>
                          )}
                        </div>

                        {res.action === 'create' && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                            {(res.account_type === 'bank' || res.account_type === 'cash') && (
                              <>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Opening Balance (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.opening_balance ?? 0}
                                    onChange={(e) => patchRes({ opening_balance: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Balance As Of</label>
                                  <Input
                                    type="date"
                                    value={res.balance_as_of || today}
                                    onChange={(e) => patchRes({ balance_as_of: e.target.value })}
                                  />
                                </div>
                              </>
                            )}

                            {res.account_type === 'credit_card' && (
                              <>
                                <div>
                                  <label className="block text-[11px] text-red-600 dark:text-red-400 mb-1 font-medium">Outstanding Due (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.opening_balance ?? 0}
                                    onChange={(e) => patchRes({ opening_balance: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">As Of Date</label>
                                  <Input
                                    type="date"
                                    value={res.balance_as_of || today}
                                    onChange={(e) => patchRes({ balance_as_of: e.target.value })}
                                  />
                                </div>
                              </>
                            )}

                            {res.account_type === 'investment' && (
                              <>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Subtype</label>
                                  <Select
                                    value={res.subcategory || INVESTMENT_SUBCATS[0]}
                                    onChange={(e) => patchRes({ subcategory: e.target.value })}
                                  >
                                    {INVESTMENT_SUBCATS.map((sub) => (
                                      <option key={sub} value={sub}>{sub}</option>
                                    ))}
                                  </Select>
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Current Value (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.opening_balance ?? 0}
                                    onChange={(e) => patchRes({ opening_balance: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Invested Amount (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.invested_value ?? 0}
                                    onChange={(e) => patchRes({ invested_value: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Interest Rate (% p.a.)</label>
                                  <Input
                                    type="number"
                                    step="0.1"
                                    value={res.interest_rate ?? 0}
                                    onChange={(e) => patchRes({ interest_rate: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Start Date</label>
                                  <Input
                                    type="date"
                                    value={res.start_date || today}
                                    onChange={(e) => patchRes({ start_date: e.target.value })}
                                  />
                                </div>
                              </>
                            )}

                            {res.account_type === 'loan' && (
                              <>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Loan Type</label>
                                  <Select
                                    value={res.subcategory || LOAN_SUBCATS[0]}
                                    onChange={(e) => patchRes({ subcategory: e.target.value })}
                                  >
                                    {LOAN_SUBCATS.map((sub) => (
                                      <option key={sub} value={sub}>{sub}</option>
                                    ))}
                                  </Select>
                                </div>
                                <div>
                                  <label className="block text-[11px] text-red-600 dark:text-red-400 mb-1 font-medium">Outstanding (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.opening_balance ?? 0}
                                    onChange={(e) => patchRes({ opening_balance: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Original Principal (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.original_amount ?? 0}
                                    onChange={(e) => patchRes({ original_amount: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Interest Rate (%)</label>
                                  <Input
                                    type="number"
                                    step="0.05"
                                    value={res.interest_rate ?? 0}
                                    onChange={(e) => patchRes({ interest_rate: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">Monthly EMI (₹)</label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={res.emi_amount ?? 0}
                                    onChange={(e) => patchRes({ emi_amount: Number(e.target.value) || 0 })}
                                    className="font-mono"
                                  />
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-between">
                <Button variant="ghost" onClick={() => setStep(3)}>
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
                <Button onClick={() => setStep(5)}>
                  Review Rows ({rows.length}) <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 5: Review */}
          {step === 5 && preview && (
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">5. Review Parsed Transactions</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    {includedCount} included · {rows.length - includedCount} excluded · {dupCount} duplicates flagged
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2.5 top-2.5" />
                    <Input
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPageIdx(0);
                      }}
                      placeholder="Search merchant, category, account..."
                      className="pl-8 w-56 text-xs"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideDuplicates}
                      onChange={(e) => setHideDuplicates(e.target.checked)}
                    />
                    Hide duplicates
                  </label>
                </div>
              </div>

              {/* Bulk taxonomy bar */}
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3">
                <span className="text-xs font-medium text-zinc-500 mr-1">Bulk category:</span>
                <Input
                  value={bulkCategory}
                  onChange={(e) => setBulkCategory(e.target.value)}
                  placeholder="Category (e.g. Food)"
                  className="w-40 text-xs"
                />
                <Input
                  value={bulkSubCategory}
                  onChange={(e) => setBulkSubCategory(e.target.value)}
                  placeholder="Subcategory"
                  className="w-40 text-xs"
                />
                <Button size="sm" variant="secondary" onClick={applyBulkCategory} disabled={!bulkCategory}>
                  Apply to included
                </Button>
              </div>

              {/* Rows table */}
              <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-xs">
                  <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500">
                    <tr>
                      <th className="px-2 py-2 text-center">Inc</th>
                      <th className="px-3 py-2 text-left">Date</th>
                      <th className="px-3 py-2 text-left">Account</th>
                      <th className="px-3 py-2 text-left">Merchant / Note</th>
                      <th className="px-3 py-2 text-left">Type</th>
                      <th className="px-3 py-2 text-left">Category</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-left">Confidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {pagedRows.map(({ r, idx }) => (
                      <tr key={idx} className={r.excluded ? 'opacity-45' : ''}>
                        <td className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={!r.excluded}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, excluded: !e.target.checked } : item
                                )
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{r.date}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.source || '—'}</td>
                        <td className="px-3 py-2 max-w-[240px] truncate" title={r.merchant}>
                          {r.merchant}
                          {r.is_duplicate && (
                            <span className="ml-1.5 text-[10px] text-amber-600 font-semibold">DUP</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono capitalize">{r.type}</td>
                        <td className="px-3 py-2">
                          <Input
                            value={r.category}
                            className="h-7 text-xs w-32"
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, category: e.target.value } : item
                                )
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatINR(r.amount)}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${confidenceBadgeClass(r.nature?.confidence)}`}>
                            {r.nature?.confidence ?? 'HIGH'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                <span>
                  Page {pageIdx + 1} of {totalPages} ({filteredRows.length} matching rows)
                </span>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="secondary" disabled={pageIdx === 0} onClick={() => setPageIdx((p) => p - 1)}>
                    Prev
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pageIdx + 1 >= totalPages}
                    onClick={() => setPageIdx((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>

              <div className="flex justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <Button variant="ghost" onClick={() => setStep(4)}>
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
                <Button onClick={() => void commitImport()} disabled={includedCount === 0}>
                  Commit & Import {includedCount} Rows <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          )}

          {/* Step 6: Import Result */}
          {step === 6 && (
            <Card className="p-6 space-y-5">
              <h2 className="text-base font-semibold">6. Import Status</h2>
              {committing ? (
                <div className="flex items-center gap-3 text-sm text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                  Committing transactions and account mappings to PostgreSQL…
                </div>
              ) : commitError ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300">
                    {commitError}
                  </div>
                  <Button variant="secondary" onClick={() => setStep(5)}>
                    <ArrowLeft className="h-4 w-4" /> Back to Review
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 flex items-center gap-3 text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    <span className="text-sm font-medium">
                      Statement import completed cleanly.
                    </span>
                  </div>
                  {commitResult && (
                    <pre className="rounded-lg bg-zinc-950 text-zinc-200 text-xs font-mono p-4 overflow-x-auto">
                      {JSON.stringify(commitResult, null, 2)}
                    </pre>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <Button onClick={() => navigate(intent === 'transactions' ? '/app/ledger' : '/app/assets')}>
                      Open {intent === 'transactions' ? 'Ledger' : 'Portfolio'}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setStep(1);
                        setPreview(null);
                        setRows([]);
                        setCommitResult(null);
                      }}
                    >
                      Import Another File
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </ViewStateGate>
    </div>
  );
}
