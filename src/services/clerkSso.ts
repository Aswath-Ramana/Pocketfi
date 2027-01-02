/**
 * Google-only Clerk SSO helpers adapted for PocketFi hash routing.
 */

export const isUsableClerkPublishableKey = (key: string | undefined | null): boolean => {
  const k = (key ?? '').trim();
  if (!k) return false;
  if (/placeholder|your_key|pk_test_xxx|replace_me/i.test(k)) return false;
  return k.startsWith('pk_test_') || k.startsWith('pk_live_');
};

export const getAppOrigin = (): string => {
  if (typeof window === 'undefined') return '';
  return window.location.origin;
};

export const appHashUrl = (hashPath: string): string => {
  const origin = getAppOrigin();
  const clean = hashPath.startsWith('/') ? hashPath : `/${hashPath}`;
  return `${origin}/#${clean}`;
};

export const getSsoCallbackUrl = (): string => `${getAppOrigin()}/#/app/sso/callback`;

export const getClerkProviderUrls = () => ({
  signInUrl: appHashUrl('/app/login'),
  signUpUrl: appHashUrl('/app/signup'),
  signInFallbackRedirectUrl: getSsoCallbackUrl(),
  signUpFallbackRedirectUrl: getSsoCallbackUrl(),
});

export const hasClerkOAuthCallbackParams = (): boolean => {
  if (typeof window === 'undefined') return false;
  const search = window.location.search || '';
  const hash = window.location.hash || '';
  return (
    search.includes('__clerk_status') ||
    search.includes('__clerk_redirect_url') ||
    search.includes('__clerk_handshake') ||
    hash.includes('__clerk_')
  );
};

export const isSuspiciousOAuthCallback = (): boolean => {
  if (typeof window === 'undefined') return false;
  const search = window.location.search || '';
  return /__clerk_status=(?:failed|expired)/i.test(search);
};

export const waitForClerkSession = async (
  getToken: () => Promise<string | null>,
  attempts = 8,
  delayMs = 250,
): Promise<string | null> => {
  for (let i = 0; i < attempts; i++) {
    const token = await getToken();
    if (token) return token;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return null;
};

let clerkSignOutHook: (() => Promise<void>) | null = null;

export function registerClerkSignOutHook(fn: (() => Promise<void>) | null): void {
  clerkSignOutHook = fn;
}

export async function runClerkSignOut(): Promise<void> {
  if (!clerkSignOutHook) return;
  try {
    await clerkSignOutHook();
  } catch {
    // Non-fatal: continue clearing PocketFi session
  }
}
