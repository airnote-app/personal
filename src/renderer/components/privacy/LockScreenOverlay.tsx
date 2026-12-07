import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Fingerprint, KeyRound, Lock, ShieldCheck, ShieldOff } from 'lucide-react';
import type { PrivacyLockStatus } from '@shared/types';
import { ApiError, privacyApi } from '@renderer/api/client';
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
    ? 'Touch ID 或 macOS 登录密码'
    : 'macOS 登录密码';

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
      setError(err instanceof ApiError ? err.message : '解锁失败，请重试');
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
      setError(err instanceof ApiError ? err.message : 'Touch ID 解锁已取消');
    } finally {
      setBusy(false);
    }
  };

  const handleResetWithSystemAuth = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (newPassword.length < 4) {
      setError('新锁屏口令至少为 4 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新口令不一致');
      return;
    }
    setBusy(true);
    try {
      const next = await privacyApi.resetPasswordWithSystemAuth(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      onUnlocked(next, '✦ 锁屏口令已重置并解锁');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '系统身份验证未通过，请重试');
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
      onUnlocked(next, '✦ 已通过系统身份验证关闭应用锁');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '系统身份验证未通过，请重试');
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
              AirNote 已锁定
            </h2>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              本地隐私保护已启用，请验证身份继续查看笔记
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
                placeholder="输入锁屏口令..."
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
                {busy ? '正在验证...' : '口令解锁'}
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
                使用 Touch ID 解锁
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => switchMode('forgot')}
              className="mt-4 text-xs font-medium hover:underline cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--text-secondary)' }}
            >
              忘记锁屏口令？
            </button>
          </>
        ) : (
          <>
            <h2 className="mt-3 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              重置锁屏口令
            </h2>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {lockStatus.systemAuthAvailable
                ? `提交后将弹出 ${authMethodLabel} 验证您的本机身份，验证通过后立即生效并解锁`
                : '当前环境不支持系统身份验证，请完全退出应用后删除数据目录中的 preferences.json（不会影响本地笔记）'}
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
                  placeholder="设置新锁屏口令（至少 4 位）"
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
                  placeholder="再次确认新口令"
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
                  {busy ? '正在等待系统验证...' : '验证身份并重设口令'}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisableWithSystemAuth()}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold crystal-pill flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-50 text-rose-500"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  验证身份并直接关闭应用锁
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
              返回口令解锁
            </button>
          </>
        )}
      </div>
    </div>
  );
}
