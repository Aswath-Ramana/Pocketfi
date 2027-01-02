import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthenticateWithRedirectCallback,
  ClerkProvider,
  useAuth,
  useClerk,
  useSignIn,
} from '@clerk/clerk-react';
import { Loader2 } from 'lucide-react';
import { Button } from './ui';
import {
  getAppOrigin,
  getClerkProviderUrls,
  getSsoCallbackUrl,
  isSuspiciousOAuthCallback,
  isUsableClerkPublishableKey,
  registerClerkSignOutHook,
  waitForClerkSession,
} from '../services/clerkSso';

const CLERK_PUBLISHABLE_KEY =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CLERK_PUBLISHABLE_KEY) ||
  '';

export const isClerkEnabled = isUsableClerkPublishableKey(CLERK_PUBLISHABLE_KEY);

export function ClerkAppProvider({ children }: { children: React.ReactNode }) {
  const clerkUrls = useMemo(() => getClerkProviderUrls(), []);
  const allowedRedirectOrigins = useMemo(() => {
    const origin = getAppOrigin();
    if (!origin) return undefined;
    const origins = new Set<string>([origin]);
    if (origin.startsWith('https://')) {
      origins.add(origin.replace('https://', 'http://'));
    }
    return [...origins];
  }, []);

  if (!isClerkEnabled) {
    return <>{children}</>;
  }

  return (
    <ClerkProvider
      publishableKey={CLERK_PUBLISHABLE_KEY}
      {...clerkUrls}
      allowedRedirectOrigins={allowedRedirectOrigins}
    >
      <ClerkSignOutBridge />
      {children}
    </ClerkProvider>
  );
}

function ClerkSignOutBridge() {
  const { signOut } = useClerk();
  useEffect(() => {
    registerClerkSignOutHook(async () => {
      await signOut();
    });
    return () => registerClerkSignOutHook(null);
  }, [signOut]);
  return null;
}

export const ClerkWrapper = ClerkAppProvider;

/** Google-only OAuth button (Apple SSO intentionally omitted per product decision). */
export function ClerkSsoButtons({
  disabled,
  onError,
  onFallbackNavigate,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onFallbackNavigate: () => void;
}) {
  if (!isClerkEnabled) {
    return (
      <Button
        variant="secondary"
        className="w-full"
        disabled={disabled}
        onClick={onFallbackNavigate}
      >
        Continue with Google
      </Button>
    );
  }
  return <ClerkGoogleButtonInner disabled={disabled} onError={onError} />;
}

function ClerkGoogleButtonInner({
  disabled,
  onError,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
}) {
  const { signIn, isLoaded } = useSignIn();
  const { isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [busy, setBusy] = useState(false);

  const startGoogleOAuth = async () => {
    if (!isLoaded || !signIn) return;
    setBusy(true);
    const callbackUrl = getSsoCallbackUrl();
    const doRedirect = () =>
      signIn.authenticateWithRedirect({
        strategy: 'oauth_google',
        redirectUrl: callbackUrl,
        redirectUrlComplete: callbackUrl,
      });

    try {
      // Clear any stale Clerk browser session so Google SSO doesn't fail with "already signed in"
      if (isSignedIn) {
        await signOut();
      }
      await doRedirect();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/already signed in/i.test(msg)) {
        try {
          await signOut();
          await doRedirect();
          return;
        } catch (retryErr) {
          setBusy(false);
          onError(retryErr instanceof Error ? retryErr.message : 'Could not start Google sign-in.');
          return;
        }
      }
      setBusy(false);
      onError(msg || 'Could not start Google sign-in.');
    }
  };

  return (
    <Button
      variant="secondary"
      className="w-full"
      disabled={disabled || !isLoaded || busy}
      onClick={() => void startGoogleOAuth()}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      Continue with Google
    </Button>
  );
}

export function ClerkCallbackTokenBridge({
  onToken,
  onError,
}: {
  onToken: (token: string) => void;
  onError: (msg: string) => void;
}) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const requestedRef = useRef(false);

  useEffect(() => {
    if (isSuspiciousOAuthCallback()) {
      onError('Google sign-in expired or was cancelled. Please try again.');
      return;
    }
    if (!isLoaded || !isSignedIn || requestedRef.current) return;
    requestedRef.current = true;
    void waitForClerkSession(getToken)
      .then((token) => {
        if (!token) {
          onError('Google signed in, but no session token was returned.');
          return;
        }
        onToken(token);
      })
      .catch((err) => {
        onError(err instanceof Error ? err.message : 'Failed to retrieve Clerk session token.');
      });
  }, [isLoaded, isSignedIn, getToken, onToken, onError]);

  if (isLoaded && !isSignedIn && !isSuspiciousOAuthCallback()) {
    return (
      <AuthenticateWithRedirectCallback
        signInFallbackRedirectUrl="/#/app/sso/callback"
        signUpFallbackRedirectUrl="/#/app/sso/callback"
      />
    );
  }

  return null;
}
