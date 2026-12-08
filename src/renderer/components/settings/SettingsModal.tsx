import { type FormEvent, type MouseEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  Database,
  Download,
  EyeOff,
  Fingerprint,
  FolderOpen,
  HardDrive,
  Info,
  Keyboard,
  Lock,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CLEAR_ALL_DATA_CONFIRM_PHRASE,
  type BackupStorageInfo,
  type DesktopAppInfo,
  type DesktopPreferences,
  type PrivacyLockStatus,
  type ThemePreference,
} from '@shared/types';
import { ApiError, backupApi, privacyApi } from '@renderer/api/client';
import { BrandLogo } from '@renderer/components/BrandLogo';
import { burstSparkles } from '@renderer/utils/effects';

type SettingsTab = 'appearance' | 'privacy' | 'data' | 'desktop' | 'about';

interface SettingsModalProps {
  prefs: DesktopPreferences;
  lockStatus: PrivacyLockStatus;
  appInfo: DesktopAppInfo | null;
  onUpdatePrefs: (patch: Partial<DesktopPreferences>, evt?: MouseEvent) => Promise<void>;
  onLockStatusChanged: (status: PrivacyLockStatus) => void;
  onDataImported: () => Promise<void>;
  onClearAllData: (confirmPhrase: string, lockPassword?: string) => Promise<void>;
  onClose: () => void;
  onToast: (message: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SettingsModal({
  prefs,
  lockStatus,
  appInfo,
  onUpdatePrefs,
  onLockStatusChanged,
  onDataImported,
  onClearAllData,
  onClose,
  onToast,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('appearance');

  // Privacy tab state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [privacyAction, setPrivacyAction] = useState<'none' | 'enable' | 'change' | 'disable'>('none');
  const [useSystemAuthReset, setUseSystemAuthReset] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  // Data & Backup tab state
  const [storageInfo, setStorageInfo] = useState<BackupStorageInfo | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exporting, setExporting] = useState(false);
  const [pickedFile, setPickedFile] = useState<{
    filePath: string;
    filename: string;
    passwordProtected: boolean;
  } | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [importing, setImporting] = useState(false);
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmInput, setClearConfirmInput] = useState('');
  const [clearLockPassword, setClearLockPassword] = useState('');
  const [clearError, setClearError] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  const loadStorageInfo = useCallback(async () => {
    setLoadingStorage(true);
    try {
      const info = await backupApi.getInfo();
      setStorageInfo(info);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : '读取存储信息失败');
    } finally {
      setLoadingStorage(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (tab === 'data') {
      void loadStorageInfo();
    } else if (tab === 'privacy') {
      void privacyApi
        .getStatus()
        .then((fresh) => onLockStatusChanged(fresh))
        .catch(() => {
          // Keep current lock status
        });
    }
  }, [tab, loadStorageInfo, onLockStatusChanged]);

  useEffect(() => {
    if (!clearModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!clearingAll) {
          setClearModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [clearModalOpen, clearingAll]);

  const handleEnableLock = async (e: FormEvent) => {
    e.preventDefault();
    setPrivacyError(null);
    if (newPassword.length < 4) {
      setPrivacyError('锁屏口令至少为 4 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPrivacyError('两次输入的口令不一致');
      return;
    }
    setPrivacyBusy(true);
    try {
      const next = await privacyApi.enableLock(
        newPassword,
        lockStatus.touchIdAvailable ? true : prefs.touchIdEnabled,
      );
      onLockStatusChanged(next);
      setNewPassword('');
      setConfirmPassword('');
      setPrivacyAction('none');
      onToast('已开启本地应用锁');
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : '开启失败');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPrivacyError(null);
    if (newPassword.length < 4) {
      setPrivacyError('新口令至少为 4 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPrivacyError('两次输入的新口令不一致');
      return;
    }
    setPrivacyBusy(true);
    try {
      const next = useSystemAuthReset
        ? await privacyApi.resetPasswordWithSystemAuth(newPassword)
        : await privacyApi.changePassword(currentPassword, newPassword);
      onLockStatusChanged(next);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setUseSystemAuthReset(false);
      setPrivacyAction('none');
      onToast(useSystemAuthReset ? '已通过系统身份验证重置锁屏口令' : '锁屏口令已更新');
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : '修改口令失败');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleDisableLock = async (e: FormEvent) => {
    e.preventDefault();
    setPrivacyError(null);
    setPrivacyBusy(true);
    try {
      const next = await privacyApi.disableLock(currentPassword);
      onLockStatusChanged(next);
      setCurrentPassword('');
      setPrivacyAction('none');
      onToast('已关闭本地应用锁');
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : '关闭失败');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleDisableLockWithSystemAuth = async () => {
    setPrivacyError(null);
    setPrivacyBusy(true);
    try {
      const next = await privacyApi.disableLockWithSystemAuth();
      onLockStatusChanged(next);
      setCurrentPassword('');
      setUseSystemAuthReset(false);
      setPrivacyAction('none');
      onToast('已通过系统身份验证关闭本地应用锁');
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : '系统身份验证未通过');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleExportArchive = async () => {
    setExporting(true);
    try {
      const res = await backupApi.exportArchive(exportPassword || undefined);
      if (res.exported) {
        setExportPassword('');
        onToast(
          exportPassword.trim()
            ? '已导出密码加密的 .airnote 备份包'
            : '已导出 .airnote 备份包',
        );
      }
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : '导出备份失败');
    } finally {
      setExporting(false);
    }
  };

  const handlePickImportFile = async () => {
    try {
      const res = await backupApi.pickArchiveFile();
      if (res.selected && res.filePath && res.filename) {
        setPickedFile({
          filePath: res.filePath,
          filename: res.filename,
          passwordProtected: Boolean(res.passwordProtected),
        });
        setImportPassword('');
      }
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : '选择文件失败');
    }
  };

  const handleImportArchive = async (mode: 'merge' | 'overwrite') => {
    if (!pickedFile) return;
    if (
      mode === 'overwrite' &&
      !window.confirm('覆盖恢复将清空当前本地笔记并替换为备份内容（操作前会自动生成一份本地快照）。确定继续吗？')
    ) {
      return;
    }
    setImporting(true);
    try {
      const res = await backupApi.importArchive(
        pickedFile.filePath,
        mode,
        importPassword || undefined,
      );
      setPickedFile(null);
      setImportPassword('');
      await onDataImported();
      await loadStorageInfo();
      onToast(
        `导入完成：${res.stats.notebooks} 个笔记本 · ${res.stats.pages} 篇页面 · ${res.stats.attachments} 个附件`,
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : '导入备份失败');
    } finally {
      setImporting(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnapshot(true);
    try {
      await backupApi.createSnapshot();
      await loadStorageInfo();
      onToast('已创建 SQLite 一致性本地快照');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : '创建快照失败');
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const openClearAllModal = () => {
    setClearConfirmInput('');
    setClearLockPassword('');
    setClearError(null);
    setClearModalOpen(true);
    void loadStorageInfo();
  };

  const closeClearAllModal = () => {
    if (clearingAll) return;
    setClearModalOpen(false);
    setClearConfirmInput('');
    setClearLockPassword('');
    setClearError(null);
  };

  const canSubmitClearAll =
    clearConfirmInput.trim() === CLEAR_ALL_DATA_CONFIRM_PHRASE &&
    (!lockStatus.lockEnabled || clearLockPassword.length > 0) &&
    !clearingAll;

  const handleConfirmClearAll = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmitClearAll) return;
    setClearError(null);
    setClearingAll(true);
    try {
      await onClearAllData(
        clearConfirmInput.trim(),
        lockStatus.lockEnabled ? clearLockPassword : undefined,
      );
      setClearModalOpen(false);
    } catch (err) {
      setClearError(err instanceof ApiError ? err.message : '清除本地数据失败，请重试');
    } finally {
      setClearingAll(false);
    }
  };

  const navItems: Array<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
    { id: 'appearance', label: '外观与主题', icon: Palette },
    { id: 'privacy', label: '隐私与锁定', icon: Shield },
    { id: 'data', label: '数据与备份', icon: Database },
    { id: 'desktop', label: '桌面体验', icon: Keyboard },
    { id: 'about', label: '关于', icon: Info },
  ];

  const themeOptions: Array<{ value: ThemePreference; label: string; desc: string; icon: typeof Sun }> = [
    { value: 'light', label: '冰晶晨露', desc: '清透浅色琉璃', icon: Sun },
    { value: 'dark', label: '星钻夜幕', desc: '深邃暗夜琉璃', icon: Moon },
    { value: 'system', label: '跟随系统', desc: '自动匹配 macOS 外观', icon: Monitor },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
      onClick={onClose}
    >
      <div
        className="crystal-card rounded-3xl w-full max-w-3xl h-[560px] max-h-[88vh] flex overflow-hidden shadow-2xl animate-crystal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Nav */}
        <aside
          className="w-52 shrink-0 p-4 flex flex-col gap-1 border-r"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
        >
          <div className="px-2 py-2 mb-2 flex items-center gap-2">
            <BrandLogo size="sm" />
            <span className="text-xs font-bold tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              偏好设置
            </span>
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                  active ? 'crystal-pill font-semibold' : 'hover:opacity-80'
                }`}
                style={{
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Right Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <div
            className="px-6 py-4 flex items-center justify-between border-b shrink-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {navItems.find((n) => n.id === tab)?.label}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl flex items-center justify-center hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              aria-label="关闭设置"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Appearance */}
            {tab === 'appearance' && (
              <>
                <section className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    主题模式
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {themeOptions.map((opt) => {
                      const Icon = opt.icon;
                      const active = prefs.theme === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={(e) => {
                            burstSparkles(e, prefs.softGlow);
                            void onUpdatePrefs({ theme: opt.value }, e);
                          }}
                          className={`p-3.5 rounded-2xl text-left transition-all cursor-pointer border ${
                            active ? 'ring-2 ring-indigo-500/50' : ''
                          }`}
                          style={{
                            borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            background: active ? 'var(--surface-hover)' : 'var(--surface-soft)',
                          }}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <Icon className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                            {active && <Check className="w-3.5 h-3.5 text-indigo-500" />}
                          </div>
                          <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {opt.label}
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    琉璃光效
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        burstSparkles(e, false);
                        void onUpdatePrefs({ softGlow: false }, e);
                      }}
                      className={`p-3.5 rounded-2xl text-left border cursor-pointer ${
                        !prefs.softGlow ? 'ring-2 ring-indigo-500/50' : ''
                      }`}
                      style={{
                        borderColor: !prefs.softGlow ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        background: !prefs.softGlow ? 'var(--surface-hover)' : 'var(--surface-soft)',
                      }}
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        <Sparkles className="w-4 h-4 text-indigo-500" /> 璀璨琉璃
                      </div>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        保留高光折射、星芒粒子与轻扫光反馈
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void onUpdatePrefs({ softGlow: true }, e)}
                      className={`p-3.5 rounded-2xl text-left border cursor-pointer ${
                        prefs.softGlow ? 'ring-2 ring-indigo-500/50' : ''
                      }`}
                      style={{
                        borderColor: prefs.softGlow ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        background: prefs.softGlow ? 'var(--surface-hover)' : 'var(--surface-soft)',
                      }}
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        <EyeOff className="w-4 h-4 text-emerald-500" /> 柔和护眼
                      </div>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        关闭粒子与扫光，长时间写作更克制安静
                      </p>
                    </button>
                  </div>
                </section>
              </>
            )}

            {/* Privacy & App Lock */}
            {tab === 'privacy' && (
              <>
                <section
                  className="p-4 rounded-2xl border space-y-3"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl crystal-pill flex items-center justify-center">
                        <Lock className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                      </div>
                      <div>
                        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          本地应用锁
                        </div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {lockStatus.lockEnabled
                            ? '已开启 · 支持口令解锁与快捷键 ⌘⇧L 立即锁定'
                            : '未开启 · 打开应用直接进入工作台'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!lockStatus.lockEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPrivacyError(null);
                            setPrivacyAction(privacyAction === 'enable' ? 'none' : 'enable');
                          }}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer"
                        >
                          开启应用锁
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPrivacyError(null);
                              setUseSystemAuthReset(false);
                              setPrivacyAction(privacyAction === 'change' ? 'none' : 'change');
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill cursor-pointer"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            修改口令
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPrivacyError(null);
                              setUseSystemAuthReset(false);
                              setPrivacyAction(privacyAction === 'disable' ? 'none' : 'disable');
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-500 crystal-pill cursor-pointer"
                          >
                            关闭
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {privacyAction === 'enable' && (
                    <form onSubmit={(e) => void handleEnableLock(e)} className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="设置锁屏口令（至少 4 位）"
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="再次确认口令"
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      {privacyError && <div className="text-xs text-rose-500">{privacyError}</div>}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPrivacyAction('none')}
                          className="px-3 py-1.5 rounded-xl text-xs crystal-pill cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          disabled={privacyBusy}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer"
                        >
                          {privacyBusy ? '保存中...' : '确认开启'}
                        </button>
                      </div>
                    </form>
                  )}

                  {privacyAction === 'change' && (
                    <form onSubmit={(e) => void handleChangePassword(e)} className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                      {!useSystemAuthReset ? (
                        <input
                          type="password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="当前锁屏口令"
                          className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                        />
                      ) : (
                        <div
                          className="px-3 py-2 rounded-xl text-xs flex items-center gap-2 border"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            background: 'var(--surface-card)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Fingerprint className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                          <span>
                            提交后将通过{' '}
                            {lockStatus.touchIdAvailable ? 'Touch ID 或 macOS 登录密码' : 'macOS 登录密码'}{' '}
                            验证本机身份并重置口令
                          </span>
                        </div>
                      )}
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="新锁屏口令（至少 4 位）"
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="再次确认新口令"
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      {privacyError && <div className="text-xs text-rose-500">{privacyError}</div>}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {lockStatus.systemAuthAvailable ? (
                          <button
                            type="button"
                            disabled={privacyBusy}
                            onClick={() => {
                              setPrivacyError(null);
                              setUseSystemAuthReset((prev) => !prev);
                            }}
                            className="text-xs font-medium hover:underline cursor-pointer"
                            style={{ color: 'var(--accent-primary)' }}
                          >
                            {useSystemAuthReset
                              ? '改用当前口令验证'
                              : '忘记当前口令？用系统身份验证'}
                          </button>
                        ) : (
                          <span />
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setUseSystemAuthReset(false);
                              setPrivacyAction('none');
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs crystal-pill cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            disabled={privacyBusy}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer"
                          >
                            {privacyBusy
                              ? useSystemAuthReset
                                ? '等待系统验证...'
                                : '更新中...'
                              : useSystemAuthReset
                                ? '验证身份并重置'
                                : '更新口令'}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {privacyAction === 'disable' && (
                    <form onSubmit={(e) => void handleDisableLock(e)} className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="输入当前口令以关闭应用锁"
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      {privacyError && <div className="text-xs text-rose-500">{privacyError}</div>}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {lockStatus.systemAuthAvailable ? (
                          <button
                            type="button"
                            disabled={privacyBusy}
                            onClick={() => void handleDisableLockWithSystemAuth()}
                            className="text-xs font-medium hover:underline cursor-pointer"
                            style={{ color: 'var(--accent-primary)' }}
                          >
                            忘记口令？用系统身份验证关闭
                          </button>
                        ) : (
                          <span />
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setPrivacyAction('none')}
                            className="px-3 py-1.5 rounded-xl text-xs crystal-pill cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            disabled={privacyBusy}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-rose-500 cursor-pointer"
                          >
                            确认关闭
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </section>

                <section className="space-y-3">
                  <label
                    className={`flex items-center justify-between p-3.5 rounded-2xl border ${
                      lockStatus.touchIdAvailable ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'
                    }`}
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div className="flex items-center gap-3 pr-3">
                      <Fingerprint className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <div>
                        <div className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                          <span>允许使用 Touch ID 解锁</span>
                          {!lockStatus.touchIdAvailable && (
                            <span
                              className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold"
                              style={{
                                background: 'var(--surface-card)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              当前不可用
                            </span>
                          )}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {lockStatus.touchIdAvailable
                            ? '锁屏界面可直接通过 macOS 指纹验证解锁'
                            : '未检测到可用的触控 ID（合盖外接显示器、无触控 ID 键盘或未在系统设置中开启时不可用）'}
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={lockStatus.touchIdAvailable && prefs.touchIdEnabled}
                      disabled={!lockStatus.lockEnabled || !lockStatus.touchIdAvailable}
                      onChange={(e) => void onUpdatePrefs({ touchIdEnabled: e.target.checked })}
                      className="w-4 h-4 accent-indigo-500 shrink-0"
                    />
                  </label>

                  <label
                    className="flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        息屏或休眠时自动锁定
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        合盖或系统锁屏后自动进入应用锁状态
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.lockOnSleep}
                      disabled={!lockStatus.lockEnabled}
                      onChange={(e) => void onUpdatePrefs({ lockOnSleep: e.target.checked })}
                      className="w-4 h-4 accent-indigo-500"
                    />
                  </label>

                  <div
                    className="flex items-center justify-between p-3.5 rounded-2xl border"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        闲置自动锁定
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        系统无操作达到指定时长后自动锁屏
                      </div>
                    </div>
                    <select
                      value={prefs.autoLockMinutes}
                      disabled={!lockStatus.lockEnabled}
                      onChange={(e) => void onUpdatePrefs({ autoLockMinutes: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-xl text-xs font-medium crystal-input outline-none"
                    >
                      <option value={0}>不自动锁定</option>
                      <option value={3}>3 分钟</option>
                      <option value={5}>5 分钟</option>
                      <option value={10}>10 分钟</option>
                      <option value={30}>30 分钟</option>
                    </select>
                  </div>

                  <label
                    className="flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        窗口失焦时防窥模糊
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        切换至其他应用或共享屏幕时自动模糊笔记正文（无需开启应用锁即可使用）
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.blurOnUnfocus}
                      onChange={(e) => void onUpdatePrefs({ blurOnUnfocus: e.target.checked })}
                      className="w-4 h-4 accent-indigo-500"
                    />
                  </label>
                </section>
              </>
            )}

            {/* Data & Backup */}
            {tab === 'data' && (
              <>
                <section
                  className="p-4 rounded-2xl border space-y-3"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <HardDrive className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                      本地数据目录
                    </div>
                    <button
                      type="button"
                      onClick={() => void backupApi.openDataDir()}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      在 Finder 中打开
                    </button>
                  </div>
                  <div
                    className="text-xs font-mono px-3 py-2 rounded-xl break-all"
                    style={{ background: 'var(--surface-card)', color: 'var(--text-secondary)' }}
                  >
                    {storageInfo?.dataDir || appInfo?.dataDir || '加载中...'}
                  </div>
                  {storageInfo && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-card)' }}>
                        <div style={{ color: 'var(--text-muted)' }}>笔记统计</div>
                        <div className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {storageInfo.notebookCount} 本 · {storageInfo.pageCount} 页
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-card)' }}>
                        <div style={{ color: 'var(--text-muted)' }}>数据库体积</div>
                        <div className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {formatBytes(storageInfo.dbSizeBytes)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-card)' }}>
                        <div style={{ color: 'var(--text-muted)' }}>本地附件 ({storageInfo.attachmentCount})</div>
                        <div className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {formatBytes(storageInfo.uploadsSizeBytes)}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                <section
                  className="p-4 rounded-2xl border space-y-3"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    <Archive className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                    加密 .airnote 备份与迁移
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    打包全部笔记本、分区、页面与附件。留空密码使用默认加密信封；填写密码则使用 AES-256-GCM 独立口令加密，可放心存入网盘或 U 盘。
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={exportPassword}
                      onChange={(e) => setExportPassword(e.target.value)}
                      placeholder="可选：为备份包设置加密密码"
                      className="flex-1 px-3 py-2 rounded-xl text-xs crystal-input outline-none"
                    />
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => void handleExportArchive()}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-white btn-crystal-primary flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {exporting ? '导出中...' : '导出备份包'}
                    </button>
                  </div>

                  <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {pickedFile ? `已选文件：${pickedFile.filename}` : '从 .airnote 备份恢复数据'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePickImportFile()}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        选择备份文件
                      </button>
                    </div>

                    {pickedFile && (
                      <div className="space-y-2">
                        {pickedFile.passwordProtected && (
                          <input
                            type="password"
                            value={importPassword}
                            onChange={(e) => setImportPassword(e.target.value)}
                            placeholder="该备份已加密，请输入备份密码"
                            className="w-full px-3 py-2 rounded-xl text-xs crystal-input outline-none"
                          />
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={importing}
                            onClick={() => void handleImportArchive('merge')}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer"
                          >
                            {importing ? '导入中...' : '合并导入（保留现有）'}
                          </button>
                          <button
                            type="button"
                            disabled={importing}
                            onClick={() => void handleImportArchive('overwrite')}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-rose-500 crystal-pill cursor-pointer"
                          >
                            覆盖恢复
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <section
                  className="p-4 rounded-2xl border space-y-3"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        本地自动快照（SQLite WAL 热备份）
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        每日自动生成一份一致性快照，最多保留最近 10 份
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={creatingSnapshot || loadingStorage}
                      onClick={() => void handleCreateSnapshot()}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${creatingSnapshot ? 'animate-spin' : ''}`} />
                      立即快照
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {storageInfo?.snapshots.length ? (
                      storageInfo.snapshots.map((snap) => (
                        <div
                          key={snap.filename}
                          className="flex items-center justify-between px-3 py-1.5 rounded-xl text-xs"
                          style={{ background: 'var(--surface-card)', color: 'var(--text-secondary)' }}
                        >
                          <span className="font-mono">{snap.filename}</span>
                          <span>
                            {formatBytes(snap.sizeBytes)} · {formatDateTime(snap.createdAt)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs py-2 text-center" style={{ color: 'var(--text-muted)' }}>
                        暂无快照记录
                      </div>
                    )}
                  </div>
                </section>

                {/* Danger Zone: Clear All Local Data */}
                <section
                  className="p-4 rounded-2xl border space-y-3"
                  style={{
                    borderColor: 'rgba(244, 63, 94, 0.38)',
                    background: 'rgba(244, 63, 94, 0.06)',
                  }}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-bold text-rose-500">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>危险操作 · 清除全部本地数据</span>
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                          不可恢复
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        彻底销毁本机全部笔记本、分区、页面（含回收站）、本地图片附件、全部历史快照以及应用锁与偏好设置，并将 AirNote 恢复为全新初始状态。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openClearAllModal}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 shadow-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      清除全部本地数据
                    </button>
                  </div>
                </section>
              </>
            )}

            {/* Desktop Experience */}
            {tab === 'desktop' && (
              <section className="space-y-3">
                <label
                  className="flex items-center justify-between p-4 rounded-2xl border cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                >
                  <div>
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      菜单栏常驻图标
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      关闭窗口时保留在 macOS 顶部菜单栏，随时一键呼出
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.trayEnabled}
                    onChange={(e) => void onUpdatePrefs({ trayEnabled: e.target.checked })}
                    className="w-4 h-4 accent-indigo-500"
                  />
                </label>

                <label
                  className="flex items-center justify-between p-4 rounded-2xl border cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                >
                  <div>
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      全局呼出快捷键（⌥ Space）
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      在任意应用中按 Option + Space 快速显示或隐藏 AirNote 窗口
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.globalShortcutEnabled}
                    onChange={(e) => void onUpdatePrefs({ globalShortcutEnabled: e.target.checked })}
                    className="w-4 h-4 accent-indigo-500"
                  />
                </label>

                <div
                  className="p-4 rounded-2xl border space-y-2 text-xs"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)', color: 'var(--text-secondary)' }}
                >
                  <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
                    常用快捷键
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">⌘K</kbd> 全局全文搜索
                    </div>
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">⌘,</kbd> 打开偏好设置
                    </div>
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">⌘⇧L</kbd> 立即锁定应用
                    </div>
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">/</kbd> 编辑器斜杠命令菜单
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* About */}
            {tab === 'about' && (
              <section className="flex flex-col items-center text-center py-6 space-y-3">
                <BrandLogo size="lg" />
                <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  AirNote Desktop
                </div>
                <div className="text-xs px-3 py-1 rounded-full crystal-pill font-mono" style={{ color: 'var(--accent-primary)' }}>
                  v{appInfo?.version || __APP_VERSION__} · 纯离线单机版
                </div>
                <p className="text-xs max-w-md leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  轻盈、私密、完全离线的本地桌面记事本。所有笔记、图片附件与 SQLite FTS5 全文索引均安全存储在您的本机设备中，零网络依赖、零云端上传。
                </p>
                {appInfo && (
                  <div className="pt-4 text-[11px] font-mono space-y-1" style={{ color: 'var(--text-muted)' }}>
                    <div>
                      Electron {appInfo.electronVersion} · Node {appInfo.nodeVersion} · {appInfo.platform}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>

      {/* High-Risk Confirmation Modal for Clearing All Local Data */}
      {clearModalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 modal-backdrop"
          onClick={(e) => {
            e.stopPropagation();
            closeClearAllModal();
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-all-data-title"
            aria-describedby="clear-all-data-desc"
            className="crystal-card rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl animate-crystal border-2"
            style={{ borderColor: 'rgba(244, 63, 94, 0.55)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Prominent Danger Header */}
            <div
              className="px-6 py-4 flex items-center justify-between border-b"
              style={{
                borderColor: 'rgba(244, 63, 94, 0.28)',
                background: 'linear-gradient(135deg, rgba(225, 29, 72, 0.16), rgba(244, 63, 94, 0.08))',
              }}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-md">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 id="clear-all-data-title" className="text-base font-bold text-rose-500">
                    极高风险：永久清除全部本地数据
                  </h4>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    请仔细确认后果后再执行此操作
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingAll}
                onClick={closeClearAllModal}
                className="w-8 h-8 rounded-xl flex items-center justify-center hover:opacity-80 cursor-pointer disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="取消清除"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleConfirmClearAll(e)} className="p-6 space-y-4">
              {/* Red Warning Banner */}
              <div
                id="clear-all-data-desc"
                className="p-3.5 rounded-2xl border text-xs leading-relaxed space-y-1.5"
                style={{
                  borderColor: 'rgba(244, 63, 94, 0.45)',
                  background: 'rgba(244, 63, 94, 0.1)',
                }}
              >
                <div className="font-bold text-rose-500 flex items-center gap-1.5 text-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>此操作无法撤销，数据一旦清除将永久丢失且不可找回！</span>
                </div>
                <p style={{ color: 'var(--text-primary)' }}>
                  AirNote 单机版为纯离线软件，不会在云端保存任何副本。继续执行将立即永久擦除以下全部本地内容：
                </p>
              </div>

              {/* Impact Checklist */}
              <ul
                className="p-3.5 rounded-2xl border space-y-2 text-xs"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: 'var(--surface-soft)',
                  color: 'var(--text-primary)',
                }}
              >
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>全部笔记本与页面：</strong>
                    {storageInfo
                      ? `${storageInfo.notebookCount} 个笔记本、${storageInfo.pageCount} 篇页面${
                          storageInfo.trashPageCount > 0 ? `（另含回收站 ${storageInfo.trashPageCount} 篇）` : ''
                        }`
                      : '当前所有笔记与回收站内容'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>全部本地附件与图片：</strong>
                    {storageInfo
                      ? `${storageInfo.attachmentCount} 个文件（共 ${formatBytes(storageInfo.uploadsSizeBytes)}）`
                      : '所有已插入的图片与附件文件'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>全部本地历史快照：</strong>
                    {storageInfo
                      ? `${storageInfo.snapshots.length} 份 SQLite 自动/手动快照也将被一并删除`
                      : '所有自动及手动 SQLite 备份快照'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>应用锁与偏好设置：</strong>
                    关闭本地应用锁并重置主题、快捷键等全部设置为出厂默认
                  </span>
                </li>
              </ul>

              {/* Quick Export Backup Reminder */}
              <div
                className="px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-xs"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: 'var(--surface-card)',
                }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  还没备份？强烈建议在清除前先导出 <code className="font-mono">.airnote</code> 备份包
                </span>
                <button
                  type="button"
                  disabled={exporting || clearingAll}
                  onClick={() => void handleExportArchive()}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer shrink-0"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {exporting ? '导出中...' : '先导出备份'}
                </button>
              </div>

              {/* Lock Password Verification if Enabled */}
              {lockStatus.lockEnabled && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    验证当前锁屏口令
                  </label>
                  <input
                    type="password"
                    value={clearLockPassword}
                    onChange={(e) => {
                      setClearLockPassword(e.target.value);
                      if (clearError) setClearError(null);
                    }}
                    placeholder="请输入当前本地应用锁口令"
                    disabled={clearingAll}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm crystal-input outline-none"
                  />
                </div>
              )}

              {/* Typed Confirmation Phrase */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  为防止误操作，请手动输入{' '}
                  <code className="px-1.5 py-0.5 rounded-md font-mono font-bold text-rose-500 bg-rose-500/12 border border-rose-500/30 select-all">
                    {CLEAR_ALL_DATA_CONFIRM_PHRASE}
                  </code>{' '}
                  以确认：
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={clearConfirmInput}
                  onChange={(e) => {
                    setClearConfirmInput(e.target.value);
                    if (clearError) setClearError(null);
                  }}
                  placeholder={`请输入「${CLEAR_ALL_DATA_CONFIRM_PHRASE}」`}
                  disabled={clearingAll}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm crystal-input outline-none"
                />
              </div>

              {clearError && (
                <div className="px-3 py-2 rounded-xl text-xs font-medium text-rose-500 bg-rose-500/10 border border-rose-500/30">
                  {clearError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={closeClearAllModal}
                  className="px-4 py-2 rounded-xl text-xs font-semibold crystal-pill cursor-pointer disabled:opacity-40"
                  style={{ color: 'var(--text-primary)' }}
                >
                  取消（保留数据）
                </button>
                <button
                  type="submit"
                  disabled={!canSubmitClearAll}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {clearingAll ? '正在彻底清除...' : '确认永久清除全部数据'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
