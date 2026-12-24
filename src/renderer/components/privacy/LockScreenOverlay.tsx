import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Fingerprint, KeyRound, Lock, ShieldCheck, ShieldOff } from 'lucide-react';
import type { PrivacyLockStatus } from '@shared/types';
import { privacyApi } from '@renderer/api/client';
import { getErrorMessage } from '@renderer/i18n/errors';
import { BrandLogo } from '@renderer/components/BrandLogo';

interface LockScreenOverlayProps {
  lockStatus: PrivacyLockStatus;
  onStatusRefreshed?: (status: PrivacyLockStatus) => void;
  onUnlocked: (status: PrivacyLockStatus, toastMessage?: string) => void;
}

export function LockScreenOverlay({
  lockStatus,
  onStatusRefreshed,
  onUnlocked,
}: LockScreenOverlayProps) {
  const { t } = useTranslation(['privacy']);
  const [mode, setMode] = useState<'unlock' | 'forgot'>('unlock');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const newPasswordRef = useRef<HTMLInputElement | null>(null);

  const canTouchId = lockStatus.touchIdAvailable && lockStatus.touchIdEnabled;
  const authMethodLabel = lockStatus.touchIdAvailable
    ? t('privacy:lockScreen.authMethodBoth')
    : t('privacy:lockScreen.authMethodPassword');

  useEffect(() => {
    if (mode === 'unlock') {
      inputRef.current?.focus();
    } else {
      newPasswordRef.current?.focus();
    }
  }, [mode]);

  useEffect(() => {
    let active = true;
    privacyApi
      .getStatus()
      .then((fresh) => {
        if (active) onStatusRefreshed?.(fresh);
      })
      .catch(() => {
        // Keep current status
      });
    return () => {
      active = false;
    };
  }, [onStatusRefreshed]);

  const handlePasswordUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await privacyApi.unlockWithPassword(password);
      setPassword('');
      onUnlocked(next);
    } catch (err) {
      setError(getErrorMessage(err, t('privacy:lockScreen.errUnlockFailed')));
      inputRef.current?.select();
    } finally {
      setBusy(false);
    }
  };

  const handleTouchIdUnlock = async () => {
    if (!canTouchId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await privacyApi.unlockWithTouchId();
      onUnlocked(next);
    } catch (err) {
      setError(getErrorMessage(err, t('privacy:lockScreen.errTouchIdCancelled')));
    } finally {
      setBusy(false);
    }
  };

  const handleResetWithSystemAuth = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (newPassword.length < 4) {
      setError(t('privacy:lockScreen.errNewPasscodeMin'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t('privacy:lockScreen.errPasscodeMismatch'));
      return;
    }
    setBusy(true);
    try {
      const next = await privacyApi.resetPasswordWithSystemAuth(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      onUnlocked(next, t('privacy:lockScreen.toastResetUnlocked'));
    } catch (err) {
      setError(getErrorMessage(err, t('privacy:lockScreen.errSystemAuthFailed')));
    } finally {
      setBusy(false);
    }
  };

  const handleDisableWithSystemAuth = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await privacyApi.disableLockWithSystemAuth();
      onUnlocked(next, t('privacy:lockScreen.toastDisabledUnlocked'));
    } catch (err) {
      setError(getErrorMessage(err, t('privacy:lockScreen.errSystemAuthFailed')));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (nextMode: 'unlock' | 'forgot') => {
    setMode(nextMode);
    setError(null);
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 lock-overlay-backdrop">
      <div className="desktop-titlebar fixed top-0 left-0 right-0 h-9" aria-hidden="true" />
      <div className="crystal-card rounded-3xl w-full max-w-sm p-8 flex flex-col items-center text-center animate-crystal shadow-2xl">
        <div className="mb-4 flex items-center justify-center w-14 h-14 rounded-2xl crystal-pill">
          {mode === 'unlock' ? (
            <Lock className="w-6 h-6" style={{ color: 'var(--accent-primary)' }} />
          ) : (
            <KeyRound className="w-6 h-6" style={{ color: 'var(--accent-primary)' }} />
          )}
        </div>
        <BrandLogo size="sm" />

        {mode === 'unlock' ? (
          <>
            <h2 className="mt-3 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              {t('privacy:lockScreen.titleLocked')}
            </h2>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t('privacy:lockScreen.subtitleLocked')}
            </p>

            <form onSubmit={(e) => void handlePasswordUnlock(e)} className="mt-6 w-full space-y-3">
              <input
                ref={inputRef}
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t('privacy:lockScreen.passcodePlaceholder')}
                className="w-full px-4 py-2.5 rounded-xl text-sm outline-none crystal-input"
                autoComplete="current-password"
              />

              {error && (
                <div className="text-xs font-medium text-rose-500 text-left px-1">{error}</div>
              )}

              <button
                type="submit"
                disabled={busy || !password.trim()}
                className="w-full py-2.5 rounded-xl text-sm font-semibold text-white btn-crystal-primary disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {busy ? t('privacy:lockScreen.verifying') : t('privacy:lockScreen.unlockButton')}
              </button>
            </form>

            {canTouchId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTouchIdUnlock()}
                className="mt-3 w-full py-2.5 rounded-xl text-sm font-semibold crystal-pill flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 transition-opacity"
                style={{ color: 'var(--text-primary)' }}
              >
                <Fingerprint className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                {t('privacy:lockScreen.touchIdButton')}
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => switchMode('forgot')}
              className="mt-4 text-xs font-medium hover:underline cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('privacy:lockScreen.forgotLink')}
            </button>
          </>
        ) : (
          <>
            <h2 className="mt-3 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              {t('privacy:lockScreen.titleForgot')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {lockStatus.systemAuthAvailable
                ? t('privacy:lockScreen.forgotAvailableDesc', { method: authMethodLabel })
                : t('privacy:lockScreen.forgotUnavailableDesc')}
            </p>

            {lockStatus.systemAuthAvailable && (
              <form
                onSubmit={(e) => void handleResetWithSystemAuth(e)}
                className="mt-5 w-full space-y-3"
              >
                <input
                  ref={newPasswordRef}
                  type="password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={t('privacy:lockScreen.newPasscodePlaceholder')}
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none crystal-input"
                  autoComplete="new-password"
                />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={t('privacy:lockScreen.confirmPasscodePlaceholder')}
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none crystal-input"
                  autoComplete="new-password"
                />

                {error && (
                  <div className="text-xs font-medium text-rose-500 text-left px-1">{error}</div>
                )}

                <button
                  type="submit"
                  disabled={busy || !newPassword || !confirmPassword}
                  className="w-full py-2.5 rounded-xl text-sm font-semibold text-white btn-crystal-primary disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  {busy
                    ? t('privacy:lockScreen.waitingSystemAuth')
                    : t('privacy:lockScreen.resetSubmit')}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisableWithSystemAuth()}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold crystal-pill flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-50 text-rose-500"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  {t('privacy:lockScreen.disableWithAuth')}
                </button>
              </form>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => switchMode('unlock')}
              className="mt-4 inline-flex items-center gap-1 text-xs font-medium hover:underline cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('privacy:lockScreen.backToUnlock')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
