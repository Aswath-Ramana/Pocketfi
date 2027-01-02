import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  Lock,
  Mail,
  Shield,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';
import { PUBLIC_CALC_META } from '../mocks/marketingData';
import { usePocketFi } from '../store/PocketFiContext';
import { Button, Card, Field, Input, Textarea } from '../components/ui';
import { ProductDemoShowcase } from '../components/marketing/ProductDemoShowcase';
import {
  ABOUT_PHILOSOPHY,
  CANCELLATION_SECTIONS,
  FAQ_SECTIONS,
  FEATURE_GROUPS,
  HOME_FAQ_TEASER,
  LEGAL_LAST_UPDATED,
  PRIVACY_SECTIONS,
  PUBLIC_SUPPORT_EMAIL,
  REFUND_SECTIONS,
  SECURITY_BLOCKS,
  TERMS_SECTIONS,
} from '../website/publicContent';
import {
  BillingCycle,
  PLAN_FEATURE_MATRIX,
  PLAN_SUMMARY,
  PRO_BILLING_OPTIONS,
  cellLabel,
} from '../website/publicPricing';
import { submitPublicContact } from '../services/api/publicApi';

const CONTACT_CATEGORIES = [
  'Account',
  'Billing',
  'Technical issue',
  'Data & Privacy',
  'Feedback',
  'Other',
] as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PILLAR_ICONS = {
  track: BarChart3,
  budget: Wallet,
  plan: Target,
  understand: Shield,
  learn: Sparkles,
} as const;

export function LandingPage() {
  const { navigate } = usePocketFi();

  return (
    <div className="space-y-20">
      {/* Upgraded Hero with live Swiss-ledger snapshot panel */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center pt-2 sm:pt-6">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
            Built for Indian households · INR, L &amp; Cr native
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-[1.08]">
            Calm wealth tracking, sub-category budgets &amp; FIRE clarity.
          </h1>
          <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
            Bring accounts, nested Category → Sub-Category envelopes, CSV/XLSX statement imports, and CPI-aware Monte Carlo early retirement modeling into one crisp workspace.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button size="lg" onClick={() => navigate('/app/signup')}>
              Start Free
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button size="lg" variant="secondary" onClick={() => navigate('/app/overview')}>
              Open Workspace
            </Button>
            <Button size="lg" variant="ghost" onClick={() => navigate('/tools')}>
              Try Calculators
            </Button>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Manual accounts &amp; local CSV/XLSX imports only · No bank credentials required
          </p>
        </div>

        {/* Crisp Swiss-ledger interactive snapshot preview */}
        <div className="lg:col-span-5">
          <Card className="p-5 sm:p-6 space-y-5 bg-white dark:bg-zinc-900 shadow-sm">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Net Worth Snapshot</div>
                <div className="font-mono tabular-nums text-3xl font-bold mt-0.5">₹42.0 L</div>
              </div>
              <div className="text-right">
                <div className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  +₹1.33 L / mo
                </div>
                <div className="text-[11px] text-zinc-500">58% savings rate</div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-500">50 / 30 / 20 Monthly Split</span>
                <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">₹2,28,000 income</span>
              </div>
              <div className="h-2 rounded-full overflow-hidden flex bg-zinc-100 dark:bg-zinc-800">
                <div className="bg-zinc-900 dark:bg-zinc-100" style={{ width: '48%' }} />
                <div className="bg-zinc-400 dark:bg-zinc-500" style={{ width: '21%' }} />
                <div className="bg-emerald-600" style={{ width: '31%' }} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                <div><span className="text-zinc-500 font-sans">Needs </span>48%</div>
                <div><span className="text-zinc-500 font-sans">Wants </span>21%</div>
                <div className="text-emerald-700 dark:text-emerald-400"><span className="text-zinc-500 font-sans">Saved </span>31%</div>
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Food → Groceries</span>
                <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">₹14,820 / ₹18,000</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Housing → Rent</span>
                <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">₹38,000 / ₹38,000</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">FIRE Target (Age 47)</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">84% success</span>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Proof Metrics Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: 'Currency Formatting', value: '₹ / L / Cr', hint: 'Tabular INR grouping with clean sign placement' },
          { label: 'Envelope Precision', value: '7 × 3', hint: '7 budget categories & 3 sub-categories each on Free' },
          { label: 'FIRE Stress Tests', value: '1,500 paths', hint: 'Inflation-aware Indian CPI Monte Carlo on Pro' },
        ].map((stat) => (
          <Card key={stat.label} className="p-5 space-y-1.5">
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{stat.label}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {stat.value}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{stat.hint}</p>
          </Card>
        ))}
      </section>

      {/* Five Pillars */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">Five ways PocketFi brings your money into focus</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              Track, budget, plan, understand, and learn in one calm workspace.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/features')}>
            Explore all features
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURE_GROUPS.map((group) => {
            const Icon = PILLAR_ICONS[group.id];
            return (
              <Card key={group.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center text-emerald-600">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="text-base font-semibold">{group.title}</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">{group.summary}</p>
                </div>
                <div className="space-y-3">
                  <ul className="space-y-1.5">
                    {group.items.slice(0, 3).map((pt) => (
                      <li key={pt} className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => navigate('/features', group.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Explore {group.title}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Free Calculators */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">Free Financial Calculators</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              Run instant FIRE, SIP, EMI, and emergency fund projections without signing up.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/tools')}>
            View all 10
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PUBLIC_CALC_META.slice(0, 4).map((calc) => (
            <Card key={calc.slug} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">{calc.title}</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{calc.description}</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => navigate(`/tools/${calc.slug}`)}>
                Open {calc.shortTitle}
              </Button>
            </Card>
          ))}
        </div>
      </section>

      {/* Pricing Teaser */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">Start free. Upgrade when you need more.</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              Transparent INR pricing — no hidden fees.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/pricing')}>
            Compare plans
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-6 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {PLAN_SUMMARY.free.name}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums">{PLAN_SUMMARY.free.price}</div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{PLAN_SUMMARY.free.tagline}</p>
          </Card>
          <Card className="p-6 space-y-2 border-emerald-500/50 dark:border-emerald-600/50">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {PLAN_SUMMARY.pro.name}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums">
              {PLAN_SUMMARY.pro.monthly} · {PLAN_SUMMARY.pro.annual} · {PLAN_SUMMARY.pro.lifetime}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{PLAN_SUMMARY.pro.tagline}</p>
          </Card>
        </div>
      </section>

      {/* FAQ Teaser */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <h2 className="font-display text-2xl font-bold tracking-tight">Common questions</h2>
          <Button variant="ghost" size="sm" onClick={() => navigate('/faq')}>
            View all FAQs
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {HOME_FAQ_TEASER.map((item) => (
            <Card key={item.q} className="p-4 space-y-1.5">
              <h3 className="text-sm font-semibold">{item.q}</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">{item.a}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* Closing CTA */}
      <Card className="p-8 sm:p-10 text-center space-y-4 bg-zinc-900 dark:bg-zinc-900 text-white border-zinc-800">
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Ready to build a calmer money system?
        </h2>
        <p className="text-sm text-zinc-400 max-w-xl mx-auto">
          Start free with 10 accounts, 7 budget categories, and approval-gated Arthur AI proposals.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Button onClick={() => navigate('/app/signup')}>Create Free Account</Button>
          <Button
            variant="secondary"
            className="bg-zinc-800 border-zinc-700 text-zinc-100 hover:bg-zinc-700"
            onClick={() => navigate('/pricing')}
          >
            Compare Plans
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function PricingPage() {
  const { navigate } = usePocketFi();
  const [cycle, setCycle] = useState<BillingCycle>('annual');
  const selectedPro = PRO_BILLING_OPTIONS.find((o) => o.id === cycle) ?? PRO_BILLING_OPTIONS[1];

  return (
    <div className="space-y-12">
      <div className="text-center max-w-2xl mx-auto space-y-4">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">Simple, transparent INR pricing</h1>
        <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400">
          Start free forever. Upgrade to PocketFi Pro for unlimited budgets, goals, and 500 Arthur AI messages per month.
        </p>
        <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-1">
          {PRO_BILLING_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCycle(opt.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                cycle === opt.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {opt.label}
              {opt.badge ? ` (${opt.badge})` : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
        <Card className="p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold">{PLAN_SUMMARY.free.name}</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{PLAN_SUMMARY.free.tagline}</p>
            </div>
            <div>
              <div className="text-3xl font-bold font-mono tabular-nums">{PLAN_SUMMARY.free.price}</div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Free forever · No card required</p>
            </div>
            <ul className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300">
              {[
                'Up to 10 accounts & net worth tracking',
                '7 budget categories · 3 sub-categories each',
                '2 goals (earn up to 2 more)',
                '5 statement uploads / month',
                '10 Arthur AI messages / month',
                '1 data export / month',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <Button variant="secondary" onClick={() => navigate('/app/signup')}>
            Start Free
          </Button>
        </Card>

        <Card className="p-6 flex flex-col justify-between gap-6 border-emerald-500 dark:border-emerald-600 ring-1 ring-emerald-500/20">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">PocketFi {PLAN_SUMMARY.pro.name}</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{PLAN_SUMMARY.pro.tagline}</p>
              </div>
              {selectedPro.badge && (
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                  {selectedPro.badge}
                </span>
              )}
            </div>

            <div>
              <div className="text-3xl font-bold font-mono tabular-nums">{selectedPro.price}</div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{selectedPro.sublabel}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                <span>Monthly: {PLAN_SUMMARY.pro.monthly}</span>
                <span>·</span>
                <span>Annual: {PLAN_SUMMARY.pro.annual}</span>
                <span>·</span>
                <span>Lifetime: {PLAN_SUMMARY.pro.lifetime}</span>
              </div>
            </div>

            <ul className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300">
              {[
                'Unlimited accounts, budgets & sub-categories',
                'Unlimited financial goals',
                'Unlimited CSV/XLSX statement uploads',
                'Monte Carlo FIRE & investment allocation planner',
                'Advanced health score & monthly financial review',
                '500 Arthur AI messages / month & AI scenario planning',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <Button onClick={() => navigate('/app/signup')}>Get Pro</Button>
        </Card>
      </div>

      <section className="max-w-4xl mx-auto space-y-4">
        <h2 className="text-xl font-bold">Feature comparison</h2>
        <Card className="overflow-x-auto">
          <table className="min-w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                <th className="p-3.5 font-semibold">Feature</th>
                <th className="p-3.5 font-semibold">Free (₹0)</th>
                <th className="p-3.5 font-semibold text-emerald-700 dark:text-emerald-400">Pro</th>
              </tr>
            </thead>
            <tbody>
              {PLAN_FEATURE_MATRIX.map((row) => (
                <tr key={row.label} className="border-b border-zinc-100 dark:border-zinc-800/70 last:border-0">
                  <td className="p-3.5 font-medium text-zinc-800 dark:text-zinc-200">{row.label}</td>
                  <td className="p-3.5 text-zinc-500 dark:text-zinc-400">{cellLabel(row.free)}</td>
                  <td className="p-3.5 text-zinc-700 dark:text-zinc-200">{cellLabel(row.pro)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="max-w-4xl mx-auto space-y-3">
        <h2 className="text-xl font-bold">Billing &amp; policies</h2>
        <Card className="p-5 space-y-2.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          <p>
            <strong className="text-zinc-900 dark:text-zinc-100">Billing options:</strong> Pro is available at ₹49/month, ₹499/year (Best value), or ₹999 lifetime one-time.
          </p>
          <p>
            <strong className="text-zinc-900 dark:text-zinc-100">Cancellation:</strong> Cancel anytime in Settings → PocketFi Pro.{' '}
            <button type="button" onClick={() => navigate('/cancellation-policy')} className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">
              Cancellation Policy
            </button>
          </p>
          <p>
            <strong className="text-zinc-900 dark:text-zinc-100">Refunds:</strong> 7-day prorated refund for annual plan if requested; lifetime plan refundable within 7 days.{' '}
            <button type="button" onClick={() => navigate('/refund-policy')} className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">
              Refund Policy
            </button>
          </p>
        </Card>
      </section>
    </div>
  );
}

export function FeaturesPage() {
  const { navigate, route } = usePocketFi();

  useEffect(() => {
    if (route.hash) {
      const target = document.getElementById(route.hash);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [route.hash]);

  return (
    <div className="space-y-10">
      <div className="max-w-2xl space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">Five ways PocketFi brings your money into focus</h1>
        <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400">
          Track what comes in and goes out. Budget it. Plan ahead. Understand the whole picture. Learn as you go.
        </p>
      </div>

      <div className="space-y-4">
        {FEATURE_GROUPS.map((group, idx) => (
          <Card
            key={group.id}
            id={group.id}
            className="p-6 sm:p-7 grid grid-cols-1 md:grid-cols-3 gap-6 items-start scroll-mt-24"
          >
            <div className="md:col-span-2 space-y-2">
              <div className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                0{idx + 1}. {group.title}
              </div>
              <h2 className="font-display text-xl font-bold tracking-tight">{group.title}</h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">{group.summary}</p>
            </div>
            <ul className="space-y-2.5">
              {group.items.map((pt) => (
                <li key={pt} className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => navigate('/app/signup')}>Start Free</Button>
        <Button variant="secondary" onClick={() => navigate('/tools')}>
          Open Calculators
        </Button>
      </div>

      <ProductDemoShowcase className="pt-6 border-t border-zinc-200 dark:border-white/[0.08]" />
    </div>
  );
}

export function SecurityPage() {
  const { navigate } = usePocketFi();

  return (
    <div className="space-y-10">
      <div className="max-w-2xl space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <Shield className="h-3.5 w-3.5" />
          Privacy-first architecture
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
          Security and privacy are foundational to PocketFi.
        </h1>
        <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400">
          We design PocketFi to protect sensitive financial information at every layer — with DPDP-aligned controls, local statement parsing, and approval-gated AI.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {SECURITY_BLOCKS.map((block) => (
          <Card key={block.title} className="p-6 space-y-2">
            <div className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center text-emerald-600">
              <Lock className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold pt-1">{block.title}</h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{block.body}</p>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => navigate('/privacy')}>
          Read Privacy Notice
        </Button>
        <Button variant="secondary" onClick={() => navigate('/terms')}>
          Read Terms of Service
        </Button>
      </div>
    </div>
  );
}

export function AboutPage() {
  const { navigate } = usePocketFi();

  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
          PocketFi is built to make personal finance easier to understand.
        </h1>
        <p className="text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
          We help you bring your financial picture together, understand it, plan around it, and build better habits — without mandatory bank-credential sharing.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-6 space-y-2">
          <h2 className="text-base font-semibold">The problem</h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Financial information is fragmented across bank accounts, cards, investment accounts, loans, spreadsheets, and statements. PocketFi unifies the picture so you can act with clarity.
          </p>
        </Card>
        <Card className="p-6 space-y-2">
          <h2 className="text-base font-semibold">The PocketFi approach</h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Bring the financial picture together, understand it, plan around it, and build better habits — with structured workflows and Arthur, our approval-gated AI assistant.
          </p>
        </Card>
      </div>

      <Card className="p-6 space-y-4">
        <h2 className="text-lg font-semibold">7-point product philosophy</h2>
        <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm text-zinc-700 dark:text-zinc-300">
          {ABOUT_PHILOSOPHY.map((item, idx) => (
            <li key={item} className="flex items-center gap-2.5">
              <span className="font-mono text-xs font-semibold text-emerald-600">0{idx + 1}</span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-6 space-y-2">
          <h2 className="text-base font-semibold">What PocketFi is</h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            A personal finance management, budgeting, FIRE planning, and financial education platform built for Indian households.
          </p>
        </Card>
        <Card className="p-6 space-y-2">
          <h2 className="text-base font-semibold">What PocketFi isn&apos;t</h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            PocketFi is not a bank, broker, lender, insurance provider, or regulated investment advisor. Scenarios are for educational purposes only.
          </p>
        </Card>
      </div>

      <Button onClick={() => navigate('/contact')}>Get in Touch</Button>
    </div>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState<string>('Account');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccess('');
    setError('');

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();

    if (!trimmedName || !EMAIL_REGEX.test(trimmedEmail) || !trimmedSubject || !trimmedMessage) {
      setError('Please enter your name, a valid email address, a subject, and a message.');
      return;
    }

    setLoading(true);
    try {
      const res = await submitPublicContact({
        name: trimmedName,
        email: trimmedEmail,
        category,
        subject: trimmedSubject,
        message: trimmedMessage,
      });
      setSuccess(`${res.message} Reference: #${res.reference}`);
      setName('');
      setEmail('');
      setCategory('Account');
      setSubject('');
      setMessage('');
    } catch {
      setError(`We could not submit your request right now. Please email ${PUBLIC_SUPPORT_EMAIL}.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold tracking-tight">Contact Us</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Account, billing, technical, and DPDP privacy questions all go to one team.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
        <Card className="p-5 space-y-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
            <Mail className="h-4 w-4" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Direct email
            </p>
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
              className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:underline break-all"
            >
              {PUBLIC_SUPPORT_EMAIL}
            </a>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 pt-1">
              Include your registered PocketFi email for faster billing or privacy help.
            </p>
          </div>
        </Card>

        <Card className="md:col-span-2 p-6">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full Name">
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  autoComplete="name"
                />
              </Field>
              <Field label="Email Address">
                <Input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </Field>
            </div>
            <Field label="Category">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              >
                {CONTACT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Subject">
              <Input
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your question"
              />
            </Field>
            <Field label="Message">
              <Textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="How can we help?"
              />
            </Field>
            {success && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400" role="status">
                {success}
              </p>
            )}
            {error && (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? 'Sending…' : 'Send Message'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

export function FaqPage() {
  const { navigate } = usePocketFi();
  const [openKey, setOpenKey] = useState<string | null>('General-0');

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-2 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">Frequently Asked Questions</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Organized answers about accounts, budgeting, Arthur AI, Pro plans, and privacy.
        </p>
      </div>

      <div className="space-y-8">
        {FAQ_SECTIONS.map((section) => (
          <section key={section.title} className="space-y-3">
            <h2 className="text-lg font-semibold">{section.title}</h2>
            <div className="space-y-2">
              {section.items.map((item, idx) => {
                const key = `${section.title}-${idx}`;
                const panelId = `faq-panel-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idx}`;
                const isOpen = openKey === key;
                return (
                  <Card key={item.q} className="overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenKey(isOpen ? null : key)}
                      className="w-full flex items-center justify-between gap-4 p-4 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <span className="text-sm font-semibold">{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div
                        id={panelId}
                        role="region"
                        className="px-4 pb-4 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed border-t border-zinc-100 dark:border-zinc-800 pt-3 space-y-2"
                      >
                        <p>{item.a}</p>
                        {item.link && item.linkLabel && (
                          <button
                            type="button"
                            onClick={() => navigate(item.link!)}
                            className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline cursor-pointer"
                          >
                            {item.linkLabel} →
                          </button>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const LEGAL_META = {
  terms: {
    title: 'Terms of Service',
    sections: TERMS_SECTIONS,
  },
  privacy: {
    title: 'Privacy Notice (DPDP-Aligned)',
    sections: PRIVACY_SECTIONS,
  },
  'refund-policy': {
    title: 'Refund Policy',
    sections: REFUND_SECTIONS,
  },
  'cancellation-policy': {
    title: 'Cancellation Policy',
    sections: CANCELLATION_SECTIONS,
  },
} as const;

export function LegalPage({
  docKey,
}: {
  docKey: 'terms' | 'privacy' | 'refund-policy' | 'cancellation-policy';
}) {
  const doc = LEGAL_META[docKey];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-2 border-b border-zinc-200 dark:border-zinc-800 pb-5">
        <h1 className="font-display text-3xl font-bold tracking-tight">{doc.title}</h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Last updated {LEGAL_LAST_UPDATED} · DPDP Grievance Officer: grievance@pocketfi.in (response within 7 business days).
        </p>
      </div>

      <div className="space-y-4">
        {doc.sections.map((section) => (
          <Card key={section.heading} className="p-5 space-y-2">
            <h2 className="text-base font-semibold">{section.heading}</h2>
            <div className="space-y-2">
              {section.paragraphs.map((p, idx) => (
                <p key={idx} className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {p}
                </p>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { navigate } = usePocketFi();

  return (
    <Card className="max-w-xl mx-auto p-8 text-center space-y-4 my-10">
      <p className="text-xs font-mono uppercase tracking-widest text-zinc-500 dark:text-zinc-400">404</p>
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">We couldn&apos;t find that page.</h1>
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        The page you&apos;re looking for may have moved or the address may be incorrect.
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        <Button onClick={() => navigate('/')}>Go to PocketFi</Button>
        <Button variant="secondary" onClick={() => navigate('/features')}>
          Explore Features
        </Button>
        <Button variant="ghost" onClick={() => navigate('/tools')}>
          Calculators
        </Button>
      </div>
    </Card>
  );
}
