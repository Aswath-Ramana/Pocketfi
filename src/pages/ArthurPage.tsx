import React, { useState } from 'react';
import { Check, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { ARTHUR_QUICK_PROMPTS } from '../mocks/arthurEngine';
import { Button, Card, Input, ViewStateGate } from '../components/ui';
import { UsageMeter } from '../components/BillingWidgets';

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    sendArthurPrompt(input);
    setInput('');
  };

  return (
    <div className="space-y-[var(--section-gap,1.5rem)] max-w-4xl mx-auto">
      {/* Quota Meter Card */}
      <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Arthur Assistant
              <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                · Simulated local advisor
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Every change is drafted as a Proposal Review Card and requires your approval.
            </p>
          </div>
        </div>
        <div className="sm:w-56 space-y-2 shrink-0">
          <UsageMeter
            label="Monthly Quota"
            used={state.arthurQuotaUsed}
            limit={entitlements.arthurMonthlyLimit}
          />
          {state.arthurQuotaUsed >= entitlements.arthurMonthlyLimit && (
            <button
              type="button"
              onClick={() => openPaywall('Upgrade to Pro for 50 Arthur AI prompts per month.')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Upgrade for higher quota
            </button>
          )}
        </div>
      </Card>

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
            {state.arthurMessages.map((msg) => (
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
                  <div className="text-xs font-medium opacity-70">
                    {msg.role === 'user' ? state.profile.name : 'Arthur'}
                  </div>
                  <p className="text-sm leading-relaxed">{msg.content}</p>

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
            ))}
          </div>
        </div>
      </ViewStateGate>

      {/* Quick Suggestions & Composer */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {ARTHUR_QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => sendArthurPrompt(prompt)}
              className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:border-emerald-600 dark:hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>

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
  );
}
