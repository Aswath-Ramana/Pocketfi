import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { Button } from '../ui';

type ProposalStatus = 'pending' | 'approved' | 'rejected';

export function ArthurShowcase() {
  const [status, setStatus] = useState<ProposalStatus>('pending');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
      <div className="lg:col-span-5 space-y-5">
        <p className="text-xs font-medium text-emerald-400">
          Arthur AI · Approval-gated planning
        </p>
        <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50 leading-tight">
          Intelligence that asks before it touches a rupee.
        </h2>
        <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
          Arthur explains cash flow, stress-tests FIRE dates, and drafts structured changes inside Proposal Review Cards. Nothing in your budgets, ledger, or goals updates until you explicitly click Approve.
        </p>
        <div className="space-y-2.5 pt-2 text-sm text-zinc-300">
          {[
            'Explains spending shifts across Category and Sub-Category envelopes',
            'Drafts actionable proposals with exact INR impact previews',
            '10 messages/month on Free · 500 messages/month on Pro',
          ].map((point) => (
            <div key={point} className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{point}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="lg:col-span-7">
        <div className="rounded-2xl border border-white/10 bg-[#0c1110] p-6 sm:p-7 pf-stage-shadow space-y-5">
          {/* Simulated prompt & response */}
          <div className="space-y-4">
            <div className="ml-auto max-w-md rounded-xl bg-white/[0.06] border border-white/[0.08] px-4 py-3 text-sm text-zinc-200">
              How can I hit my 9-month Emergency Reserve three months earlier without lowering my Nifty 50 SIP?
            </div>

            <div className="max-w-lg space-y-2 text-sm text-zinc-300 leading-relaxed">
              <div className="text-xs font-medium text-emerald-400">Arthur</div>
              <p>
                Over the last 90 days, <span className="font-mono tabular-nums text-zinc-100">Food → Dining Out</span> averaged{' '}
                <span className="font-mono tabular-nums text-zinc-100">₹10,480/mo</span> and{' '}
                <span className="font-mono tabular-nums text-zinc-100">Lifestyle → Subscriptions</span> holds two unused plans. Moving{' '}
                <span className="font-mono tabular-nums text-emerald-400">₹6,000/mo</span> closes your gap by 11 weeks while keeping equity SIPs intact.
              </p>
            </div>
          </div>

          {/* Interactive Proposal Review Card */}
          <div className="rounded-xl border border-white/10 bg-[#111816] p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-zinc-400">Proposal Review Card</div>
                <h3 className="text-base font-semibold text-zinc-100 mt-0.5">
                  Reallocate ₹6,000/mo to Emergency Reserve
                </h3>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  status === 'approved'
                    ? 'text-emerald-400'
                    : status === 'rejected'
                      ? 'text-red-400'
                      : 'text-amber-300'
                }`}
              >
                {status === 'approved'
                  ? 'Approved'
                  : status === 'rejected'
                    ? 'Rejected'
                    : 'Awaiting decision'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-white/[0.07] text-xs">
              <div className="space-y-1">
                <span className="text-zinc-500">From envelopes</span>
                <div className="font-mono tabular-nums text-zinc-200">
                  Dining Out −₹4,500 · Subscriptions −₹1,500
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-zinc-500">Projected impact</span>
                <div className="font-mono tabular-nums text-emerald-400">
                  Emergency Reserve goal: −3 months
                </div>
              </div>
            </div>

            <AnimatePresence mode="wait">
              {status === 'pending' ? (
                <motion.div
                  key="actions"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="flex flex-wrap items-center gap-2.5 pt-1"
                >
                  <Button
                    size="sm"
                    onClick={() => setStatus('approved')}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve change
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setStatus('rejected')}
                    className="bg-transparent border-white/15 text-zinc-200 hover:bg-white/5"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </Button>
                </motion.div>
              ) : (
                <motion.div
                  key="resolved"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs"
                >
                  <span className={status === 'approved' ? 'text-emerald-400' : 'text-zinc-400'}>
                    {status === 'approved'
                      ? 'Demo applied: your budget envelope preview updated cleanly.'
                      : 'Demo dismissed: zero records were modified.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStatus('pending')}
                    className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset preview
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
