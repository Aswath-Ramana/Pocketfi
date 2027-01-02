import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Shield,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { authApi } from '../services/api';
import {
  clearPendingOtp,
  readPendingOtp,
  savePendingOtp,
  setAuthSession,
} from '../services/session';
import {
  ClerkCallbackTokenBridge,
  ClerkSsoButtons,
  isClerkEnabled,
} from '../components/ClerkWrapper';
import { ABOUT_PHILOSOPHY, POCKETFI_OBJECTIVES } from '../website/publicContent';
import {
  parseCurrentAge,
  parsePositiveMoney,
  parseRetirementAge,
} from '../utils/onboardingValidation';
import { Button, Card, Field, Input } from '../components/ui';

type OtpPurpose = 'signup' | 'reset' | 'reactivate';

function computePasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: '', color: 'bg-zinc-200 dark:bg-zinc-800' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-red-500' };
  if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-emerald-500' };
  return { score: 4, label: 'Strong', color: 'bg-emerald-600' };
}

function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { navigate } = usePocketFi();
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8f9fa] dark:bg-zinc-950 px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Public Site
          </button>
          <button
            type="button"
            onClick={() => navigate('/security')}
            className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            Security &amp; DPDP
          </button>
        </div>

        <Card className="p-6 sm:p-7 space-y-5">
          <div className="space-y-1.5">
            <div className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-display font-bold text-sm mb-3">
              P
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              {title}
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</p>
          </div>
          {children}
        </Card>
      </div>
    </div>
  );
}

function OtpVerificationPanel({
  purpose,
  email,
  initialInfo,
  onVerified,
  onBack,
}: {
  purpose: OtpPurpose;
  email: string;
  initialInfo?: string;
  onVerified: (profile?: { email: string; name?: string; userId?: string; isAdmin?: boolean; onboardingCompleted?: boolean }) => void;
  onBack: () => void;
}) {
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(initialInfo ?? null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (otpCode.trim().length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    if (purpose === 'reset') {
      if (newPassword.length < 8) {
        setError('New password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      if (purpose === 'reset') {
        const res = await authApi.resetPassword({
          email,
          otpCode: otpCode.trim(),
          password: newPassword,
          confirmPassword,
        });
        clearPendingOtp();
        const p = res.profile;
        onVerified(
          p
            ? {
                email: p.email,
                name: p.name,
                userId: p.user_id,
                isAdmin: Boolean(p.is_admin),
                onboardingCompleted: p.onboarding_completed,
              }
            : { email },
        );
      } else {
        const res = await authApi.verifySignupOtp(email, otpCode.trim());
        clearPendingOtp();
        const p = res.profile;
        onVerified(
          p
            ? {
                email: p.email,
                name: p.name,
                userId: p.user_id,
                isAdmin: Boolean(p.is_admin),
                onboardingCompleted: p.onboarding_completed,
              }
            : { email },
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || loading) return;
    setError(null);
    try {
      const res = await authApi.resendOtp(email, purpose);
      setCooldown(Number(res.resend_cooldown_seconds) || 30);
      setInfo(res.message ?? `New code sent to ${email}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend OTP right now.');
    }
  };

  return (
    <form onSubmit={handleVerify} className="space-y-4">
      {info && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          {info}
        </div>
      )}

      <Field label="6-Digit Verification Code (OTP)">
        <Input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={otpCode}
          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="123456"
          className="font-mono tracking-[0.35em] text-center text-base"
          required
        />
      </Field>

      {purpose === 'reset' && (
        <>
          <Field label="New Password">
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              required
            />
          </Field>
          <Field label="Confirm New Password">
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              autoComplete="new-password"
              required
            />
          </Field>
        </>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <Button type="submit" className="w-full" disabled={loading || otpCode.length < 6}>
        {loading
          ? 'Verifying…'
          : purpose === 'reset'
            ? 'Reset Password & Sign In'
            : purpose === 'reactivate'
              ? 'Verify & Reactivate Account'
              : 'Verify OTP & Activate Account'}
      </Button>

      <div className="flex items-center justify-between text-xs pt-1">
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || loading}
          className="text-emerald-700 dark:text-emerald-400 hover:underline disabled:text-zinc-400 disabled:no-underline cursor-pointer"
        >
          {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend verification code'}
        </button>
        <button
          type="button"
          onClick={() => {
            clearPendingOtp();
            onBack();
          }}
          className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
        >
          Change email
        </button>
      </div>
    </form>
  );
}

export function LoginPage() {
  const { navigate, setAuthenticated, updateProfile, pushToast } = usePocketFi();
  const pending = useMemo(() => readPendingOtp(), []);

  const [mode, setMode] = useState<'login' | 'forgot' | 'otp'>(() =>
    pending && (pending.purpose === 'reset' || pending.purpose === 'reactivate') ? 'otp' : 'login',
  );
  const [otpPurpose, setOtpPurpose] = useState<OtpPurpose>(pending?.purpose ?? 'reactivate');
  const [email, setEmail] = useState(pending?.email ?? '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(pending?.message ?? null);

  const finalizeSignIn = (profile: {
    email: string;
    name?: string;
    userId?: string;
    currency?: string;
    isAdmin?: boolean;
    onboardingCompleted?: boolean;
  }) => {
    if (profile.userId) setAuthSession(profile.userId, profile.email);
    updateProfile({
      email: profile.email,
      role: profile.isAdmin ? 'admin' : 'user',
      ...(profile.name ? { name: profile.name } : {}),
      ...(profile.currency === 'INR' || profile.currency === 'USD' || profile.currency === 'EUR'
        ? { currency: profile.currency }
        : {}),
    });
    setAuthenticated(true);
    pushToast('Signed in', `Welcome back, ${profile.email}`, 'success');
    navigate(profile.onboardingCompleted === false ? '/app/onboarding' : '/app/overview');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authApi.signInWithPassword(email.trim(), password);
      if (res.suspendedOtpRequired) {
        savePendingOtp({ purpose: 'reactivate', email: res.email, message: res.message });
        setOtpPurpose('reactivate');
        setInfo(res.message ?? `Account is suspended. Enter the OTP sent to ${res.email}.`);
        setMode('otp');
        return;
      }
      finalizeSignIn(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const clean = email.trim();
      const res = await authApi.forgotPassword(clean);
      const msg = res.message ?? `Password reset OTP sent to ${clean}.`;
      savePendingOtp({ purpose: 'reset', email: clean, message: msg });
      setOtpPurpose('reset');
      setInfo(msg);
      setMode('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send password reset OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f8f9fa] dark:bg-zinc-950 px-4 py-8 lg:py-10">
      <div className="w-full max-w-md lg:max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        <aside className="hidden lg:flex lg:col-span-6 flex-col justify-between rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-8">
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-2.5 cursor-pointer"
              >
                <span className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-display font-bold text-sm">
                  P
                </span>
                <span className="font-display text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                  PocketFi
                </span>
              </button>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <Shield className="h-3.5 w-3.5" />
                DPDP-first privacy controls
              </span>
            </div>

            <div className="space-y-2.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
                Objective of PocketFi
              </p>
              <h2 className="font-display text-2xl xl:text-[1.75rem] font-bold tracking-tight leading-snug text-zinc-900 dark:text-zinc-100">
                Make personal finance calm, legible, and private for Indian households.
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Replace fragmented spreadsheets and credential-sharing trackers with one disciplined ledger for cash flow, budgets, investments, and FIRE math.
              </p>
            </div>

            <div className="space-y-3.5">
              {POCKETFI_OBJECTIVES.map((obj, idx) => (
                <div key={obj.title} className="flex items-start gap-3">
                  <div className="mt-0.5 h-5 w-5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 text-[11px] font-mono font-semibold tabular-nums">
                    {idx + 1}
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{obj.title}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">{obj.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-6 mt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
            <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
              {ABOUT_PHILOSOPHY.slice(0, 4).map((principle) => (
                <span
                  key={principle}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400"
                >
                  <Sparkles className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  {principle}
                </span>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
              >
                Explore the PocketFi website
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/security')}
                className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                Security &amp; DPDP
              </button>
            </div>
          </div>
        </aside>

        <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-2 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Public Site
            </button>
            <button
              type="button"
              onClick={() => navigate('/privacy')}
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              Privacy Notice
            </button>
          </div>

          <Card className="p-6 sm:p-7 space-y-5">
            <div className="space-y-1.5">
              <div className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-display font-bold text-sm mb-3">
                P
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                {mode === 'forgot'
                  ? 'Reset your password'
                  : mode === 'otp'
                    ? otpPurpose === 'reactivate'
                      ? 'Reactivate your account'
                      : 'Enter reset OTP'
                    : 'Sign in to PocketFi'}
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {mode === 'forgot'
                  ? 'We will send a 6-digit reset OTP to your registered email.'
                  : mode === 'otp'
                    ? `Verification code sent to ${email}`
                    : 'DPDP-first privacy controls · Encrypted session'}
              </p>
            </div>

            {mode === 'otp' ? (
              <OtpVerificationPanel
                purpose={otpPurpose}
                email={email}
                initialInfo={info ?? undefined}
                onVerified={(p) => finalizeSignIn(p ?? { email })}
                onBack={() => setMode('login')}
              />
            ) : mode === 'forgot' ? (
              <form onSubmit={handleForgot} className="space-y-4">
                <Field label="Registered Email">
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                </Field>
                {error && (
                  <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    {error}
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? 'Sending OTP…' : 'Send Password Reset OTP'}
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className="w-full text-center text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  Back to Sign In
                </button>
              </form>
            ) : (
              <>
                <form onSubmit={handleLogin} className="space-y-4">
                  <Field label="Email address">
                    <Input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      required
                    />
                  </Field>
                  <Field label="Password">
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      required
                    />
                  </Field>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('forgot');
                      }}
                      className="min-h-[44px] inline-flex items-center px-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  {error && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                      {error}
                    </div>
                  )}
                  <Button type="submit" className="w-full min-h-[44px]" disabled={submitting}>
                    {submitting ? 'Signing in…' : 'Sign In'}
                  </Button>
                </form>

                <div className="relative text-center text-xs text-zinc-400">
                  <div className="absolute inset-x-0 top-1/2 border-t border-zinc-200 dark:border-zinc-800" />
                  <span className="relative bg-white dark:bg-zinc-900 px-3">or continue with</span>
                </div>

                <ClerkSsoButtons
                  onError={(msg) => setError(msg)}
                  onFallbackNavigate={() => navigate('/app/sso/callback')}
                />

                <p className="text-center text-xs text-zinc-500">
                  New to PocketFi?{' '}
                  <button
                    type="button"
                    onClick={() => navigate('/app/signup')}
                    className="min-h-[44px] inline-flex items-center px-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Create an account
                  </button>
                </p>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

export function SignupPage() {
  const { navigate, updateProfile, setAuthenticated, pushToast } = usePocketFi();
  const pending = useMemo(() => readPendingOtp(), []);

  const [step, setStep] = useState<'form' | 'otp'>(() =>
    pending?.purpose === 'signup' ? 'otp' : 'form',
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState(pending?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [acceptDataSharing, setAcceptDataSharing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | undefined>(pending?.message);

  const strength = useMemo(() => computePasswordStrength(password), [password]);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const canSubmit =
    acceptPrivacy &&
    acceptDataSharing &&
    name.trim().length > 0 &&
    email.trim().length > 0 &&
    password.length >= 8 &&
    passwordsMatch;

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptPrivacy || !acceptDataSharing) {
      setError('Please accept both the Privacy Policy and Data-Sharing statement.');
      return;
    }
    setSubmitting(true);
    try {
      const cleanEmail = email.trim();
      const res = await authApi.signUpWithEmail({
        username: name.trim(),
        email: cleanEmail,
        password,
        confirmPassword,
        acceptPrivacyPolicy: acceptPrivacy,
        acceptDataSharing,
      });
      const msg = res.message ?? `Verification OTP sent to ${cleanEmail}.`;
      savePendingOtp({ purpose: 'signup', email: cleanEmail, message: msg });
      setInfo(msg);
      setStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame
      title={step === 'otp' ? 'Verify your email' : 'Create your PocketFi account'}
      subtitle={
        step === 'otp'
          ? `Enter the 6-digit OTP sent to ${email}`
          : 'DPDP-first privacy controls · Explicit consent required before signup.'
      }
    >
      {step === 'otp' ? (
        <OtpVerificationPanel
          purpose="signup"
          email={email}
          initialInfo={info}
          onVerified={(p) => {
            if (p?.userId) setAuthSession(p.userId, p.email);
            updateProfile({
              name: p?.name ?? (name.trim() || undefined),
              email: p?.email ?? email.trim(),
              role: p?.isAdmin ? 'admin' : 'user',
              consents: {
                termsAccepted: true,
                privacyAccepted: true,
                analyticsOptIn: false,
                emailUpdates: false,
              },
            });
            setAuthenticated(true);
            pushToast('Account verified', 'Proceeding to workspace setup.', 'success');
            navigate('/app/onboarding');
          }}
          onBack={() => setStep('form')}
        />
      ) : (
        <>
          <form onSubmit={handleSignup} className="space-y-4">
            <Field label="Full Name">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aswath Ramana"
                autoComplete="name"
                required
              />
            </Field>
            <Field label="Email address">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.in"
                autoComplete="email"
                required
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                required
              />
              {password.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className={`h-1 flex-1 rounded-full ${
                          lvl <= strength.score ? strength.color : 'bg-zinc-200 dark:bg-zinc-800'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-zinc-500">Strength: {strength.label}</p>
                </div>
              )}
            </Field>
            <Field
              label="Confirm Password"
              error={confirmPassword && !passwordsMatch ? 'Passwords do not match' : undefined}
            >
              <Input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                autoComplete="new-password"
                required
              />
            </Field>

            <div className="space-y-2.5 pt-1 text-xs text-zinc-600 dark:text-zinc-400">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptPrivacy}
                  onChange={(e) => setAcceptPrivacy(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600 shrink-0"
                />
                <span>
                  I accept the{' '}
                  <button
                    type="button"
                    onClick={() => navigate('/terms')}
                    className="text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
                  >
                    Terms of Service
                  </button>{' '}
                  and{' '}
                  <button
                    type="button"
                    onClick={() => navigate('/privacy')}
                    className="text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  .
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptDataSharing}
                  onChange={(e) => setAcceptDataSharing(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600 shrink-0"
                />
                <span>
                  I accept the data-sharing statement for workspace persistence and DPDP controls.
                </span>
              </label>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={submitting || !canSubmit}>
              {submitting ? 'Sending OTP…' : 'Create Account'}
            </Button>
          </form>

          <div className="relative text-center text-xs text-zinc-400">
            <div className="absolute inset-x-0 top-1/2 border-t border-zinc-200 dark:border-zinc-800" />
            <span className="relative bg-white dark:bg-zinc-900 px-3">or continue with</span>
          </div>

          <ClerkSsoButtons
            onError={(msg) => setError(msg)}
            onFallbackNavigate={() => navigate('/app/sso/callback')}
          />

          <p className="text-center text-xs text-zinc-500">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => navigate('/app/login')}
              className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Sign in
            </button>
          </p>
        </>
      )}
    </AuthFrame>
  );
}

export function OnboardingPage() {
  const { state, completeOnboarding, navigate, pushToast } = usePocketFi();
  const [step, setStep] = useState(1);
  const [name, setName] = useState(state.profile.name);
  const [city, setCity] = useState(state.profile.city);
  const [age, setAge] = useState(String(state.fireFacts.currentAge || 32));
  const [retireAge, setRetireAge] = useState(String(state.fireFacts.targetRetirementAge || 47));
  const [monthlyExpenses, setMonthlyExpenses] = useState(String(state.fireFacts.monthlyExpenses || 95000));
  const [monthlySip, setMonthlySip] = useState(String(state.fireFacts.monthlySip || 40000));
  const [goalName, setGoalName] = useState('Emergency Reserve (9 Months)');
  const [goalTarget, setGoalTarget] = useState('1000000');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void authApi
      .fetchOnboardingState()
      .then((res) => {
        if (!active) return;
        if (res.completed) {
          navigate('/app/overview');
          return;
        }
        if (typeof res.current_step === 'number' && res.current_step >= 1 && res.current_step <= 4) {
          setStep(res.current_step);
        }
      })
      .catch(() => {
        // Ignore if user hasn't started backend onboarding yet
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  const handleNextStep = async () => {
    setError(null);
    if (step === 1 && !name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (step === 2) {
      const curAge = parseCurrentAge(age);
      if (!curAge) {
        setError('Current age must be between 18 and 90.');
        return;
      }
      if (!parseRetirementAge(retireAge, curAge)) {
        setError('Target retirement age must be greater than current age (max 100).');
        return;
      }
      if (!parsePositiveMoney(monthlyExpenses)) {
        setError('Enter valid monthly expenses in INR.');
        return;
      }
    }
    const nextStep = Math.min(4, step + 1);
    setSaving(true);
    try {
      await authApi.patchOnboardingState({
        current_step: nextStep,
        profile: { name: name.trim(), city: city.trim() },
        household: {
          currentAge: Number(age),
          targetRetirementAge: Number(retireAge),
          monthlyExpenses: Number(monthlyExpenses),
          monthlySip: Number(monthlySip),
        },
      });
    } catch {
      // Allow UI progression even if patch fails transiently
    } finally {
      setSaving(false);
    }
    setStep(nextStep);
  };

  const handleFinish = async () => {
    setError(null);
    setSaving(true);
    try {
      await authApi.updateProfile({
        name: name.trim() || state.profile.name,
        city: city.trim() || state.profile.city,
      });
      await authApi.patchOnboardingState({
        completed: true,
        current_step: 4,
        goal: { name: goalName.trim(), targetAmount: Number(goalTarget) || 500000 },
      });
    } catch (err) {
      pushToast('Note', err instanceof Error ? err.message : 'Saved locally', 'neutral');
    } finally {
      setSaving(false);
    }

    completeOnboarding(
      { name: name.trim() || state.profile.name, city: city.trim() || state.profile.city },
      {
        currentAge: Number(age) || 32,
        targetRetirementAge: Number(retireAge) || 47,
        monthlyExpenses: Number(monthlyExpenses) || 95000,
        monthlySip: Number(monthlySip) || 40000,
      },
      goalName.trim()
        ? [
            {
              id: `gl_onb_${Date.now()}`,
              name: goalName.trim(),
              category: 'Starter',
              targetAmount: Math.max(10000, Number(goalTarget) || 500000),
              currentSaved: 0,
              targetDate: '2028-12-31',
              expectedReturn: 8,
              priority: 'high',
              linkedAssetCategory: 'fd',
            },
          ]
        : [],
    );
  };

  return (
    <AuthFrame
      title={`Workspace Setup · Step ${step} of 4`}
      subtitle="Configure your profile, household facts, manual accounts, and starting goal."
    >
      <div className="flex gap-1.5">
        {[1, 2, 3, 4].map((s) => (
          <div
            key={s}
            className={`h-1 flex-1 rounded-full ${s <= step ? 'bg-emerald-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
          />
        ))}
      </div>

      {step === 1 && (
        <div className="space-y-4">
          <Field label="Your Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="City">
            <Input value={city} onChange={(e) => setCity(e.target.value)} />
          </Field>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Current Age">
              <Input type="number" value={age} onChange={(e) => setAge(e.target.value)} className="font-mono" />
            </Field>
            <Field label="Target Retire Age">
              <Input type="number" value={retireAge} onChange={(e) => setRetireAge(e.target.value)} className="font-mono" />
            </Field>
          </div>
          <Field label="Monthly Expenses (₹)">
            <Input
              type="number"
              value={monthlyExpenses}
              onChange={(e) => setMonthlyExpenses(e.target.value)}
              className="font-mono"
            />
          </Field>
          <Field label="Monthly SIP (₹)">
            <Input
              type="number"
              value={monthlySip}
              onChange={(e) => setMonthlySip(e.target.value)}
              className="font-mono"
            />
          </Field>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-400">
          <p>
            PocketFi tracks bank, credit card, wallet, and investment accounts manually or via CSV/XLSX import. You currently have{' '}
            <strong className="text-zinc-900 dark:text-zinc-100">{state.accounts.length}</strong> accounts configured.
          </p>
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/assets', 'assets')}>
            Manage Portfolio Later
          </Button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <Field label="First Goal Name">
            <Input value={goalName} onChange={(e) => setGoalName(e.target.value)} />
          </Field>
          <Field label="Target Amount (₹)">
            <Input
              type="number"
              value={goalTarget}
              onChange={(e) => setGoalTarget(e.target.value)}
              className="font-mono"
            />
          </Field>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <Button variant="ghost" disabled={step === 1 || saving} onClick={() => setStep((s) => Math.max(1, s - 1))}>
          Back
        </Button>
        {step < 4 ? (
          <Button disabled={saving} onClick={() => void handleNextStep()}>
            Continue
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button disabled={saving} onClick={() => void handleFinish()}>
            {saving ? 'Saving…' : 'Finish Setup'}
          </Button>
        )}
      </div>
    </AuthFrame>
  );
}

export function BillingResultPage({ status }: { status: 'success' | 'failure' | 'pending' }) {
  const { navigate } = usePocketFi();

  const copy = {
    success: {
      icon: CheckCircle2,
      iconClass: 'text-emerald-600 dark:text-emerald-400',
      title: 'Payment confirmed',
      detail: 'Your PocketFi Pro plan is active. All Pro quotas and simulation limits are unlocked.',
      primary: 'Go to Overview',
      primaryRoute: '/app/overview' as const,
    },
    failure: {
      icon: XCircle,
      iconClass: 'text-red-600 dark:text-red-400',
      title: 'Payment could not be completed',
      detail: 'No charges were captured. Please review your billing option and try again from Settings.',
      primary: 'Retry in Settings',
      primaryRoute: '/app/settings' as const,
    },
    pending: {
      icon: Clock,
      iconClass: 'text-amber-600 dark:text-amber-400',
      title: 'Payment verification pending',
      detail: 'Your UPI or card authorization is awaiting confirmation. Check back shortly.',
      primary: 'Return to Settings',
      primaryRoute: '/app/settings' as const,
    },
  }[status];

  const Icon = copy.icon;

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f8f9fa] dark:bg-zinc-950 px-4">
      <Card className="w-full max-w-md p-8 text-center space-y-4">
        <div
          className={`mx-auto h-12 w-12 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center ${copy.iconClass}`}
        >
          <Icon className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">{copy.title}</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">{copy.detail}</p>
        <div className="pt-2 flex items-center justify-center gap-2">
          <Button onClick={() => navigate(copy.primaryRoute)}>{copy.primary}</Button>
          <Button variant="secondary" onClick={() => navigate('/app/overview')}>
            Overview
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function SsoCallbackPage() {
  const { navigate, setAuthenticated, updateProfile, pushToast } = usePocketFi();
  const [status, setStatus] = useState<'verifying' | 'error'>('verifying');
  const [errorMsg, setErrorMsg] = useState('');

  const exchangeToken = async (clerkToken?: string) => {
    const res = await authApi.completeSsoCallback({ clerkToken });
    if (res.suspendedOtpRequired && res.email) {
      savePendingOtp({ purpose: 'reactivate', email: res.email, message: res.message });
      navigate('/app/login');
      return;
    }
    if (res.otpRequired && res.email) {
      savePendingOtp({ purpose: 'signup', email: res.email, message: res.message });
      pushToast(
        'Verify your email',
        `Enter the 6-digit OTP sent to ${res.email} to complete Google sign-up.`,
        'neutral',
      );
      navigate('/app/signup');
      return;
    }
    if (res.ok) {
      if (res.userId) setAuthSession(res.userId, res.email);
      updateProfile({
        email: res.email,
        role: res.isAdmin ? 'admin' : 'user',
        ...(res.name ? { name: res.name } : {}),
      });
      setAuthenticated(true);
      pushToast(
        'Signed in',
        `Verified via Google SSO${res.isAdmin ? ' (Admin)' : ''}.`,
        'success',
      );
      navigate(res.onboardingCompleted === false ? '/app/onboarding' : '/app/overview');
    } else {
      setStatus('error');
      setErrorMsg(res.error ?? 'Could not complete Google sign-in.');
    }
  };

  useEffect(() => {
    if (isClerkEnabled) return;
    setStatus('error');
    setErrorMsg('VITE_CLERK_PUBLISHABLE_KEY is not configured. Restart Vite after setting it in .env.');
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f8f9fa] dark:bg-zinc-950 px-4">
      {isClerkEnabled && status === 'verifying' && (
        <ClerkCallbackTokenBridge
          onToken={(token) => void exchangeToken(token)}
          onError={(msg) => {
            setStatus('error');
            setErrorMsg(msg);
          }}
        />
      )}
      <Card className="w-full max-w-md p-8 text-center space-y-4">
        {status === 'verifying' ? (
          <>
            <div className="mx-auto h-12 w-12 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Verifying Google session…
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Exchanging your Clerk OAuth token with PocketFi backend…
            </p>
          </>
        ) : (
          <>
            <div className="mx-auto h-12 w-12 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 flex items-center justify-center text-red-600 dark:text-red-400">
              <XCircle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Sign-in interrupted</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{errorMsg}</p>
            <div className="pt-2 flex items-center justify-center gap-2">
              <Button onClick={() => navigate('/app/login')}>Return to Sign In</Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
