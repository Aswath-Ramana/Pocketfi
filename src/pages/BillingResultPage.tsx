import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { LAST_TXNID_KEY, fetchBillingPaymentStatus, fetchEntitlements } from '../services/billing';
import { Button, Card } from '../components/ui';

function readTxnidFromRoute(hashAnchor: string): string {
  const fromAnchor = new URLSearchParams(hashAnchor).get('txnid');
  if (fromAnchor) return fromAnchor;
  try {
    return window.localStorage.getItem(LAST_TXNID_KEY) || '';
  } catch {
    return '';
  }
}

export function BillingResultPage({ status: initialMode }: { status: 'success' | 'failure' | 'pending' }) {
  const { route, navigate, updateProfile, pushToast } = usePocketFi();
  const [txnid] = useState(() => readTxnidFromRoute(route.hash));
  const [state, setState] = useState<'polling' | 'active' | 'pending' | 'failed'>(
    initialMode === 'failure' ? 'failed' : initialMode === 'success' && !txnid ? 'active' : 'polling',
  );
  const [message, setMessage] = useState(
    initialMode === 'failure'
      ? 'No charges were captured. You can retry checkout anytime from Settings.'
      : 'Confirming your payment with PocketFi billing…',
  );

  const checkOnce = useCallback(async (): Promise<'active' | 'pending' | 'failed'> => {
    if (!txnid) return initialMode === 'failure' ? 'failed' : initialMode === 'success' ? 'active' : 'pending';
    try {
      const res = await fetchBillingPaymentStatus(txnid);
      if (res.status === 'captured' || res.premium) {
        updateProfile({ planTier: 'pro' });
        void fetchEntitlements().catch(() => {});
        setState('active');
        setMessage('Your PocketFi Pro plan is active. All Pro quotas and Monte Carlo FIRE are unlocked.');
        return 'active';
      }
      if (res.status === 'failed') {
        setState('failed');
        setMessage('Payment was declined or cancelled. No Pro charges were captured.');
        return 'failed';
      }
      setState('pending');
      setMessage('Payment received. Activation is awaiting Razorpay webhook confirmation.');
      return 'pending';
    } catch {
      setState(initialMode === 'failure' ? 'failed' : 'pending');
      return initialMode === 'failure' ? 'failed' : 'pending';
    }
  }, [txnid, initialMode, updateProfile]);

  useEffect(() => {
    if (initialMode === 'failure' || !txnid) return;
    let cancelled = false;
    let attempts = 0;
    let timer: number | undefined;

    const poll = async () => {
      attempts += 1;
      const outcome = await checkOnce();
      if (cancelled || outcome === 'active' || outcome === 'failed') return;
      if (attempts < 12) {
        timer = window.setTimeout(() => void poll(), 2000);
      } else {
        setState('pending');
        setMessage('Payment verification is taking a little longer. Click Refresh Status in a moment.');
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [initialMode, txnid, checkOnce]);

  const iconConfig = {
    polling: { icon: Loader2, cls: 'text-emerald-600 dark:text-emerald-400 animate-spin', title: 'Verifying payment…' },
    active: { icon: CheckCircle2, cls: 'text-emerald-600 dark:text-emerald-400', title: 'Payment confirmed' },
    pending: { icon: Clock, cls: 'text-amber-600 dark:text-amber-400', title: 'Payment verification pending' },
    failed: { icon: XCircle, cls: 'text-red-600 dark:text-red-400', title: 'Payment could not be completed' },
  }[state];

  const Icon = iconConfig.icon;

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f8f9fa] dark:bg-zinc-950 px-4">
      <Card className="w-full max-w-md p-8 text-center space-y-4">
        <div
          className={`mx-auto h-12 w-12 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center ${iconConfig.cls}`}
        >
          <Icon className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">{iconConfig.title}</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">{message}</p>
        {txnid && <p className="text-[11px] font-mono text-zinc-400">Ref: {txnid}</p>}
        <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
          {state === 'pending' && (
            <Button
              variant="secondary"
              onClick={() =>
                void checkOnce().then((res) => {
                  if (res === 'active') pushToast('Plan activated', 'PocketFi Pro is active.', 'success');
                })
              }
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Status
            </Button>
          )}
          <Button onClick={() => navigate(state === 'active' ? '/app/overview' : '/app/settings')}>
            {state === 'active' ? 'Go to Overview' : state === 'failed' ? 'Retry in Settings' : 'Return to Settings'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
