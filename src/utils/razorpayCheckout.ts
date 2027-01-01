import { apiRequest } from '../services/api/client';
import { LAST_TXNID_KEY } from '../services/billing';

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, handler: (resp: { error?: { description?: string }; reason?: string }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const RAZORPAY_SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise: Promise<void> | null = null;

export function loadRazorpayScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Window unavailable'));
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay checkout script')));
      return;
    }
    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Failed to load Razorpay checkout script'));
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

export interface CheckoutOrderPayload {
  order_id: string;
  key_id?: string;
  amount_paise: number;
  currency?: string;
  txnid?: string;
  plan_name?: string;
}

export async function runRazorpayPlanCheckout(
  planId: string,
  prefill?: { name?: string; email?: string },
): Promise<{ txnid: string; verified: boolean }> {
  const order = await apiRequest<CheckoutOrderPayload>('/billing/checkout', {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId }),
  });

  const txnid = order.txnid || order.order_id;
  try {
    window.localStorage.setItem(LAST_TXNID_KEY, txnid);
  } catch {
    // Ignore storage quota errors
  }

  await loadRazorpayScript();
  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new Error('Razorpay SDK failed to initialize.');
  }

  const keyId =
    order.key_id ||
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_RAZORPAY_KEY_ID) ||
    '';

  if (!keyId) {
    throw new Error('Razorpay key_id is not configured.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const rzp = new RazorpayCtor({
      key: keyId,
      amount: order.amount_paise,
      currency: order.currency || 'INR',
      name: 'PocketFi',
      description: order.plan_name || 'PocketFi Pro',
      order_id: order.order_id,
      prefill,
      theme: { color: '#10B981' },
      handler: (resp: RazorpayCheckoutResponse) => {
        void apiRequest('/billing/verify', {
          method: 'POST',
          body: JSON.stringify({
            razorpay_order_id: resp.razorpay_order_id,
            razorpay_payment_id: resp.razorpay_payment_id,
            razorpay_signature: resp.razorpay_signature,
          }),
        })
          .then(() => {
            if (!settled) {
              settled = true;
              resolve({ txnid, verified: true });
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error('Payment verification failed.'));
            }
          });
      },
      modal: {
        ondismiss: () => {
          if (!settled) {
            settled = true;
            reject(new Error('Checkout cancelled before payment completion.'));
          }
        },
      },
    });

    rzp.on('payment.failed', (resp) => {
      if (!settled) {
        settled = true;
        reject(new Error(resp?.error?.description || resp?.reason || 'Payment failed.'));
      }
    });

    rzp.open();
  });
}
