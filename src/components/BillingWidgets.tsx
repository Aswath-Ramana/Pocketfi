import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Loader2, Lock } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { BillingPlanDTO } from '../services/api/contracts';
import {
  PAYWALL_EVENT_NAME,
  fetchBillingPlans,
  fetchEntitlements,
  redeemBillingPromo,
} from '../services/billing';
import { runRazorpayPlanCheckout } from '../utils/razorpayCheckout';
import { formatINR } from '../utils/format';
import { Button, Card, Field, Input, Modal } from './ui';

export function UsageMeter({
  label,
  used,
  limit,
  unit = '',
  className = '',
}: {
  label: string;
  used: number;
  limit: number;
  unit?: string;
  className?: string;
}) {
  const safeLimit = Math.max(1, limit);
  const pct = Math.min(100, (used / safeLimit) * 100);
  const atLimit = used >= limit;

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-zinc-500 dark:text-zinc-400 truncate">{label}</span>
        <span
          className={`font-mono tabular-nums font-medium shrink-0 ${
            atLimit ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-900 dark:text-zinc-100'
          }`}
        >
          {used}/{limit >= 999 ? '∞' : limit}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            atLimit ? 'bg-amber-500' : 'bg-emerald-600'
          }`}
          style={{ width: `${limit >= 999 ? Math.min(100, used * 2) : pct}%` }}
        />
      </div>
    </div>
  );
}

export function PremiumGate({
  featureTitle,
  description,
  children,
}: {
  featureTitle: string;
  description: string;
  children: React.ReactNode;
}) {
  const { state, openPaywall } = usePocketFi();
  const [allowed, setAllowed] = useState<boolean>(state.profile.planTier === 'pro');

  useEffect(() => {
    let active = true;
    if (state.profile.planTier === 'pro') {
      setAllowed(true);
      return;
    }
    if (!state.authenticated) {
      setAllowed(false);
      return;
    }
    void fetchEntitlements()
      .then((res) => {
        if (!active) return;
        const tier = res.plan_tier?.toLowerCase();
        setAllowed(tier === 'pro' || tier === 'wealth');
      })
      .catch(() => {
        if (active) setAllowed(state.profile.planTier === 'pro');
      });
    return () => {
      active = false;
    };
  }, [state.profile.planTier, state.authenticated]);

  if (allowed) {
    return <>{children}</>;
  }

  return (
    <div className="relative rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
      <div className="opacity-35 pointer-events-none select-none">{children}</div>
      <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 dark:bg-zinc-950/80 backdrop-blur-[2px] p-6 text-center">
        <div className="h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 flex items-center justify-center text-zinc-700 dark:text-zinc-200 mb-3">
          <Lock className="h-4 w-4" />
        </div>
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{featureTitle}</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm">{description}</p>
        <Button size="sm" className="mt-4" onClick={() => openPaywall(description)}>
          Upgrade to Pro
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

const FALLBACK_PRO_PLANS: BillingPlanDTO[] = [
  { id: 'pro_monthly', name: 'PocketFi Pro', price_inr: 49, cycle: 'monthly' },
  { id: 'pro_annual', name: 'PocketFi Pro', price_inr: 499, cycle: 'annual', badge: 'Best value' },
  { id: 'pro_lifetime', name: 'PocketFi Pro Lifetime', price_inr: 999, cycle: 'lifetime', badge: 'One-time' },
];

export function CheckoutPanel({
  initialPlanId = 'pro_annual',
  onCompleted,
}: {
  initialPlanId?: string;
  onCompleted?: () => void;
}) {
  const { state, updateProfile, navigate, pushToast } = usePocketFi();
  const [plans, setPlans] = useState<BillingPlanDTO[]>(FALLBACK_PRO_PLANS);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(initialPlanId);
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingPlans(true);
    void fetchBillingPlans()
      .then((res) => {
        if (!active) return;
        const paid = (res.plans ?? []).filter((p) => p.id !== 'free' && p.price_inr > 0);
        if (paid.length > 0) {
          setPlans(paid);
          if (!paid.some((p) => p.id === selectedPlanId)) {
            setSelectedPlanId(paid.find((p) => p.id === 'pro_annual')?.id ?? paid[0].id);
          }
        }
      })
      .catch(() => {
        // Keep catalog fallback only if unauthenticated/offline; server still enforces price at /billing/checkout
      })
      .finally(() => {
        if (active) setLoadingPlans(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPlanId]);

  const activePlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0];

  const applyPromo = async () => {
    if (!promoCode.trim()) return;
    setPromoBusy(true);
    setError(null);
    try {
      const res = await redeemBillingPromo(promoCode);
      pushToast('Promo applied', res.message || 'Offer redeemed.', 'success');
      updateProfile({ planTier: 'pro' });
      onCompleted?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid or expired promo code.';
      setError(msg);
      pushToast('Promo not applied', msg, 'error');
    } finally {
      setPromoBusy(false);
    }
  };

  const startCheckout = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const result = await runRazorpayPlanCheckout(activePlan.id, {
        name: state.profile.name,
        email: state.profile.email,
      });
      if (result.verified) {
        updateProfile({
          planTier: 'pro',
          billingCycle: activePlan.cycle === 'monthly' ? 'monthly' : 'annual',
        });
        pushToast('Payment confirmed', 'PocketFi Pro is now active.', 'success');
        onCompleted?.();
        navigate('/app/billing/success', `txnid=${encodeURIComponent(result.txnid)}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete checkout.';
      setError(msg);
      pushToast('Checkout incomplete', msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {loadingPlans ? (
        <div className="flex items-center gap-2 text-xs text-zinc-500 py-4">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading live plans from PocketFi billing…
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {plans.map((plan) => {
            const selected = plan.id === activePlan.id;
            const sublabel =
              plan.cycle === 'annual'
                ? `≈₹${Math.round(plan.price_inr / 12)}/mo · Save 15%`
                : plan.cycle === 'lifetime'
                  ? 'One-time · No renewal'
                  : 'Billed monthly · Cancel anytime';
            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => setSelectedPlanId(plan.id)}
                className={`p-4 rounded-xl border text-left cursor-pointer transition-colors ${
                  selected
                    ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/25'
                    : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 capitalize">
                    {plan.cycle ?? 'Pro'}
                  </span>
                  {plan.badge && (
                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {plan.badge}
                    </span>
                  )}
                </div>
                <div className="font-mono tabular-nums text-2xl font-semibold mt-1">
                  {formatINR(plan.price_inr)}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">{sublabel}</div>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-end gap-2">
        <div className="flex-1">
          <Field label="Promo Code">
            <Input
              placeholder="Enter promo code (if you have one)"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
            />
          </Field>
        </div>
        <Button variant="secondary" disabled={promoBusy || !promoCode.trim()} onClick={() => void applyPromo()}>
          {promoBusy ? 'Applying…' : 'Apply'}
        </Button>
      </div>

      <Card className="p-4 bg-zinc-50/70 dark:bg-zinc-950/60 space-y-2 text-xs">
        <div className="font-semibold text-zinc-900 dark:text-zinc-100">Order Summary</div>
        <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
          <span>
            {activePlan.name} ({activePlan.cycle ?? 'pro'})
          </span>
          <span className="font-mono tabular-nums">{formatINR(activePlan.price_inr)}</span>
        </div>
        <div className="flex justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          <span>Total Due</span>
          <span className="font-mono tabular-nums">{formatINR(activePlan.price_inr)}</span>
        </div>
        <div className="text-[11px] text-zinc-500">
          Secured by Razorpay · Server-verified checkout · Current tier:{' '}
          <span className="capitalize">{state.profile.planTier}</span>
        </div>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <Button className="w-full" disabled={submitting || loadingPlans} onClick={() => void startCheckout()}>
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Opening Razorpay…
          </>
        ) : (
          <>
            <Check className="h-4 w-4" />
            Continue to Razorpay ({formatINR(activePlan.price_inr)})
          </>
        )}
      </Button>
    </div>
  );
}

export function PaywallModal() {
  const { paywallReason, openPaywall, closePaywall, state, entitlements } = usePocketFi();
  const [arthurUsed, setArthurUsed] = useState(state.arthurQuotaUsed);
  const [arthurLimit, setArthurLimit] = useState(entitlements.arthurMonthlyLimit);
  const [importsUsed, setImportsUsed] = useState(state.imports.length);
  const [importsLimit, setImportsLimit] = useState(entitlements.maxMonthlyImports);

  useEffect(() => {
    const onPaywallEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      openPaywall(detail?.message || 'Upgrade to PocketFi Pro to unlock this feature.');
    };
    window.addEventListener(PAYWALL_EVENT_NAME, onPaywallEvent);
    return () => window.removeEventListener(PAYWALL_EVENT_NAME, onPaywallEvent);
  }, [openPaywall]);

  useEffect(() => {
    if (!paywallReason || !state.authenticated) return;
    let active = true;
    void fetchEntitlements()
      .then((res) => {
        if (!active) return;
        if (typeof res.usage?.arthur_messages_per_month === 'number') {
          setArthurUsed(res.usage.arthur_messages_per_month);
        }
        if (typeof res.limits?.arthur_messages_per_month === 'number') {
          setArthurLimit(res.limits.arthur_messages_per_month);
        }
        if (typeof res.usage?.csv_imports_per_month === 'number') {
          setImportsUsed(res.usage.csv_imports_per_month);
        }
        if (typeof res.limits?.csv_imports_per_month === 'number') {
          setImportsLimit(res.limits.csv_imports_per_month);
        }
      })
      .catch(() => {
        // Fallback to context meters
      });
    return () => {
      active = false;
    };
  }, [paywallReason, state.authenticated]);

  return (
    <Modal
      open={Boolean(paywallReason)}
      onClose={closePaywall}
      title="Upgrade to PocketFi Pro"
      description={paywallReason ?? 'Unlock higher household quotas and full simulation power.'}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
          <UsageMeter label="Arthur AI Prompts" used={arthurUsed} limit={arthurLimit} />
          <UsageMeter label="Monthly Imports" used={importsUsed} limit={importsLimit} />
        </div>
        <CheckoutPanel onCompleted={closePaywall} />
      </div>
    </Modal>
  );
}

export function UpgradeBanner({
  title,
  description,
  onUpgrade,
}: {
  title: string;
  description: string;
  onUpgrade: () => void;
}) {
  return (
    <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/25">
      <div className="space-y-0.5 min-w-0">
        <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</div>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">{description}</p>
      </div>
      <Button size="sm" onClick={onUpgrade} className="shrink-0">
        Upgrade to Pro
      </Button>
    </Card>
  );
}
