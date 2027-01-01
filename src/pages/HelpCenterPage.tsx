import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FileUp,
  HelpCircle,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { AppRoutePath } from '../types';
import { Button, Card, Input } from '../components/ui';

type HelpCategoryId =
  | 'all'
  | 'imports'
  | 'privacy'
  | 'billing'
  | 'account'
  | 'troubleshooting';

interface HelpArticle {
  id: string;
  category: Exclude<HelpCategoryId, 'all'>;
  title: string;
  summary: string;
  tags: string[];
  steps?: string[];
  body: string;
  route?: AppRoutePath;
  routeLabel?: string;
}

const HELP_CATEGORIES: { id: HelpCategoryId; label: string }[] = [
  { id: 'all', label: 'All Topics' },
  { id: 'imports', label: 'Statement Imports' },
  { id: 'privacy', label: 'Privacy & DPDP' },
  { id: 'billing', label: 'Billing & Founder Plan' },
  { id: 'account', label: 'Deletion & Export' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
];

const HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'imp_banks',
    category: 'imports',
    title: 'Importing HDFC, ICICI, and SBI Bank Statements',
    summary: 'Supported CSV/XLS/PDF columns, date formats, and duplicate protection.',
    tags: ['hdfc', 'icici', 'sbi', 'csv', 'pdf', 'bank', 'statement', 'import'],
    body: 'Download your account statement in CSV, Excel, or unlocked PDF format from netbanking. PocketFi detects Indian date formats (DD/MM/YYYY, DD-MMM-YYYY), splits debit/credit columns automatically, and hashes rows so re-importing overlapping months will flag duplicates during preview before anything is committed.',
    steps: [
      'Open Import Center from the sidebar.',
      'Select your target bank account and upload the statement file.',
      'Review the parsed preview table — check flagged duplicates and categories.',
      'Click Commit Import. You can roll back any committed batch from Import History.',
    ],
    route: '/app/import',
    routeLabel: 'Open Import Center',
  },
  {
    id: 'imp_brokers',
    category: 'imports',
    title: 'Importing CAS, Zerodha, Groww, and FinBoom Files',
    summary: 'Deterministic parsers for mutual fund CAS PDFs and broker holdings exports.',
    tags: ['cas', 'mfcentral', 'cams', 'kfintech', 'zerodha', 'groww', 'finboom', 'holdings'],
    body: 'PocketFi prioritizes deterministic parsers for MFCentral/CAMS/KFintech CAS PDFs, Zerodha holdings/tradebooks, Groww statements, and FinBoom CSV exports before falling back to generic column mapping. Every import batch records the parser name, date period, row count, and rollback reference.',
    steps: [
      'For CAS PDFs, request a Detailed Summary statement from MFCentral (remove the PDF password or enter it when prompted).',
      'For Zerodha Console, export Holdings or Tax P&L CSV.',
      'For Groww or FinBoom, download the CSV export directly from the app reports tab.',
      'Upload in Import Center and verify units, average cost, and folio mappings.',
    ],
    route: '/app/import',
    routeLabel: 'Import Portfolio File',
  },
  {
    id: 'imp_rollback',
    category: 'imports',
    title: 'Rolling Back an Import Batch',
    summary: 'Undo a committed statement import cleanly without affecting manual entries.',
    tags: ['rollback', 'undo', 'batch', 'duplicate', 'import'],
    body: 'Each committed import creates an immutable batch record linked to the transactions or holdings it inserted. If you uploaded the wrong file or overlapping date range, trigger a batch rollback to remove only those imported rows transactionally.',
    route: '/app/import',
    routeLabel: 'View Import History',
  },
  {
    id: 'priv_dpdp',
    category: 'privacy',
    title: 'DPDP Act Data Rights & Storage Guarantees',
    summary: 'How PocketFi handles consent, tenant isolation, and Indian privacy rights.',
    tags: ['dpdp', 'privacy', 'rls', 'encryption', 'security', 'consent', 'india'],
    body: 'PocketFi is built for privacy-first personal finance under India’s Digital Personal Data Protection (DPDP) Act. Every tenant-scoped database table enforces PostgreSQL Row-Level Security (RLS), live Account Aggregator (AA) scraping is disabled by default, and SMS parsing runs locally inside your browser. You can withdraw optional analytics/email consents anytime in Settings.',
    steps: [
      'Navigate to Settings → Privacy & Data.',
      'Toggle analytics and email update consents as needed.',
      'Use Privacy Mask mode to blur monetary figures when screen-sharing.',
    ],
    route: '/app/settings',
    routeLabel: 'Open Privacy Settings',
  },
  {
    id: 'priv_ai',
    category: 'privacy',
    title: 'What Arthur AI Can and Cannot Do',
    summary: 'Deterministic financial math, audit logs, and proposal approval gates.',
    tags: ['arthur', 'ai', 'llm', 'privacy', 'proposals', 'math'],
    body: 'Arthur never performs authoritative financial math directly — totals, deltas, SIPs, and FIRE projections come from tested backend services. Any write action (adding a transaction, updating a budget, or creating a goal) is presented as an explicit proposal that requires your approval and is recorded in the audit log.',
    route: '/app/arthur',
    routeLabel: 'Open Arthur AI',
  },
  {
    id: 'bill_founder',
    category: 'billing',
    title: 'Billing & Founder Lifetime Plan',
    summary: 'Seat caps, included monthly AI credits, Razorpay receipts, and renewals.',
    tags: ['billing', 'founder', 'lifetime', 'pro', 'razorpay', 'pricing', 'credits', 'plan'],
    body: 'The Founder Lifetime Plan is a capped, one-time early-supporter tier with seat limits tracked transparently at checkout. It includes Pro budgeting envelopes, unlimited holdings tracking, Monte Carlo FIRE projections, and a monthly AI credit allowance for Arthur so unit economics stay sustainable long-term. Standard monthly/annual Pro subscriptions are billed via Razorpay and can be managed from Settings.',
    steps: [
      'Open Settings → Pro & Billing to view your active tier and seat/credit status.',
      'Payments are processed securely via Razorpay; PocketFi never stores raw card numbers.',
      'Contact support via Feedback if a payment shows pending for more than 15 minutes.',
    ],
    route: '/app/settings',
    routeLabel: 'Manage Plan & Billing',
  },
  {
    id: 'acct_export',
    category: 'account',
    title: 'Exporting Your Financial Data',
    summary: 'Download a portable JSON or CSV archive of accounts, ledger, and goals.',
    tags: ['export', 'backup', 'download', 'json', 'csv', 'portability'],
    body: 'You own your financial ledger. You can export your complete workspace (accounts, transactions, assets, liabilities, budgets, goals, and FIRE assumptions) as a portable JSON backup or CSV from Settings → Privacy & Data at any time, including before closing your account.',
    route: '/app/settings',
    routeLabel: 'Go to Data Export',
  },
  {
    id: 'acct_delete',
    category: 'account',
    title: 'Deleting Your Account & Data Erasure',
    summary: 'Permanent erasure workflow under DPDP right-to-erasure.',
    tags: ['delete', 'erasure', 'close', 'account', 'reset', 'dpdp'],
    body: 'To permanently erase your PocketFi data, first download a backup export if you want to keep a personal copy. Then open Settings → Privacy & Data and choose Delete Account / Reset Data. Confirmation permanently removes your profile, ledger entries, holdings, goals, and any MCP API keys.',
    steps: [
      'Download your JSON/CSV backup from Settings → Privacy & Data.',
      'Revoke any active API keys if you use external MCP integrations.',
      'Confirm permanent deletion. Backup snapshots expire on the standard encrypted retention window.',
    ],
    route: '/app/settings',
    routeLabel: 'Open Privacy & Deletion',
  },
  {
    id: 'err_stale_price',
    category: 'troubleshooting',
    title: 'Holdings Showing "Stale" or "Manual" Price Badges',
    summary: 'Why a price might stay stale and how last-known-good protection works.',
    tags: ['stale', 'price', 'nav', 'manual', 'refresh', 'assets', 'error'],
    body: 'PocketFi never overwrites a last-known-good price with ₹0 or NULL if an upstream market feed times out or lacks a ticker/ISIN mapping. Assets entered without a symbol show as "Manual". If an automated feed is older than the freshness threshold, it displays a "Stale" badge so you know to refresh or update the value.',
    route: '/app/assets',
    routeLabel: 'Inspect Holdings',
  },
  {
    id: 'err_pdf_parse',
    category: 'troubleshooting',
    title: 'Statement Upload Fails or Shows 0 Rows',
    summary: 'Common fixes for password-protected PDFs, merged Excel headers, and encoding.',
    tags: ['error', 'pdf', 'password', 'csv', 'encoding', '0 rows', 'upload', 'failed'],
    body: 'Most import errors come from password-protected PDFs, summary cover rows above the actual table header in Excel/CSV files, or scanned image PDFs without embedded text. Try exporting a raw CSV from netbanking, removing blank intro rows, and checking that debit/credit amounts use plain numbers.',
    steps: [
      'Verify the PDF is unlocked and text-selectable (not a phone photo scan).',
      'Check file size is under the upload limit and uses UTF-8 CSV encoding.',
      'If a specific bank format still fails, share a redacted sample layout via Feedback.',
    ],
    route: '/app/feedback',
    routeLabel: 'Report Format Issue',
  },
  {
    id: 'err_double_count',
    category: 'troubleshooting',
    title: 'Fixing Double-Counted Transfers or Card Payments',
    summary: 'Why paying a credit card bill can look like an extra expense.',
    tags: ['double', 'duplicate', 'transfer', 'credit card', 'expense', 'ledger'],
    body: 'When your bank statement shows a debit to pay your credit card bill, mark it as a "Transfer" (bank → credit card) rather than an "Expense" so your spending reports stay accurate. The Quick Fixes card on Overview automatically flags transactions sharing the same date, type, and amount.',
    route: '/app/ledger',
    routeLabel: 'Review Ledger',
  },
];

const CATEGORY_ICONS: Record<Exclude<HelpCategoryId, 'all'>, React.ReactNode> = {
  imports: <FileUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
  privacy: <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
  billing: <CreditCard className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
  account: <Trash2 className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />,
  troubleshooting: <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />,
};

export function HelpCenterPage() {
  const { navigate } = usePocketFi();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<HelpCategoryId>('all');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({
    imp_banks: true,
    priv_dpdp: true,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HELP_ARTICLES.filter((a) => {
      if (category !== 'all' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q)) ||
        (a.steps?.some((s) => s.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [query, category]);

  const toggle = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-[var(--section-gap,1.5rem)] max-w-5xl">
      {/* Header & Search */}
      <Card className="p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <HelpCircle className="h-3.5 w-3.5" />
              Help Center
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Guides, privacy rights, and troubleshooting
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              Search across statement import formats, DPDP Act data controls, Founder Lifetime Plan terms, account erasure, and common errors.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/feedback')}>
            Contact Support
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="relative max-w-xl">
          <Search className="pointer-events-none h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search HDFC, CAS, Zerodha, DPDP, Founder plan, delete, stale price..."
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {HELP_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            const count =
              cat.id === 'all'
                ? HELP_ARTICLES.length
                : HELP_ARTICLES.filter((a) => a.category === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {cat.label}
                <span className="ml-1.5 font-mono tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Results */}
      {filtered.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            No help articles matched “{query}”
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Try searching for a bank name (HDFC, ICICI, SBI), broker (Zerodha, Groww), or keyword like DPDP, billing, or rollback.
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setQuery('');
                setCategory('all');
              }}
            >
              Reset Search
            </Button>
            <Button size="sm" onClick={() => navigate('/app/feedback')}>
              Ask Support
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((article) => {
            const isOpen = Boolean(openIds[article.id]) || query.trim().length > 0;
            return (
              <Card key={article.id} className="overflow-hidden">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggle(article.id)}
                  className="w-full flex items-start justify-between gap-4 px-5 py-4 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 shrink-0">{CATEGORY_ICONS[article.category]}</div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {article.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {article.summary}
                      </p>
                    </div>
                  </div>
                  <span className="mt-0.5 text-zinc-400 shrink-0">
                    {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-5 pb-5 pt-1 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
                    <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                      {article.body}
                    </p>
                    {article.steps && article.steps.length > 0 && (
                      <ol className="space-y-1.5 pl-1">
                        {article.steps.map((step, idx) => (
                          <li
                            key={step}
                            className="flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400"
                          >
                            <span className="font-mono tabular-nums text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5">
                              {idx + 1}.
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {article.tags.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-mono text-zinc-500 dark:text-zinc-400"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                      {article.route && article.routeLabel && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(article.route!)}
                        >
                          {article.routeLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Quick Actions Footer */}
      <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50 dark:bg-zinc-900/60">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Still need help?
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Send a bug report, redacted statement sample, or billing question directly from the app.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/import')}>
            Import Center
          </Button>
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/settings')}>
            Privacy & Billing
          </Button>
          <Button size="sm" onClick={() => navigate('/app/feedback')}>
            Send Feedback
          </Button>
        </div>
      </Card>
    </div>
  );
}
