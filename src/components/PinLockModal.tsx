import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, Delete, ShieldCheck } from 'lucide-react';

export interface PinLockModalProps {
  /** Whether the PIN lock modal is currently open/locked. */
  isOpen: boolean;
  /** Mode: 'verify' for unlocking, 'setup' for setting a new 4-digit PIN. */
  mode?: 'verify' | 'setup';
  /** Called with the entered 4-digit PIN. Should return true if accepted, false if rejected. */
  onSubmitPin: (pin: string) => Promise<boolean> | boolean;
  /** Optional cancel handler (available in 'setup' mode; ignored when strictly locked). */
  onCancel?: () => void;
  /** Optional background inactivity timeout in ms that triggers onTimeoutLock. Defaults to 2 minutes. */
  backgroundTimeoutMs?: number;
  /** Optional callback fired when app stays backgrounded past backgroundTimeoutMs. */
  onTimeoutLock?: () => void;
  title?: string;
  subtitle?: string;
}

const PIN_LENGTH = 4;
const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * 4-digit App PIN lock modal.
 * - Never stores plaintext PIN in localStorage or sessionStorage.
 * - Supports accessible keyboard entry (0-9, Backspace, Enter) and touch keypad.
 * - Supports background visibility timeout to auto-lock when returning to the app.
 */
export const PinLockModal: React.FC<PinLockModalProps> = ({
  isOpen,
  mode = 'verify',
  onSubmitPin,
  onCancel,
  backgroundTimeoutMs = 120_000,
  onTimeoutLock,
  title,
  subtitle,
}) => {
  const [pin, setPin] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const resetPinState = useCallback(() => {
    setPin('');
    setError(null);
    setIsSubmitting(false);
  }, []);

  // Auto-lock after background timeout
  useEffect(() => {
    if (!onTimeoutLock || backgroundTimeoutMs <= 0) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible' && hiddenAtRef.current !== null) {
        const elapsed = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (elapsed >= backgroundTimeoutMs) {
          onTimeoutLock();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [backgroundTimeoutMs, onTimeoutLock]);

  useEffect(() => {
    if (isOpen) {
      resetPinState();
      inputRef.current?.focus();
    }
  }, [isOpen, resetPinState]);

  const submitPinValue = useCallback(
    async (value: string) => {
      if (value.length !== PIN_LENGTH || isSubmitting) return;
      setIsSubmitting(true);
      setError(null);
      try {
        const ok = await onSubmitPin(value);
        if (ok) {
          setPin('');
        } else {
          setPin('');
          setError(mode === 'setup' ? 'Could not save PIN. Try another 4-digit PIN.' : 'Incorrect PIN. Please try again.');
        }
      } catch {
        setPin('');
        setError('Unable to verify PIN right now. Please try again.');
      } finally {
        setIsSubmitting(false);
      }
    },
    [isSubmitting, mode, onSubmitPin]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (!/^\d$/.test(digit) || isSubmitting) return;
      setError(null);
      setPin((prev) => {
        if (prev.length >= PIN_LENGTH) return prev;
        const next = prev + digit;
        if (next.length === PIN_LENGTH) {
          void submitPinValue(next);
        }
        return next;
      });
    },
    [isSubmitting, submitPinValue]
  );

  const handleBackspace = useCallback(() => {
    if (isSubmitting) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [isSubmitting]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        appendDigit(event.key);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        handleBackspace();
      } else if (event.key === 'Enter' && pin.length === PIN_LENGTH) {
        event.preventDefault();
        void submitPinValue(pin);
      } else if (event.key === 'Escape' && mode === 'setup' && onCancel) {
        event.preventDefault();
        onCancel();
      }
    },
    [appendDigit, handleBackspace, mode, onCancel, pin, submitPinValue]
  );

  if (!isOpen) return null;

  const heading = title ?? (mode === 'setup' ? 'Set 4-Digit App PIN' : 'Enter App PIN');
  const description =
    subtitle ??
    (mode === 'setup'
      ? 'Protect your financial data with a 4-digit lock screen PIN.'
      : 'Enter your 4-digit PIN to unlock PocketFi.');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-lock-title"
      aria-describedby="pin-lock-desc"
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-xs rounded-2xl border border-slate-800 bg-slate-900 p-6 text-slate-100 shadow-2xl">
        <div className="mb-4 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-400">
            {mode === 'setup' ? <ShieldCheck className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
          </div>
          <h2 id="pin-lock-title" className="text-lg font-semibold">
            {heading}
          </h2>
          <p id="pin-lock-desc" className="mt-1 text-xs text-slate-400">
            {description}
          </p>
        </div>

        {/* Accessible hidden input for screen readers / numeric keyboards */}
        <label htmlFor="pin-lock-hidden-input" className="sr-only">
          4-digit PIN
        </label>
        <input
          id="pin-lock-hidden-input"
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={PIN_LENGTH}
          value={pin}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH);
            setError(null);
            setPin(digits);
            if (digits.length === PIN_LENGTH) {
              void submitPinValue(digits);
            }
          }}
          className="sr-only"
          aria-invalid={Boolean(error)}
        />

        {/* PIN dot indicators */}
        <div className="mb-4 flex items-center justify-center gap-3" aria-hidden="true">
          {Array.from({ length: PIN_LENGTH }).map((_, index) => {
            const filled = index < pin.length;
            return (
              <span
                key={index}
                className={`h-3.5 w-3.5 rounded-full border transition-all ${
                  filled
                    ? 'border-cyan-400 bg-cyan-400 scale-110'
                    : 'border-slate-600 bg-slate-800'
                }`}
              />
            );
          })}
        </div>

        {error && (
          <p role="alert" className="mb-3 text-center text-xs font-medium text-rose-400">
            {error}
          </p>
        )}

        {/* Numeric keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {KEYPAD_DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isSubmitting}
              onClick={() => appendDigit(digit)}
              aria-label={`Digit ${digit}`}
              className="flex h-12 items-center justify-center rounded-xl border border-slate-700/70 bg-slate-800/80 text-base font-semibold text-slate-100 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400 disabled:opacity-50"
            >
              {digit}
            </button>
          ))}

          <div className="flex h-12 items-center justify-center">
            {mode === 'setup' && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="text-xs font-medium text-slate-400 transition hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-400"
              >
                Cancel
              </button>
            ) : null}
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => appendDigit('0')}
            aria-label="Digit 0"
            className="flex h-12 items-center justify-center rounded-xl border border-slate-700/70 bg-slate-800/80 text-base font-semibold text-slate-100 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400 disabled:opacity-50"
          >
            0
          </button>

          <button
            type="button"
            disabled={isSubmitting || pin.length === 0}
            onClick={handleBackspace}
            aria-label="Delete last digit"
            className="flex h-12 items-center justify-center rounded-xl border border-slate-700/70 bg-slate-800/80 text-slate-300 transition hover:bg-slate-700 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400 disabled:opacity-40"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default PinLockModal;
