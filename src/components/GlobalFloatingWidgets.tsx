import React, { useState } from 'react';
import {
  Check,
  FileUp,
  PieChart,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { AssetCategory } from '../types';
import { ASSET_CATEGORY_LABELS } from '../utils/format';
import { ARTHUR_QUICK_PROMPTS } from '../mocks/arthurEngine';
import { UsageMeter } from './BillingWidgets';
import { Button, Field, Input, Modal, Select } from './ui';

export function OfflineSyncBanner() {
  const { isOffline, offlineQueue, retryOfflineQueue, setSimulatedOffline } = usePocketFi();
  if (!isOffline && offlineQueue.length === 0) return null;

  const totalRetries = offlineQueue.reduce((s, item) => s + item.retries, 0);

  return (
    <div className="border-b border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/50 px-4 lg:px-6 py-2">
      <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2 min-w-0">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            {isOffline ? 'Offline mode active.' : 'Pending local sync.'}{' '}
            <span className="font-mono tabular-nums">
              {offlineQueue.length} queued
              {totalRetries > 0 ? ` · ${totalRetries} retr${totalRetries === 1 ? 'y' : 'ies'}` : ''}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isOffline && (
            <button
              type="button"
              onClick={() => setSimulatedOffline(false)}
              className="underline hover:opacity-80 cursor-pointer whitespace-nowrap"
            >
              Go online
            </button>
          )}
          <button
            type="button"
            onClick={retryOfflineQueue}
            className="inline-flex items-center gap-1 rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="h-3 w-3" />
            Retry sync
          </button>
        </div>
      </div>
    </div>
  );
}

export function MobileArthurWidget() {
  const {
    state,
    route,
    entitlements,
    sendArthurPrompt,
    resolveProposal,
    openPaywall,
  } = usePocketFi();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');

  // Hide floating widget on the dedicated Arthur page to avoid duplicate UI
  if (route.path === '/app/arthur') return null;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    if (state.arthurQuotaUsed >= entitlements.arthurMonthlyLimit) {
      openPaywall(`You have used ${state.arthurQuotaUsed}/${entitlements.arthurMonthlyLimit} Arthur prompts on your current plan.`);
      return;
    }
    sendArthurPrompt(draft);
    setDraft('');
  };

  // Hide floating trigger on pages with bottom-right pagination controls (already hidden on /app/arthur)
  const hideTrigger = route.path === '/app/ledger';

  return (
    <div className="hidden md:block lg:hidden">
      {/* Floating trigger above bottom bar (tablet md only; mobile uses bottom nav / More) */}
      {!open && !hideTrigger && (
        <button
          type="button"
          aria-label="Open Arthur AI assistant"
          onClick={() => setOpen(true)}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-4 z-20 h-11 w-11 rounded-full bg-emerald-600 text-white shadow-lg flex items-center justify-center cursor-pointer hover:bg-emerald-500 transition-colors"
        >
          <Sparkles className="h-4 w-4" />
        </button>
      )}

      {/* Expandable drawer */}
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end justify-center"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-h-[84vh] h-[72vh] flex flex-col rounded-t-2xl border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="h-7 w-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">Arthur AI</div>
                  <div className="text-[11px] text-zinc-500">Approval-gated assistant</div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Arthur drawer"
                onClick={() => setOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-4 py-2 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
              <UsageMeter
                label="Monthly prompts"
                used={state.arthurQuotaUsed}
                limit={entitlements.arthurMonthlyLimit}
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {state.arthurMessages.length === 0 ? (
                <div className="space-y-2 py-6 text-center">
                  <p className="text-xs text-zinc-500">Ask Arthur to analyze spending or draft a change.</p>
                  <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                    {ARTHUR_QUICK_PROMPTS.slice(0, 3).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendArthurPrompt(q)}
                        className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                state.arthurMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-3 text-xs space-y-2 ${
                      msg.role === 'user'
                        ? 'ml-8 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                        : 'mr-4 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <p className="leading-relaxed">{msg.content}</p>
                    {msg.proposals &&
                      msg.proposals.map((prop) => (
                        <div
                          key={prop.id}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-2.5 space-y-2 text-zinc-900 dark:text-zinc-100"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-xs">{prop.title}</span>
                            <span
                              className={`text-[10px] font-medium shrink-0 capitalize ${
                                prop.status === 'approved'
                                  ? 'text-emerald-600'
                                  : prop.status === 'rejected'
                                    ? 'text-zinc-400'
                                    : 'text-amber-600'
                              }`}
                            >
                              {prop.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{prop.summary}</p>
                          {(prop.payload.category || prop.payload.subCategory) && (
                            <div className="text-[10px] font-mono text-zinc-500">
                              {String(prop.payload.category ?? '—')}
                              {prop.payload.subCategory ? ` → ${String(prop.payload.subCategory)}` : ''}
                            </div>
                          )}
                          {prop.status === 'pending' && (
                            <div className="flex items-center gap-2 pt-0.5">
                              <Button size="sm" onClick={() => resolveProposal(msg.id, prop.id, 'approved')}>
                                <Check className="h-3 w-3" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => resolveProposal(msg.id, prop.id, 'rejected')}
                              >
                                <X className="h-3 w-3" />
                                Reject
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSend} className="p-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2 shrink-0">
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask Arthur..."
                className="text-xs"
              />
              <Button type="submit" size="sm" disabled={!draft.trim()}>
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function DesktopQuickActionsFab() {
  const { setGlobalModal, navigate } = usePocketFi();
  const [open, setOpen] = useState(false);

  const actions = [
    { label: 'Add Transaction', icon: Receipt, onClick: () => setGlobalModal('add_tx') },
    { label: 'Add Holding', icon: PieChart, onClick: () => setGlobalModal('add_asset') },
    { label: 'Add Goal', icon: Target, onClick: () => setGlobalModal('add_goal') },
    { label: 'Import Statement', icon: FileUp, onClick: () => navigate('/app/import') },
    { label: 'Ask Arthur', icon: Sparkles, onClick: () => navigate('/app/arthur') },
  ];

  return (
    <div className="hidden lg:block fixed bottom-6 right-6 z-40">
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="relative z-40 mb-3 w-52 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl p-1.5 space-y-0.5">
            {actions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
                >
                  <Icon className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <button
        type="button"
        aria-label="Global quick actions"
        onClick={() => setOpen((o) => !o)}
        className="relative z-40 ml-auto h-12 w-12 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg flex items-center justify-center cursor-pointer transition-transform"
      >
        {open ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
      </button>
    </div>
  );
}

export function QuickAssetModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, upsertAsset, pushToast } = usePocketFi();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetCategory>('mutual_fund');
  const [accountId, setAccountId] = useState(state.accounts[0]?.id ?? '');
  const [units, setUnits] = useState('10');
  const [currentValue, setCurrentValue] = useState('50000');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Math.max(0, Number(currentValue) || 0);
    if (!name.trim() || val <= 0) return;
    upsertAsset({
      id: `as_fab_${Date.now()}`,
      name: name.trim(),
      category,
      accountId: accountId || state.accounts[0]?.id || 'acc_zerodha',
      units: Math.max(0.01, Number(units) || 1),
      avgCost: val / Math.max(0.01, Number(units) || 1),
      investedValue: val,
      currentValue: val,
      snapshotDate: new Date().toISOString().slice(0, 10),
    });
    pushToast('Holding added', name.trim(), 'success');
    setName('');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Holding" description="Quickly record an investment or asset position.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Holding Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. UTI Nifty 50 Index Direct" required />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as AssetCategory)}>
              {Object.entries(ASSET_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Account">
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Units / Qty">
            <Input type="number" step="0.01" value={units} onChange={(e) => setUnits(e.target.value)} className="font-mono tabular-nums" />
          </Field>
          <Field label="Current Value (₹)">
            <Input type="number" step="500" value={currentValue} onChange={(e) => setCurrentValue(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save Holding</Button>
        </div>
      </form>
    </Modal>
  );
}

export function QuickGoalModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { upsertGoal, pushToast } = usePocketFi();
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('500000');
  const [currentSaved, setCurrentSaved] = useState('0');
  const [targetDate, setTargetDate] = useState('2029-12-31');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Math.max(1000, Number(targetAmount) || 0);
    if (!name.trim()) return;
    upsertGoal({
      id: `gl_fab_${Date.now()}`,
      name: name.trim(),
      category: 'Personal',
      targetAmount: target,
      currentSaved: Math.max(0, Number(currentSaved) || 0),
      targetDate,
      expectedReturn: 10,
      priority: 'medium',
      linkedAssetCategory: 'mutual_fund',
    });
    pushToast('Goal created', name.trim(), 'success');
    setName('');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Financial Goal" description="Track a milestone against your portfolio.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Goal Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Europe Family Trip" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Target Amount (₹)">
            <Input type="number" step="5000" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} className="font-mono tabular-nums" required />
          </Field>
          <Field label="Saved Already (₹)">
            <Input type="number" step="5000" value={currentSaved} onChange={(e) => setCurrentSaved(e.target.value)} className="font-mono tabular-nums" />
          </Field>
        </div>
        <Field label="Target Date">
          <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className="font-mono" required />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">Create Goal</Button>
        </div>
      </form>
    </Modal>
  );
}
