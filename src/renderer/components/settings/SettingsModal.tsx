import { type FormEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Archive,
  Check,
  Database,
  Download,
  EyeOff,
  Fingerprint,
  FolderOpen,
  Globe,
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
  CLEAR_ALL_DATA_CONFIRM_PHRASES,
  LOCALE_OPTIONS,
  type DesktopLocalePreference,
} from '@shared/locales';
import {
  detectRuntimePlatform,
  formatAcceleratorForDisplay,
  getPlatformShortcutLabels,
  isMacPlatform,
} from '@shared/platform';
import type {
  BackupStorageInfo,
  DesktopAppInfo,
  DesktopPreferences,
  PrivacyLockStatus,
  ThemePreference,
} from '@shared/types';
import { backupApi, privacyApi } from '@renderer/api/client';
import { getActiveLocale } from '@renderer/i18n';
import { getErrorMessage } from '@renderer/i18n/errors';
import { formatDateTime } from '@renderer/i18n/format';
import { BrandLogo } from '@renderer/components/BrandLogo';
import { burstSparkles } from '@renderer/utils/effects';

type SettingsTab = 'appearance' | 'privacy' | 'data' | 'desktop' | 'about';

interface SettingsModalProps {
  prefs: DesktopPreferences;
  lockStatus: PrivacyLockStatus;
  appInfo: DesktopAppInfo | null;
  onUpdatePrefs: (patch: Partial<DesktopPreferences>, evt?: MouseEvent) => Promise<void>;
  onRelaunchApp: () => Promise<void>;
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

export function SettingsModal({
  prefs,
  lockStatus,
  appInfo,
  onUpdatePrefs,
  onRelaunchApp,
  onLockStatusChanged,
  onDataImported,
  onClearAllData,
  onClose,
  onToast,
}: SettingsModalProps) {
  const { t } = useTranslation(['settings', 'privacy', 'data', 'common']);
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [localeChangedInSession, setLocaleChangedInSession] = useState(false);
  const initialLocaleRef = useRef<DesktopLocalePreference>(prefs.locale);
  const [relaunching, setRelaunching] = useState(false);

  const activeLocale = getActiveLocale();
  const clearConfirmPhrase = CLEAR_ALL_DATA_CONFIRM_PHRASES[activeLocale];
  const platform = appInfo?.platform ?? detectRuntimePlatform();
  const isMac = isMacPlatform(platform);
  const shortcuts = getPlatformShortcutLabels(platform);
  const globalShortcutDisplay = formatAcceleratorForDisplay(prefs.globalShortcut, platform);
  const authMethodLabel = lockStatus.touchIdAvailable
    ? t('privacy:lockScreen.authMethodBoth')
    : t('privacy:lockScreen.authMethodPassword');

  const handleSelectLocale = async (next: DesktopLocalePreference) => {
    try {
      await onUpdatePrefs({ locale: next });
      if (next !== initialLocaleRef.current) {
        setLocaleChangedInSession(true);
      }
    } catch (err) {
      onToast(getErrorMessage(err));
    }
  };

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
      onToast(getErrorMessage(err, t('data:storage.errLoadInfo')));
    } finally {
      setLoadingStorage(false);
    }
  }, [onToast, t]);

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
      setPrivacyError(t('privacy:settings.errPasscodeMin'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPrivacyError(t('privacy:settings.errPasscodeMismatch'));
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
      onToast(t('privacy:settings.toastEnabled'));
    } catch (err) {
      setPrivacyError(getErrorMessage(err, t('privacy:settings.errEnableFailed')));
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPrivacyError(null);
    if (newPassword.length < 4) {
      setPrivacyError(t('privacy:settings.errNewPasscodeMin'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPrivacyError(t('privacy:settings.errNewPasscodeMismatch'));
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
      onToast(
        useSystemAuthReset
          ? t('privacy:settings.toastResetBySystemAuth')
          : t('privacy:settings.toastPasscodeUpdated'),
      );
    } catch (err) {
      setPrivacyError(getErrorMessage(err, t('privacy:settings.errChangeFailed')));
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
      onToast(t('privacy:settings.toastDisabled'));
    } catch (err) {
      setPrivacyError(getErrorMessage(err, t('privacy:settings.errDisableFailed')));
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
      onToast(t('privacy:settings.toastDisabledBySystemAuth'));
    } catch (err) {
      setPrivacyError(getErrorMessage(err, t('privacy:settings.errSystemAuthFailed')));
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
            ? t('data:archive.toastExportedEncrypted')
            : t('data:archive.toastExported'),
        );
      }
    } catch (err) {
      onToast(getErrorMessage(err, t('data:archive.errExport')));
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
      onToast(getErrorMessage(err, t('data:archive.errPick')));
    }
  };

  const handleImportArchive = async (mode: 'merge' | 'overwrite') => {
    if (!pickedFile) return;
    if (mode === 'overwrite' && !window.confirm(t('data:archive.overwriteConfirm'))) {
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
        t('data:archive.toastImported', {
          notebooks: res.stats.notebooks,
          pages: res.stats.pages,
          attachments: res.stats.attachments,
        }),
      );
    } catch (err) {
      onToast(getErrorMessage(err, t('data:archive.errImport')));
    } finally {
      setImporting(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnapshot(true);
    try {
      await backupApi.createSnapshot();
      await loadStorageInfo();
      onToast(t('data:snapshots.toastCreated'));
    } catch (err) {
      onToast(getErrorMessage(err, t('data:snapshots.errCreate')));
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
    clearConfirmInput.trim() === clearConfirmPhrase &&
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
      setClearError(getErrorMessage(err, t('data:clearAll.errClearFailed')));
    } finally {
      setClearingAll(false);
    }
  };

  const navItems: Array<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
    { id: 'appearance', label: t('settings:nav.appearance'), icon: Palette },
    { id: 'privacy', label: t('settings:nav.privacy'), icon: Shield },
    { id: 'data', label: t('settings:nav.data'), icon: Database },
    { id: 'desktop', label: t('settings:nav.desktop'), icon: Keyboard },
    { id: 'about', label: t('settings:nav.about'), icon: Info },
  ];

  const themeOptions: Array<{ value: ThemePreference; label: string; desc: string; icon: typeof Sun }> = [
    {
      value: 'light',
      label: t('settings:appearance.themeLightLabel'),
      desc: t('settings:appearance.themeLightDesc'),
      icon: Sun,
    },
    {
      value: 'dark',
      label: t('settings:appearance.themeDarkLabel'),
      desc: t('settings:appearance.themeDarkDesc'),
      icon: Moon,
    },
    {
      value: 'system',
      label: t('settings:appearance.themeSystemLabel'),
      desc: t('settings:appearance.themeSystemDesc'),
      icon: Monitor,
    },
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
              {t('settings:title')}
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
              aria-label={t('settings:closeAria')}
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
                    {t('settings:appearance.themeSection')}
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
                    {t('settings:appearance.glowSection')}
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
                        <Sparkles className="w-4 h-4 text-indigo-500" /> {t('settings:appearance.glowVividLabel')}
                      </div>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('settings:appearance.glowVividDesc')}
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
                        <EyeOff className="w-4 h-4 text-emerald-500" /> {t('settings:appearance.glowSoftLabel')}
                      </div>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('settings:appearance.glowSoftDesc')}
                      </p>
                    </button>
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    {t('settings:appearance.languageSection')}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => void handleSelectLocale('system')}
                      className={`p-3.5 rounded-2xl text-left transition-all cursor-pointer border ${
                        prefs.locale === 'system' ? 'ring-2 ring-indigo-500/50' : ''
                      }`}
                      style={{
                        borderColor: prefs.locale === 'system' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        background: prefs.locale === 'system' ? 'var(--surface-hover)' : 'var(--surface-soft)',
                      }}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <Globe className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                        {prefs.locale === 'system' && <Check className="w-3.5 h-3.5 text-indigo-500" />}
                      </div>
                      <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {t('common:language.followSystem')}
                      </div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('common:language.followSystemDesc')}
                      </div>
                    </button>

                    {LOCALE_OPTIONS.map((opt) => {
                      const active = prefs.locale === opt.code;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => void handleSelectLocale(opt.code)}
                          className={`p-3.5 rounded-2xl text-left transition-all cursor-pointer border ${
                            active ? 'ring-2 ring-indigo-500/50' : ''
                          }`}
                          style={{
                            borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            background: active ? 'var(--surface-hover)' : 'var(--surface-soft)',
                          }}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span
                              className="text-[11px] font-bold px-1.5 py-0.5 rounded-md"
                              style={{ background: 'var(--surface-card)', color: 'var(--accent-primary)' }}
                            >
                              {opt.shortLabel}
                            </span>
                            {active && <Check className="w-3.5 h-3.5 text-indigo-500" />}
                          </div>
                          <div className="text-sm font-semibold" lang={opt.code} style={{ color: 'var(--text-primary)' }}>
                            {opt.nativeName}
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {opt.code}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {localeChangedInSession && isMac && (
                    <div
                      className="px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-xs"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        background: 'var(--surface-soft)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>{t('settings:appearance.languageRestartHint')}</span>
                      <button
                        type="button"
                        disabled={relaunching}
                        onClick={() => {
                          setRelaunching(true);
                          void onRelaunchApp().finally(() => setRelaunching(false));
                        }}
                        className="px-3 py-1 rounded-xl text-xs font-semibold crystal-pill shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        {relaunching
                          ? t('settings:appearance.restarting')
                          : t('settings:appearance.restartNow')}
                      </button>
                    </div>
                  )}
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
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl crystal-pill flex items-center justify-center shrink-0">
                        <Lock className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {t('privacy:settings.appLockTitle')}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {lockStatus.lockEnabled
                            ? t('privacy:settings.appLockEnabledDesc', { shortcut: shortcuts.lock })
                            : t('privacy:settings.appLockDisabledDesc')}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!lockStatus.lockEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPrivacyError(null);
                            setPrivacyAction(privacyAction === 'enable' ? 'none' : 'enable');
                          }}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          {t('privacy:settings.enableButton')}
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
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill cursor-pointer shrink-0 whitespace-nowrap"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {t('privacy:settings.changePasscodeButton')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPrivacyError(null);
                              setUseSystemAuthReset(false);
                              setPrivacyAction(privacyAction === 'disable' ? 'none' : 'disable');
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-500 crystal-pill cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {t('privacy:settings.disableButton')}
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
                        placeholder={t('privacy:settings.setPasscodePlaceholder')}
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t('privacy:settings.confirmPasscodePlaceholder')}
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
                          {t('common:actions.cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={privacyBusy}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer"
                        >
                          {privacyBusy ? t('common:actions.saving') : t('privacy:settings.confirmEnable')}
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
                          placeholder={t('privacy:settings.currentPasscodePlaceholder')}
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
                            {t('privacy:settings.systemAuthResetBanner', { method: authMethodLabel })}
                          </span>
                        </div>
                      )}
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t('privacy:settings.newPasscodePlaceholder')}
                        className="w-full px-3 py-2 rounded-xl text-sm crystal-input outline-none"
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t('privacy:settings.confirmNewPasscodePlaceholder')}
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
                              ? t('privacy:settings.useCurrentPasscodeLink')
                              : t('privacy:settings.forgotCurrentPasscodeLink')}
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
                            {t('common:actions.cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={privacyBusy}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white btn-crystal-primary cursor-pointer"
                          >
                            {privacyBusy
                              ? useSystemAuthReset
                                ? t('privacy:settings.waitingSystemAuth')
                                : t('privacy:settings.updating')
                              : useSystemAuthReset
                                ? t('privacy:settings.verifyAndReset')
                                : t('privacy:settings.updatePasscode')}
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
                        placeholder={t('privacy:settings.disablePasscodePlaceholder')}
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
                            {t('privacy:settings.forgotDisableLink')}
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
                            {t('common:actions.cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={privacyBusy}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-rose-500 cursor-pointer"
                          >
                            {t('privacy:settings.confirmDisable')}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </section>

                <section className="space-y-3">
                  {isMac && (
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
                            <span>{t('privacy:settings.touchIdTitle')}</span>
                            {!lockStatus.touchIdAvailable && (
                              <span
                                className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold"
                                style={{
                                  background: 'var(--surface-card)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {t('privacy:settings.touchIdUnavailableBadge')}
                              </span>
                            )}
                          </div>
                          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {lockStatus.touchIdAvailable
                              ? t('privacy:settings.touchIdAvailableDesc')
                              : t('privacy:settings.touchIdUnavailableDesc')}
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
                  )}

                  <label
                    className="flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('privacy:settings.lockOnSleepTitle')}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('privacy:settings.lockOnSleepDesc')}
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
                    className="flex items-center justify-between gap-4 p-3.5 rounded-2xl border"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('privacy:settings.autoLockTitle')}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('privacy:settings.autoLockDesc')}
                      </div>
                    </div>
                    <select
                      value={prefs.autoLockMinutes}
                      disabled={!lockStatus.lockEnabled}
                      onChange={(e) => void onUpdatePrefs({ autoLockMinutes: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-xl text-xs font-medium crystal-input outline-none shrink-0"
                    >
                      <option value={0}>{t('privacy:settings.autoLockOff')}</option>
                      <option value={3}>{t('privacy:settings.autoLockMinutes', { minutes: 3 })}</option>
                      <option value={5}>{t('privacy:settings.autoLockMinutes', { minutes: 5 })}</option>
                      <option value={10}>{t('privacy:settings.autoLockMinutes', { minutes: 10 })}</option>
                      <option value={30}>{t('privacy:settings.autoLockMinutes', { minutes: 30 })}</option>
                    </select>
                  </div>

                  <label
                    className="flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-soft)' }}
                  >
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('privacy:settings.privacyBlurTitle')}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('privacy:settings.privacyBlurDesc')}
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
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold min-w-0" style={{ color: 'var(--text-primary)' }}>
                      <HardDrive className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <span className="truncate">{t('data:storage.title')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void backupApi.openDataDir()}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {isMac ? t('data:storage.openInFinder') : t('data:storage.openInExplorer')}
                    </button>
                  </div>
                  <div
                    className="text-xs font-mono px-3 py-2 rounded-xl break-all"
                    style={{ background: 'var(--surface-card)', color: 'var(--text-secondary)' }}
                  >
                    {storageInfo?.dataDir || appInfo?.dataDir || t('common:actions.loading')}
                  </div>
                  {storageInfo && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-card)' }}>
                        <div style={{ color: 'var(--text-muted)' }}>{t('data:storage.notesStatsLabel')}</div>
                        <div className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {t('data:storage.notesStatsValue', {
                            notebooks: storageInfo.notebookCount,
                            pages: storageInfo.pageCount,
                          })}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-card)' }}>
                        <div style={{ color: 'var(--text-muted)' }}>{t('data:storage.dbSizeLabel')}</div>
                        <div className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {formatBytes(storageInfo.dbSizeBytes)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-card)' }}>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {t('data:storage.attachmentsLabel', { count: storageInfo.attachmentCount })}
                        </div>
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
                    {t('data:archive.title')}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('data:archive.desc')}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={exportPassword}
                      onChange={(e) => setExportPassword(e.target.value)}
                      placeholder={t('data:archive.exportPasswordPlaceholder')}
                      className="flex-1 px-3 py-2 rounded-xl text-xs crystal-input outline-none"
                    />
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => void handleExportArchive()}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-white btn-crystal-primary flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {exporting ? t('data:archive.exporting') : t('data:archive.exportButton')}
                    </button>
                  </div>

                  <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium min-w-0 truncate" style={{ color: 'var(--text-secondary)' }}>
                        {pickedFile
                          ? t('data:archive.pickedFile', { filename: pickedFile.filename })
                          : t('data:archive.restorePrompt')}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePickImportFile()}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {t('data:archive.pickFileButton')}
                      </button>
                    </div>

                    {pickedFile && (
                      <div className="space-y-2">
                        {pickedFile.passwordProtected && (
                          <input
                            type="password"
                            value={importPassword}
                            onChange={(e) => setImportPassword(e.target.value)}
                            placeholder={t('data:archive.importPasswordPlaceholder')}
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
                            {importing ? t('data:archive.importing') : t('data:archive.mergeButton')}
                          </button>
                          <button
                            type="button"
                            disabled={importing}
                            onClick={() => void handleImportArchive('overwrite')}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-rose-500 crystal-pill cursor-pointer"
                          >
                            {t('data:archive.overwriteButton')}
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
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {t('data:snapshots.title')}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('data:snapshots.desc')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={creatingSnapshot || loadingStorage}
                      onClick={() => void handleCreateSnapshot()}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${creatingSnapshot ? 'animate-spin' : ''}`} />
                      {t('data:snapshots.createButton')}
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
                        {t('data:snapshots.empty')}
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
                        <span>{t('data:clearAll.sectionTitle')}</span>
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                          {t('data:clearAll.irreversibleBadge')}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {t('data:clearAll.sectionDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openClearAllModal}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap shadow-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('data:clearAll.triggerButton')}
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
                      {isMac ? t('settings:desktop.trayTitle') : t('settings:desktop.trayTitleWin')}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {isMac ? t('settings:desktop.trayDesc') : t('settings:desktop.trayDescWin')}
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
                      {t('settings:desktop.shortcutTitle', { shortcut: globalShortcutDisplay.short })}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {t('settings:desktop.shortcutDesc', {
                        shortcutVerbose: globalShortcutDisplay.verbose,
                      })}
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
                    {t('settings:desktop.shortcutsHeader')}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">{shortcuts.search}</kbd>{' '}
                      {t('settings:desktop.shortcutSearch')}
                    </div>
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">{shortcuts.settings}</kbd>{' '}
                      {t('settings:desktop.shortcutSettings')}
                    </div>
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">{shortcuts.lock}</kbd>{' '}
                      {t('settings:desktop.shortcutLock')}
                    </div>
                    <div>
                      <kbd className="px-1.5 py-0.5 rounded crystal-pill font-mono">/</kbd>{' '}
                      {t('settings:desktop.shortcutSlash')}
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
                  {t('settings:about.appName')}
                </div>
                <div className="text-xs px-3 py-1 rounded-full crystal-pill font-mono" style={{ color: 'var(--accent-primary)' }}>
                  {t('settings:about.versionBadge', { version: appInfo?.version || __APP_VERSION__ })}
                </div>
                <p className="text-xs max-w-md leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {t('settings:about.description')}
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
                    {t('data:clearAll.modalTitle')}
                  </h4>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('data:clearAll.modalSubtitle')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingAll}
                onClick={closeClearAllModal}
                className="w-8 h-8 rounded-xl flex items-center justify-center hover:opacity-80 cursor-pointer disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={t('data:clearAll.cancelAria')}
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
                  <span>{t('data:clearAll.warningHeading')}</span>
                </div>
                <p style={{ color: 'var(--text-primary)' }}>
                  {t('data:clearAll.warningBody')}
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
                    <strong>{t('data:clearAll.itemNotesStrong')}</strong>
                    {storageInfo
                      ? t('data:clearAll.itemNotesStats', {
                          notebooks: storageInfo.notebookCount,
                          pages: storageInfo.pageCount,
                          trash:
                            storageInfo.trashPageCount > 0
                              ? t('data:clearAll.itemNotesTrash', { count: storageInfo.trashPageCount })
                              : '',
                        })
                      : t('data:clearAll.itemNotesFallback')}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>{t('data:clearAll.itemAttachmentsStrong')}</strong>
                    {storageInfo
                      ? t('data:clearAll.itemAttachmentsStats', {
                          count: storageInfo.attachmentCount,
                          size: formatBytes(storageInfo.uploadsSizeBytes),
                        })
                      : t('data:clearAll.itemAttachmentsFallback')}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>{t('data:clearAll.itemSnapshotsStrong')}</strong>
                    {storageInfo
                      ? t('data:clearAll.itemSnapshotsStats', { count: storageInfo.snapshots.length })
                      : t('data:clearAll.itemSnapshotsFallback')}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-500 font-bold">•</span>
                  <span>
                    <strong>{t('data:clearAll.itemPrefsStrong')}</strong>
                    {t('data:clearAll.itemPrefsDesc')}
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
                  {t('data:clearAll.backupPromptPrefix')}
                  <code className="font-mono">.airnote</code>
                  {t('data:clearAll.backupPromptSuffix')}
                </span>
                <button
                  type="button"
                  disabled={exporting || clearingAll}
                  onClick={() => void handleExportArchive()}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold crystal-pill flex items-center gap-1.5 cursor-pointer shrink-0"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {exporting ? t('data:archive.exporting') : t('data:clearAll.exportFirstButton')}
                </button>
              </div>

              {/* Lock Password Verification if Enabled */}
              {lockStatus.lockEnabled && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t('data:clearAll.passcodeLabel')}
                  </label>
                  <input
                    type="password"
                    value={clearLockPassword}
                    onChange={(e) => {
                      setClearLockPassword(e.target.value);
                      if (clearError) setClearError(null);
                    }}
                    placeholder={t('data:clearAll.passcodePlaceholder')}
                    disabled={clearingAll}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm crystal-input outline-none"
                  />
                </div>
              )}

              {/* Typed Confirmation Phrase */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {t('data:clearAll.phraseLabelPrefix')}
                  <code className="px-1.5 py-0.5 rounded-md font-mono font-bold text-rose-500 bg-rose-500/12 border border-rose-500/30 select-all">
                    {clearConfirmPhrase}
                  </code>
                  {t('data:clearAll.phraseLabelSuffix')}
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
                  placeholder={t('data:clearAll.phrasePlaceholder', { phrase: clearConfirmPhrase })}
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
                  {t('data:clearAll.cancelKeepData')}
                </button>
                <button
                  type="submit"
                  disabled={!canSubmitClearAll}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {clearingAll ? t('data:clearAll.clearing') : t('data:clearAll.confirmButton')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
