import React, { useMemo, useState } from 'react';
import { Check, Cpu, RotateCcw, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { ARTHUR_QUICK_PROMPTS } from '../mocks/arthurEngine';
import { Button, Card, Input, ViewStateGate } from '../components/ui';
import { MarkdownRenderer } from '../components/ui/MarkdownRenderer';
import { UsageMeter } from '../components/BillingWidgets';
import type { ArthurMessage, Transaction } from '../types';

type ReviewPeriod = 'daily' | 'weekly' | 'monthly';

interface ArthurMessageMeta {
  grounding?: { grounded?: boolean };
  model_routing?: { route_tier?: string };
}

function formatInr(amount: number): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  return `${amount < 0 ? '-' : ''}₹${formatted}`;
}

function computeLocalReview(transactions: Transaction[], period: ReviewPeriod) {
  const now = new Date();
  const msPerDay = 86_400_000;
  const days = period === 'daily' ? 1 : period === 'weekly' ? 7 : 30;
  const curStart = new Date(now.getTime() - (days - 1) * msPerDay);
  const prevStart = new Date(curStart.getTime() - days * msPerDay);

  let income = 0;
  let expenses = 0;
  let prevExpenses = 0;
  const byCategory: Record<string, number> = {};

  for (const tx of transactions) {
    const dt = new Date(tx.date);
    if (Number.isNaN(dt.getTime())) continue;
    if (dt >= curStart && dt <= now) {
      if (tx.type === 'income') income += tx.amount;
      if (tx.type === 'expense') {
        expenses += tx.amount;
        byCategory[tx.category] = (byCategory[tx.category] || 0) + tx.amount;
      }
    } else if (dt >= prevStart && dt < curStart && tx.type === 'expense') {
      prevExpenses += tx.amount;
    }
  }

  const net = income - expenses;
  const savingsRate = income > 0 ? ((net / income) * 100).toFixed(1) : null;
  const expenseDeltaPct =
    prevExpenses > 0 ? (((expenses - prevExpenses) / prevExpenses) * 100).toFixed(1) : null;
  const topCat = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];

  const highlights: string[] = [
    `Net cash flow: ${formatInr(net)} (income ${formatInr(income)}, expenses ${formatInr(expenses)}).`,
  ];
  if (expenseDeltaPct !== null) {
    const pctNum = Number(expenseDeltaPct);
    highlights.push(
      `Spending is ${pctNum >= 0 ? 'up' : 'down'} ${Math.abs(pctNum).toFixed(1)}% vs the prior ${period} window.`,
    );
  }
  if (topCat) {
    highlights.push(`Top category: ${topCat[0]} (${formatInr(topCat[1])}).`);
  }

  return {
    income,
    expenses,
    net,
    savingsRate,
    highlights,
  };
}

import { computePortfolioSummary } from '../utils/finance';
import { currentMonthKey, formatINRCompact } from '../utils/format';

export function ArthurPage() {
  const {
    state,
    dataViewMode,
    setDataViewMode,
    entitlements,
    openPaywall,
    sendArthurPrompt,
    resolveProposal,
    clearArthurChat,
  } = usePocketFi();

  const [input, setInput] = useState('');
  const [reviewPeriod, setReviewPeriod] = useState<ReviewPeriod>('monthly');
  const [tone, setTone] = useState<'analyst' | 'coach'>(() => {
    try {
      return localStorage.getItem('pf_arthur_tone') === 'coach' ? 'coach' : 'analyst';
    } catch {
      return 'analyst';
    }
  });

  const handleToneChange = (next: 'analyst' | 'coach') => {
    setTone(next);
    try {
      localStorage.setItem('pf_arthur_tone', next);
    } catch {
      // Non-fatal
    }
  };

  const portfolio = useMemo(
    () => computePortfolioSummary(state.accounts, state.assets, state.liabilities),
    [state.accounts, state.assets, state.liabilities]
  );
  const currentMonthLabel = new Date(`${currentMonthKey()}-01T00:00:00`).toLocaleDateString('en-IN', {
    month: 'short',
  });

  const review = useMemo(
    () => computeLocalReview(state.transactions, reviewPeriod),
    [state.transactions, reviewPeriod],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const tonePrefix = tone === 'coach' ? '[Tone: encouraging coach] ' : '[Tone: concise analyst] ';
    sendArthurPrompt(`${tonePrefix}${input.trim()}`);
    setInput('');
  };

  return (
    <div className="space-y-[var(--section-gap,1.5rem)]">
      {/* Quota & Tone Header Card */}
      <Card className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Arthur Assistant
              {!state.authenticated && (
                <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                  · Simulated local advisor
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Grounded in {formatINRCompact(portfolio.netWorth, { masked: state.profile.privacyMasked })} Net Worth · {currentMonthLabel} Ledger · {state.budgets.length} Budgets · {state.goals.length} Goals
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#090d12] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => handleToneChange('analyst')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                tone === 'analyst'
                  ? 'bg-white dark:bg-[#182230] text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              Concise Analyst
            </button>
            <button
              type="button"
              onClick={() => handleToneChange('coach')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                tone === 'coach'
                  ? 'bg-white dark:bg-[#182230] text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              Encouraging Coach
            </button>
          </div>
          <div className="sm:w-48">
            <UsageMeter
              label="Monthly Quota"
              used={state.arthurQuotaUsed}
              limit={entitlements.arthurMonthlyLimit}
            />
            {state.arthurQuotaUsed >= entitlements.arthurMonthlyLimit && (
              <button
                type="button"
                onClick={() => openPaywall('Upgrade to Pro for 500 Arthur AI prompts per month.')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer mt-1"
              >
                Upgrade for higher quota
              </button>
            )}
          </div>
        </div>
      </Card>

      {/* Desktop 2-Pane Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE: Chat & Composer */}
        <div className="lg:col-span-8 space-y-4 min-w-0">

      <ViewStateGate
        mode={dataViewMode}
        isEmpty={state.arthurMessages.length === 0}
        emptyTitle="Start a conversation with Arthur"
        emptyDescription="Ask about your savings rate, draft a transaction, or request a goal/SIP adjustment proposal."
        emptyActionLabel="Analyze my savings rate"
        onEmptyAction={() => sendArthurPrompt(ARTHUR_QUICK_PROMPTS[0])}
        onRetry={() => setDataViewMode('ready')}
      >
        <div className="space-y-4">
          {/* Messages Thread */}
          <div className="space-y-4">
            {state.arthurMessages.map((msg) => {
              const meta = msg as ArthurMessage & ArthurMessageMeta;
              const isGrounded = meta.grounding?.grounded;
              const routeTier = meta.model_routing?.route_tier;

              return (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`w-full max-w-2xl rounded-xl border p-4 sm:p-5 space-y-3 ${
                      msg.role === 'user'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100 max-w-lg'
                        : 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-medium opacity-70">
                        {msg.role === 'user' ? state.profile.name : 'Arthur'}
                      </div>
                      {msg.role === 'assistant' && (isGrounded !== undefined || routeTier) && (
                        <div className="flex items-center gap-1.5">
                          {isGrounded !== undefined && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                isGrounded
                                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              <ShieldCheck className="h-3 w-3" />
                              {isGrounded ? 'Grounded' : 'Check figures'}
                            </span>
                          )}
                          {routeTier && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-400 capitalize">
                              <Cpu className="h-3 w-3" />
                              {routeTier}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {msg.role === 'assistant' ? (
                      <MarkdownRenderer content={msg.content} />
                    ) : (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    )}

                    {msg.highlights && msg.highlights.length > 0 && (
                      <div className="grid grid-cols-3 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                        {msg.highlights.map((h) => (
                          <div key={h.label}>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{h.label}</div>
                            <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">{h.value}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Interactive Proposal Review Cards */}
                    {msg.proposals && msg.proposals.length > 0 && (
                      <div className="space-y-2.5 pt-2">
                        {msg.proposals.map((prop) => (
                          <div
                            key={prop.id}
                            className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                                  Proposed Change · {prop.impactLabel}
                                </div>
                                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                                  {prop.title}
                                </div>
                              </div>
                              <span
                                className={`text-xs font-medium shrink-0 ${
                                  prop.status === 'approved'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : prop.status === 'rejected'
                                      ? 'text-zinc-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {prop.status === 'approved'
                                  ? 'Approved'
                                  : prop.status === 'rejected'
                                    ? 'Rejected'
                                    : 'Awaiting review'}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                              {prop.summary}
                            </p>
                            {(prop.payload.category || prop.payload.subCategory) && (
                              <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                                Taxonomy: {String(prop.payload.category ?? '—')}
                                {prop.payload.subCategory ? ` → ${String(prop.payload.subCategory)}` : ''}
                              </div>
                            )}
                            {prop.status === 'pending' && (
                              <div className="flex items-center gap-2 pt-1">
                                <Button
                                  size="sm"
                                  onClick={() => resolveProposal(msg.id, prop.id, 'approved')}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => resolveProposal(msg.id, prop.id, 'rejected')}
                                >
                                  <X className="h-3.5 w-3.5" />
                                  Reject
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </ViewStateGate>

      {/* Composer */}
      <Card className="p-4">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <Input
            placeholder="Ask Arthur to analyze spending, draft a transaction, or adjust SIPs..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <Button type="submit" disabled={!input.trim()}>
            <Send className="h-4 w-4" />
            Send
          </Button>
          <Button
            variant="ghost"
            size="md"
            title="Reset conversation"
            aria-label="Reset conversation"
            onClick={clearArthurChat}
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        </form>
      </Card>
      </div>

      {/* RIGHT PANE: Live Digest & Balanced 2x2 Diagnostic Prompts */}
      <div className="lg:col-span-4 space-y-4 min-w-0">
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Periodic Review
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-3 w-3" />
                Live
              </span>
            </div>
            <div className="inline-flex rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#090d12] p-0.5">
              {(['daily', 'weekly', 'monthly'] as ReviewPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setReviewPeriod(p)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    reviewPeriod === p
                      ? 'bg-white dark:bg-[#182230] text-zinc-900 dark:text-zinc-100 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Income</div>
              <div className="font-mono pf-num text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {formatInr(review.income)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Expenses</div>
              <div className="font-mono pf-num text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {formatInr(review.expenses)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Net Cash Flow</div>
              <div
                className={`font-mono pf-num text-sm font-semibold ${
                  review.net >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatInr(review.net)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Savings Rate</div>
              <div className="font-mono pf-num text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {review.savingsRate !== null ? `${review.savingsRate}%` : '—'}
              </div>
            </div>
          </div>

          <ul className="space-y-1 border-t border-zinc-200 dark:border-white/[0.08] pt-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            {review.highlights.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Quick Diagnostics</div>
          <div className="grid grid-cols-2 gap-2">
            {ARTHUR_QUICK_PROMPTS.slice(0, 4).map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendArthurPrompt(prompt)}
                className="p-2.5 text-left text-[11px] leading-snug rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#090d12]/60 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </Card>
      </div>
      </div>
    </div>
  );
}
