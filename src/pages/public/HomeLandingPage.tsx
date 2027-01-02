import { Suspense, lazy, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { usePocketFi } from '../../store/PocketFiContext';
import { FEATURE_GROUPS, HOME_FAQ_TEASER } from '../../website/publicContent';
import {
  BillingCycle,
  PLAN_SUMMARY,
  PRO_BILLING_OPTIONS,
} from '../../website/publicPricing';
import { ProductPreviewStage } from '../../components/public/ProductPreviewStage';
import { ProductDemoShowcase } from '../../components/marketing/ProductDemoShowcase';
import { ArthurShowcase } from '../../components/public/ArthurShowcase';
import { CalculatorShowcase } from '../../components/public/CalculatorShowcase';
import { Button } from '../../components/ui';

const HeroWealthScene3D = lazy(() =>
  import('../../components/public/HeroWealthScene3D').then((m) => ({
    default: m.HeroWealthScene3D,
  }))
);

function Scene3DFallback() {
  return (
    <div className="relative h-[360px] sm:h-[430px] lg:h-[470px] w-full rounded-2xl border border-white/10 bg-[#0b100f] p-7 flex flex-col justify-between pf-stage-shadow">
      <div className="space-y-1">
        <div className="text-xs text-zinc-400">Net Worth Snapshot</div>
        <div className="font-mono tabular-nums text-4xl font-bold text-zinc-100">₹42.0 L</div>
        <div className="text-xs font-mono tabular-nums text-emerald-400">+₹1.33 L / mo · 84% FIRE</div>
      </div>
      <div className="flex items-end gap-2.5 h-36">
        {[24, 34, 42, 50, 58, 66, 74, 84, 92, 100].map((pct, i) => (
          <div
            key={i}
            className={`flex-1 rounded-t-sm ${i >= 6 ? 'bg-emerald-500' : 'bg-zinc-700/80'}`}
            style={{ height: `${pct}%` }}
          />
        ))}
      </div>
      <div className="text-[11px] text-zinc-500">Loading interactive 3D view…</div>
    </div>
  );
}

const PROOF_METRICS = [
  { value: '7 × 3', label: 'Free budget envelopes', detail: 'Categories with nested sub-category caps' },
  { value: '1,500', label: 'Monte Carlo paths', detail: 'CPI-aware retirement stress tests on Pro' },
  { value: '10', label: 'Free calculators', detail: 'Instant FIRE, SIP, EMI & goal projections' },
];

export function HomeLandingPage() {
  const { navigate, state } = usePocketFi();
  const [cycle, setCycle] = useState<BillingCycle>('annual');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const selectedPro = PRO_BILLING_OPTIONS.find((o) => o.id === cycle) ?? PRO_BILLING_OPTIONS[1];

  return (
    <div className="w-full overflow-x-hidden">
      {/* 1. Editorial Hero + Interactive 3D Financial Sculpture */}
      <section className="relative bg-zinc-50 dark:bg-[#070a09] pf-grid-light dark:pf-grid-dark pt-28 pb-16 sm:pt-32 sm:pb-20 lg:pt-36 lg:pb-24 border-b border-zinc-200 dark:border-white/[0.07]">
        {/* Restrained ambient emerald illumination */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(48% 45% at 72% 38%, rgba(16,185,129,0.11) 0%, transparent 70%)',
          }}
        />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 space-y-12 sm:space-y-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 space-y-6"
            >
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Built for Indian households · INR, Lakh &amp; Crore native
              </p>

              <h1
                className="font-display font-bold tracking-[-0.03em] text-zinc-950 dark:text-zinc-50 leading-[1.06]"
                style={{ fontSize: 'clamp(2.4rem, 4.7vw, 3.85rem)' }}
              >
                Your wealth, structured with calm precision.
              </h1>

              <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
                Unify bank accounts, nested Category → Sub-Category budgets, CSV/XLSX imports, and CPI-aware FIRE simulations — with an AI assistant that never changes your data without explicit approval.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  onClick={() => navigate(state.authenticated ? '/app/overview' : '/app/signup')}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
                >
                  {state.authenticated ? 'Open Workspace' : 'Start Free'}
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => navigate('/features')}
                  className="bg-white/80 dark:bg-transparent border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] whitespace-nowrap shrink-0"
                >
                  Explore Features
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 pt-1">
                <span>Manual &amp; CSV/XLSX imports only</span>
                <span aria-hidden="true">·</span>
                <span>No bank credentials required</span>
                <span aria-hidden="true">·</span>
                <span>DPDP-aligned controls</span>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6"
            >
              <Suspense fallback={<Scene3DFallback />}>
                <HeroWealthScene3D />
              </Suspense>
            </motion.div>
          </div>

          {/* 3-column proof strip directly beneath hero split */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 border-t border-zinc-200 dark:border-white/[0.08]">
            {PROOF_METRICS.map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-zinc-50">
                  {item.value}
                </div>
                <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">{item.label}</div>
                <p className="text-xs text-zinc-500 leading-snug">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Realistic Product Interface Previews */}
      <section className="bg-white dark:bg-[#090d0c] py-20 sm:py-24 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Inside PocketFi</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Every rupee, envelope, and asset class in one legible interface.
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Switch views below to preview how PocketFi presents your net worth trend, expandable sub-category budgets, and portfolio allocation.
            </p>
          </div>

          <ProductPreviewStage />
          <div className="pt-8">
            <ProductDemoShowcase />
          </div>
        </div>
      </section>

      {/* 3. Light Architectural Editorial Storytelling — Track, Budget, Plan, Understand, Learn */}
      <section className="bg-[#f6f7f6] pf-grid-light text-zinc-900 py-20 sm:py-24 border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-xl space-y-2.5">
              <p className="text-xs font-medium text-emerald-700">Core capabilities</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900">
                Five ways PocketFi brings your money into focus.
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 leading-relaxed">
                Track cash flow, budget by sub-category, plan goals and FIRE, understand net worth, and learn with confidence.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/features')}
              className="self-start md:self-auto bg-white border-zinc-300 text-zinc-900 hover:bg-zinc-50"
            >
              View full feature breakdown
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Asymmetric editorial bento layout */}
          <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
            {FEATURE_GROUPS.map((group, idx) => {
              const spanClass =
                idx === 0 || idx === 1
                  ? 'md:col-span-3'
                  : 'md:col-span-2';
              return (
                <motion.div
                  key={group.id}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35, delay: idx * 0.04 }}
                  className={`${spanClass} rounded-2xl border border-zinc-200 bg-white p-6 sm:p-7 flex flex-col justify-between gap-6 pf-card-depth-light`}
                >
                  <div className="space-y-3">
                    <div className="text-xs font-mono tabular-nums font-semibold text-emerald-700">
                      0{idx + 1}. {group.title}
                    </div>
                    <h3 className="font-display text-xl font-bold tracking-tight text-zinc-900">
                      {group.title}
                    </h3>
                    <p className="text-sm text-zinc-600 leading-relaxed">{group.summary}</p>
                  </div>

                  <div className="space-y-4">
                    <ul className="space-y-2 pt-4 border-t border-zinc-100">
                      {group.items.slice(0, idx < 2 ? 4 : 3).map((pt) => (
                        <li key={pt} className="flex items-start gap-2 text-xs text-zinc-700">
                          <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => navigate('/features', group.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                    >
                      Explore {group.title}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Arthur AI Approval-Gated Showcase (Dark Stage) */}
      <section className="bg-[#070a09] py-20 sm:py-24 border-b border-white/[0.07]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <ArthurShowcase />
        </div>
      </section>

      {/* 5. Interactive Financial Calculator Showcase (Light Surface) */}
      <section className="bg-[#f6f7f6] text-zinc-900 py-20 sm:py-24 border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <CalculatorShowcase />
        </div>
      </section>

      {/* 6. Premium Pricing Section (Dark Stage) */}
      <section className="bg-[#070a09] pf-grid-dark py-20 sm:py-24 border-b border-white/[0.07]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-4">
            <p className="text-xs font-medium text-emerald-400">Pricing</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50">
              Start free. Upgrade only when you outgrow the basics.
            </h2>
            <p className="text-sm sm:text-base text-zinc-400">
              Simple, transparent INR pricing. Cancel anytime from Settings.
            </p>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-white/10 bg-white/[0.03] mt-2">
              {PRO_BILLING_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCycle(opt.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    cycle === opt.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {opt.label}
                  {opt.id === 'annual' ? ' · Save 15%' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Free plan */}
            <div className="rounded-2xl border border-white/10 bg-[#0c1110] p-7 flex flex-col justify-between gap-7">
              <div className="space-y-5">
                <div>
                  <h3 className="font-display text-xl font-bold text-zinc-100">
                    {PLAN_SUMMARY.free.name}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">{PLAN_SUMMARY.free.tagline}</p>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-4xl font-bold text-zinc-50">
                    {PLAN_SUMMARY.free.price}
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">Free forever · No card required</p>
                </div>
                <ul className="space-y-2.5 pt-5 border-t border-white/[0.08] text-xs text-zinc-300">
                  {[
                    'Up to 10 accounts & net worth tracking',
                    '7 budget categories · 3 sub-categories each',
                    '2 active goals (earn up to 2 more)',
                    '5 CSV/XLSX statement uploads per month',
                    '10 Arthur AI messages per month',
                    '1 JSON data export per month',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                variant="secondary"
                onClick={() => navigate('/app/signup')}
                className="w-full bg-transparent border-white/15 text-zinc-100 hover:bg-white/[0.06]"
              >
                Start Free
              </Button>
            </div>

            {/* Pro plan */}
            <div className="rounded-2xl border border-emerald-500/50 bg-[#0f1715] p-7 flex flex-col justify-between gap-7 pf-stage-shadow">
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xl font-bold text-zinc-50">
                      PocketFi {PLAN_SUMMARY.pro.name}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1">{PLAN_SUMMARY.pro.tagline}</p>
                  </div>
                  {selectedPro.badge && (
                    <span className="text-xs font-medium text-emerald-400 shrink-0">
                      {selectedPro.badge}
                    </span>
                  )}
                </div>
                <div>
                  <div className="font-mono tabular-nums text-4xl font-bold text-zinc-50">
                    {selectedPro.price}
                  </div>
                  <p className="text-xs text-emerald-400 mt-1">{selectedPro.sublabel}</p>
                </div>
                <ul className="space-y-2.5 pt-5 border-t border-white/[0.08] text-xs text-zinc-200">
                  {[
                    'Unlimited accounts, categories & sub-categories',
                    'Unlimited financial goals & tracking',
                    'Unlimited CSV/XLSX statement uploads & exports',
                    'Monte Carlo FIRE simulations (1,500 paths)',
                    'Investment allocation planner & advanced health score',
                    '500 Arthur AI messages per month',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                onClick={() => navigate('/app/signup')}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                Get PocketFi Pro
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="text-center">
            <button
              type="button"
              onClick={() => navigate('/pricing')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-emerald-400 cursor-pointer"
            >
              View full feature matrix &amp; refund policy
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 7. FAQ Section (Light Editorial Surface) */}
      <section className="bg-[#ffffff] text-zinc-900 py-20 sm:py-24">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-emerald-700">Questions &amp; answers</p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-zinc-900">
                Frequently asked
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/faq')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer self-start sm:self-auto"
            >
              View all FAQs
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-zinc-200 border-y border-zinc-200">
            {HOME_FAQ_TEASER.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer group"
                  >
                    <span className="text-sm sm:text-base font-semibold text-zinc-900 group-hover:text-emerald-700 transition-colors">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-zinc-500 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-emerald-600' : ''
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <p className="pb-5 text-sm text-zinc-600 leading-relaxed max-w-2xl">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 8. Closing Conversion Band (Dark Obsidian) */}
      <section className="bg-[#090d0c] py-20 sm:py-24 border-t border-white/[0.08]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-6">
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50 leading-tight">
            Build a calmer money system in five minutes.
          </h2>
          <p className="text-sm sm:text-base text-zinc-400 max-w-xl mx-auto leading-relaxed">
            Start free with up to 10 accounts, 7 budget categories, and approval-gated Arthur AI — no bank passwords required.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Button
              size="lg"
              onClick={() => navigate(state.authenticated ? '/app/overview' : '/app/signup')}
              className="bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              {state.authenticated ? 'Open Workspace' : 'Create Free Account'}
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              size="lg"
              variant="secondary"
              onClick={() => navigate('/tools')}
              className="bg-transparent border-white/15 text-zinc-100 hover:bg-white/[0.06]"
            >
              Try Free Calculators
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
