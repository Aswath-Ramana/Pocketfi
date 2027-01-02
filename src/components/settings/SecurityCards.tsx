import React, { useEffect, useState } from 'react';
import { Lock, LogOut, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { Button, Card, ConfirmDialog, Field, Input, Select } from '../ui';
import { PinLockModal } from '../PinLockModal';

const TIMEOUT_OPTIONS = [
  { value: '60000', label: '1 minute' },
  { value: '300000', label: '5 minutes' },
  { value: '900000', label: '15 minutes' },
  { value: '0', label: 'Manual only' },
];

export function SecurityCards({
  onLogoutAllComplete,
  pushToast,
}: {
  onLogoutAllComplete: () => Promise<void>;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pinTimeout, setPinTimeout] = useState<string>(() => {
    try {
      return window.localStorage.getItem('pf_pin_timeout_ms') || '300000';
    } catch {
      return '300000';
    }
  });
  const [pinSetupOpen, setPinSetupOpen] = useState(false);
  const [pinDisableOpen, setPinDisableOpen] = useState(false);
  const [firstPin, setFirstPin] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  useEffect(() => {
    apiRequest<{ enabled: boolean }>('/auth/pin/status')
      .then((res) => setPinEnabled(Boolean(res?.enabled)))
      .catch(() => {});
  }, []);

  const updateTimeout = (val: string) => {
    setPinTimeout(val);
    try {
      window.localStorage.setItem('pf_pin_timeout_ms', val);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('pocketfi:pin-config', { detail: { timeoutMs: Number(val) } }));
    pushToast('Auto-lock updated', TIMEOUT_OPTIONS.find((o) => o.value === val)?.label || '', 'success');
  };

  const passwordStrength =
    newPassword.length === 0
      ? null
      : newPassword.length < 8
        ? { label: 'Too short (min 8 chars)', cls: 'text-rose-500' }
        : /[A-Z]/.test(newPassword) && /\d/.test(newPassword) && newPassword.length >= 10
          ? { label: 'Strong password', cls: 'text-emerald-600' }
          : { label: 'Moderate password', cls: 'text-amber-600' };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      pushToast('Weak password', 'New password must be at least 8 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      pushToast('Mismatch', 'New password and confirmation do not match.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: {
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast('Password changed', 'Other active sessions have been signed out.', 'success');
    } catch (err) {
      pushToast('Password change failed', err instanceof Error ? err.message : 'Unable to change password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogoutAll = async () => {
    try {
      await apiRequest('/auth/logout-all', { method: 'POST' });
    } catch {
      // still clear local session
    }
    setConfirmLogoutAll(false);
    await onLogoutAllComplete();
  };

  return (
    <div className="space-y-4">
      {/* App Lock (4-Digit PIN) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Lock className="h-4 w-4 text-emerald-600" />
              App Lock (4-Digit PIN)
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Locks PocketFi when returning from background. Protected by 5-attempt / 15-minute lockout.
            </p>
          </div>
          <span
            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium self-start sm:self-center ${
              pinEnabled
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            {pinEnabled ? 'Enabled' : 'Disabled'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="w-full sm:w-52">
            <Field label="Auto-Lock Timeout">
              <Select value={pinTimeout} onChange={(e) => updateTimeout(e.target.value)}>
                {TIMEOUT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {pinEnabled ? (
            <Button size="sm" variant="danger" onClick={() => setPinDisableOpen(true)}>
              Disable PIN
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                setFirstPin(null);
                setPinSetupOpen(true);
              }}
            >
              Set Up 4-Digit PIN
            </Button>
          )}
        </div>
      </Card>

      {/* Change Password */}
      <Card className="p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Change Password
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Uses PBKDF2-HMAC-SHA256 (600,000 iterations) and signs out all other devices on change.
          </p>
        </div>
        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Current password">
            <Input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="New password">
            <Input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            {passwordStrength && <span className={`text-[11px] ${passwordStrength.cls}`}>{passwordStrength.label}</span>}
          </Field>
          <Field label="Confirm new password">
            <Input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </Field>
          <div className="sm:col-span-3">
            <Button type="submit" size="sm" disabled={savingPassword}>
              {savingPassword ? 'Updating...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Sign Out All Devices */}
      <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <LogOut className="h-4 w-4 text-rose-500" />
            Sign Out All Devices
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Revokes all active sessions everywhere and clears local encrypted cache storage.
          </p>
        </div>
        <Button size="sm" variant="danger" onClick={() => setConfirmLogoutAll(true)}>
          Sign out all devices
        </Button>
      </Card>

      {/* Setup PIN Modal (2-step confirm) */}
      <PinLockModal
        isOpen={pinSetupOpen}
        mode="setup"
        title={firstPin ? 'Confirm 4-Digit PIN' : 'Create 4-Digit PIN'}
        subtitle={firstPin ? 'Re-enter your 4-digit PIN to confirm.' : 'Choose a 4-digit PIN for quick app unlock.'}
        onCancel={() => {
          setPinSetupOpen(false);
          setFirstPin(null);
        }}
        onSubmitPin={async (entered) => {
          if (!firstPin) {
            setFirstPin(entered);
            return true;
          }
          if (entered !== firstPin) {
            setFirstPin(null);
            pushToast('PIN mismatch', 'PINs did not match. Please try again.', 'error');
            return false;
          }
          try {
            await apiRequest('/auth/pin/setup', { method: 'POST', body: { pin: entered } });
            setPinEnabled(true);
            setPinSetupOpen(false);
            setFirstPin(null);
            window.dispatchEvent(new CustomEvent('pocketfi:pin-config', { detail: { enabled: true } }));
            pushToast('App PIN enabled', 'PocketFi is now protected by your 4-digit PIN.', 'success');
            return true;
          } catch (err) {
            setFirstPin(null);
            pushToast('PIN setup failed', err instanceof Error ? err.message : 'Error', 'error');
            return false;
          }
        }}
      />

      {/* Disable PIN Modal (requires current PIN verification) */}
      <PinLockModal
        isOpen={pinDisableOpen}
        mode="verify"
        title="Verify Current PIN"
        subtitle="Enter your current 4-digit PIN to disable App Lock."
        onCancel={() => setPinDisableOpen(false)}
        onSubmitPin={async (entered) => {
          try {
            await apiRequest('/auth/pin', { method: 'DELETE', body: { pin: entered } });
            setPinEnabled(false);
            setPinDisableOpen(false);
            window.dispatchEvent(new CustomEvent('pocketfi:pin-config', { detail: { enabled: false } }));
            pushToast('App PIN disabled', '4-digit PIN lock has been turned off.', 'neutral');
            return true;
          } catch (err) {
            pushToast('Could not disable PIN', err instanceof Error ? err.message : 'Incorrect PIN', 'error');
            return false;
          }
        }}
      />

      <ConfirmDialog
        open={confirmLogoutAll}
        title="Sign Out All Devices?"
        message="This will immediately invalidate every active session (including this browser) and redirect you to sign in."
        confirmLabel="Sign out everywhere"
        onConfirm={handleLogoutAll}
        onCancel={() => setConfirmLogoutAll(false)}
      />
    </div>
  );
}
