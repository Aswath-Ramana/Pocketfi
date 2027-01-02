import { authApi } from './api/authApi';
import { BackendProfileDTO } from './api/contracts';
import { LAST_TXNID_KEY } from './billing';
import { runClerkSignOut } from './clerkSso';

const PENDING_OTP_KEY = 'pocketfi.pending_otp.v1';
const SESSION_MARKER_KEY = 'pocketfi.auth_session.v1';

export interface PendingOtpState {
  purpose: 'signup' | 'reset' | 'reactivate';
  email: string;
  message?: string;
}

export function savePendingOtp(state: PendingOtpState): void {
  try {
    window.sessionStorage.setItem(PENDING_OTP_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function readPendingOtp(): PendingOtpState | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_OTP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOtpState>;
    if (!parsed.email || !parsed.purpose) return null;
    return {
      purpose: parsed.purpose,
      email: parsed.email,
      message: parsed.message,
    };
  } catch {
    return null;
  }
}

export function clearPendingOtp(): void {
  try {
    window.sessionStorage.removeItem(PENDING_OTP_KEY);
  } catch {
    // Ignore
  }
}

export function setAuthSession(userId: string, email?: string): void {
  try {
    window.sessionStorage.setItem(SESSION_MARKER_KEY, JSON.stringify({ userId, email }));
  } catch {
    // Ignore
  }
}

export function clearAuthSession(): void {
  try {
    window.sessionStorage.removeItem(SESSION_MARKER_KEY);
  } catch {
    // Ignore
  }
}

export function hasStoredSession(): boolean {
  try {
    return Boolean(window.sessionStorage.getItem(SESSION_MARKER_KEY));
  } catch {
    return false;
  }
}

export async function bootstrapSession(): Promise<BackendProfileDTO | null> {
  try {
    const profile = await authApi.fetchMe();
    if (profile?.user_id) {
      setAuthSession(profile.user_id, profile.email);
    }
    return profile;
  } catch {
    clearAuthSession();
    return null;
  }
}

export async function refreshSession(): Promise<boolean> {
  return authApi.refreshSession();
}

export async function logoutSession(): Promise<void> {
  await authApi.signOut();
  await runClerkSignOut();
  clearAuthSession();
  clearPendingOtp();
  // Clear user-scoped client caches & preferences on sign-out for shared-device hygiene
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith('pf_reviewed_txs_') || k === LAST_TXNID_KEY)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Non-fatal
  }
  try {
    if (typeof caches !== 'undefined') {
      await caches.delete('pocketfi-api-v1');
    }
  } catch {
    // Non-fatal
  }
}
