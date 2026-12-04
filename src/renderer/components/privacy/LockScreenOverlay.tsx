import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import type { PrivacyLockStatus } from '@shared/types';
import { ApiError, privacyApi } from '@renderer/api/client';
import { BrandLogo } from '@renderer/components/BrandLogo';

interface LockScreenOverlayProps {
  lockStatus: PrivacyLockStatus;
  onUnlocked: (status: PrivacyLockStatus) => void;
}

export function LockScreenOverlay({ lockStatus, onUnlocked }: LockScreenOverlayProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const canTouchId = lockStatus.touchIdAvailable && lockStatus.touchIdEnabled;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handlePasswordUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || unlocking) return;
    setUnlocking(true);
    setError(null);
    try {
      const next = await privacyApi.unlockWithPassword(password);
      setPassword('');
      onUnlocked(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '解锁失败，请重试');
      inputRef.current?.select();
    } finally {
      setUnlocking(false);
    }
  };

  const handleTouchIdUnlock = async () => {
    if (!canTouchId || unlocking) return;
    setUnlocking(true);
    setError(null);
    try {
      const next = await privacyApi.unlockWithTouchId();
      onUnlocked(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Touch ID 解锁已取消');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 lock-overlay-backdrop">
      <div className="crystal-card rounded-3xl w-full max-w-sm p-8 flex flex-col items-center text-center animate-crystal shadow-2xl">
        <div className="mb-4 flex items-center justify-center w-14 h-14 rounded-2xl crystal-pill">
          <Lock className="w-6 h-6" style={{ color: 'var(--accent-primary)' }} />
        </div>
        <BrandLogo size="sm" />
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
            disabled={unlocking || !password.trim()}
            className="w-full py-2.5 rounded-xl text-sm font-semibold text-white btn-crystal-primary disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            {unlocking ? '正在验证...' : '口令解锁'}
          </button>
        </form>

        {canTouchId && (
          <button
            type="button"
            disabled={unlocking}
            onClick={() => void handleTouchIdUnlock()}
            className="mt-3 w-full py-2.5 rounded-xl text-sm font-semibold crystal-pill flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 transition-opacity"
            style={{ color: 'var(--text-primary)' }}
          >
            <Fingerprint className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
            使用 Touch ID 解锁
          </button>
        )}
      </div>
    </div>
  );
}
