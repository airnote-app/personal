import { type MouseEvent, useCallback, useEffect, useState } from 'react';
import type {
  DesktopAppInfo,
  DesktopPreferences,
  PrivacyLockStatus,
  SearchResultItem,
} from '@shared/types';
import { backupApi, privacyApi, systemApi } from '@renderer/api/client';
import { BrandLogo } from '@renderer/components/BrandLogo';
import { DesktopWorkspace } from '@renderer/components/desktop/DesktopWorkspace';
import { LockScreenOverlay } from '@renderer/components/privacy/LockScreenOverlay';
import { QuickSearchModal } from '@renderer/components/search/QuickSearchModal';
import { SettingsModal } from '@renderer/components/settings/SettingsModal';
import { useWorkspace } from '@renderer/stores/useWorkspace';
import {
  burstSparkles,
  triggerEntranceSheen,
  useSpecularTracking,
} from '@renderer/utils/effects';

const DEFAULT_PREFS: DesktopPreferences = {
  theme: 'system',
  softGlow: false,
  trayEnabled: true,
  globalShortcutEnabled: false,
  globalShortcut: 'Alt+Space',
  lockEnabled: false,
  touchIdEnabled: true,
  autoLockMinutes: 10,
  lockOnSleep: true,
  blurOnUnfocus: false,
};

const DEFAULT_LOCK: PrivacyLockStatus = {
  lockEnabled: false,
  locked: false,
  touchIdAvailable: false,
  touchIdEnabled: true,
  systemAuthAvailable: false,
  autoLockMinutes: 10,
  lockOnSleep: true,
  blurOnUnfocus: false,
};

export function App() {
  const [booting, setBooting] = useState(true);
  const [prefs, setPrefs] = useState<DesktopPreferences>(DEFAULT_PREFS);
  const [lockStatus, setLockStatus] = useState<PrivacyLockStatus>(DEFAULT_LOCK);
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  );
  const [windowBlurred, setWindowBlurred] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const resolvedTheme: 'light' | 'dark' =
    prefs.theme === 'system' ? systemTheme : prefs.theme;

  useSpecularTracking(resolvedTheme === 'dark' && !prefs.softGlow);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  const workspaceEnabled = !booting && !lockStatus.locked;
  const workspace = useWorkspace(workspaceEnabled, showToast);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Initial desktop bootstrap
  useEffect(() => {
    let active = true;
    Promise.all([
      systemApi.getAppInfo(),
      systemApi.getPreferences(),
      privacyApi.getStatus(),
    ])
      .then(([info, loadedPrefs, status]) => {
        if (!active) return;
        setAppInfo(info);
        setSystemTheme(info.resolvedTheme);
        setPrefs(loadedPrefs);
        setLockStatus(status);
      })
      .catch(() => {
        // Fallback to defaults if bridge is unavailable
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to Electron native events
  useEffect(() => {
    if (!window.airnote) return;
    const unsubs = [
      window.airnote.onLocked((locked) => {
        if (locked) {
          setSearchOpen(false);
          setSettingsOpen(false);
        }
        setLockStatus((prev) => ({ ...prev, locked }));
        void privacyApi
          .getStatus()
          .then((fresh) => setLockStatus(fresh))
          .catch(() => {
            // Keep optimistic lock state
          });
      }),
      window.airnote.onSystemThemeChanged((resolved) => {
        setSystemTheme(resolved);
      }),
      window.airnote.onWindowBlurChanged((blurred) => {
        setWindowBlurred(blurred);
      }),
      window.airnote.onMenuCommand((cmd) => {
        if (cmd === 'paste-plain') {
          window.dispatchEvent(new CustomEvent('airnote:paste-plain'));
          void window.airnote.invoke('edit:paste-plain');
          return;
        }
        if (lockStatus.locked) return;
        if (cmd === 'search') setSearchOpen((prev) => !prev);
        if (cmd === 'settings') setSettingsOpen(true);
      }),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [lockStatus.locked]);

  useEffect(() => {
    if (!booting && !lockStatus.locked) {
      triggerEntranceSheen(prefs.softGlow);
    }
  }, [booting, lockStatus.locked, prefs.softGlow]);

  // Global keyboard shortcuts
  useEffect(() => {
    if (lockStatus.locked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        if (lockStatus.lockEnabled) {
          e.preventDefault();
          void handleLockNow();
        }
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lockStatus.locked, lockStatus.lockEnabled]);

  const handleUpdatePrefs = async (patch: Partial<DesktopPreferences>, evt?: MouseEvent) => {
    const updated = await systemApi.updatePreferences(patch);
    setPrefs(updated);
    if (patch.theme !== undefined) {
      burstSparkles(evt, updated.softGlow);
      const label =
        patch.theme === 'dark'
          ? '星钻夜幕主题'
          : patch.theme === 'light'
            ? '冰晶晨露主题'
            : '跟随系统主题';
      showToast(`✦ 已切换为${label}`);
    } else if (patch.softGlow !== undefined) {
      if (!patch.softGlow) burstSparkles(evt, false);
      showToast(patch.softGlow ? '已切换为柔和护眼光效' : '✦ 已切换为璀璨琉璃光效');
    }
  };

  const handleLockNow = async () => {
    if (!lockStatus.lockEnabled) {
      setSettingsOpen(true);
      showToast('请先在「设置 → 隐私与锁定」中开启本地应用锁');
      return;
    }
    await workspace.flushPendingSave();
    setSearchOpen(false);
    setSettingsOpen(false);
    const next = await privacyApi.lockNow();
    setLockStatus(next);
  };

  const handleLockStatusChanged = useCallback((next: PrivacyLockStatus) => {
    setLockStatus(next);
    setPrefs((prev) => ({
      ...prev,
      lockEnabled: next.lockEnabled,
      touchIdEnabled: next.touchIdEnabled,
    }));
  }, []);

  const handleSelectSearchPage = async (page: SearchResultItem) => {
    await workspace.jumpToPage(page.notebookId, page.sectionId, page.id);
  };

  const handleClearAllData = useCallback(
    async (confirmPhrase: string, lockPassword?: string) => {
      workspace.discardPendingDraft();
      const result = await backupApi.clearAllData(confirmPhrase, lockPassword);
      try {
        window.localStorage.clear();
      } catch {
        // Ignore storage errors
      }
      setPrefs(result.preferences);
      setLockStatus(result.lockStatus);
      setSearchOpen(false);
      setSettingsOpen(false);
      await workspace.reloadAll();
      showToast('已彻底清除全部本地数据并恢复初始状态');
    },
    [workspace, showToast],
  );

  const rootClass = `airnote-root theme-${resolvedTheme} ${prefs.softGlow ? 'glow-soft' : ''}`;
  const privacyBlurred = prefs.blurOnUnfocus && windowBlurred && !lockStatus.locked;

  return (
    <div className={rootClass}>
      {/* Aurora Background Layer */}
      <div className="aurora-layer" aria-hidden="true">
        <div className="aurora-orb orb-1" />
        <div className="aurora-orb orb-2" />
        <div className="aurora-orb orb-3" />
        <span className="ambient-star" style={{ top: '10%', left: '15%', fontSize: 13 }}>
          ✦
        </span>
        <span
          className="ambient-star"
          style={{ top: '22%', right: '14%', fontSize: 11, animationDelay: '1s' }}
        >
          ✧
        </span>
        <span
          className="ambient-star"
          style={{ bottom: '18%', left: '26%', fontSize: 10, animationDelay: '0.6s' }}
        >
          ✦
        </span>
        <span
          className="ambient-star"
          style={{ top: '48%', right: '8%', fontSize: 14, animationDelay: '1.8s' }}
        >
          ✦
        </span>
        <span
          className="ambient-star"
          style={{ bottom: '12%', right: '32%', fontSize: 12, animationDelay: '2.4s' }}
        >
          ✧
        </span>
      </div>

      {booting ? (
        <main className="relative z-10 flex-1 flex items-center justify-center min-h-[100dvh]">
          <div className="crystal-card rounded-3xl px-8 py-6 flex items-center gap-3 animate-crystal">
            <BrandLogo size="sm" />
            <span className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
              正在启动本地工作台...
            </span>
          </div>
        </main>
      ) : lockStatus.locked ? (
        <LockScreenOverlay
          lockStatus={lockStatus}
          onStatusRefreshed={setLockStatus}
          onUnlocked={(next, message) => {
            setLockStatus(next);
            setPrefs((prev) => ({
              ...prev,
              lockEnabled: next.lockEnabled,
              touchIdEnabled: next.touchIdEnabled,
            }));
            showToast(message || '✦ 已解锁 AirNote');
          }}
        />
      ) : workspace.loading ? (
        <main className="relative z-10 flex-1 flex items-center justify-center min-h-[100dvh]">
          <div className="crystal-card rounded-3xl px-8 py-6 flex items-center gap-3 animate-crystal">
            <BrandLogo size="sm" />
            <span className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
              正在加载您的本地笔记...
            </span>
          </div>
        </main>
      ) : (
        <div className={`flex-1 flex min-h-0 transition-[filter] duration-200 ${privacyBlurred ? 'privacy-blur-active' : ''}`}>
          <DesktopWorkspace
            workspace={workspace}
            softGlow={prefs.softGlow}
            lockEnabled={lockStatus.lockEnabled}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onLockNow={() => void handleLockNow()}
            onToast={showToast}
          />
        </div>
      )}

      {/* Global Modals */}
      {!lockStatus.locked && searchOpen && (
        <QuickSearchModal
          onClose={() => setSearchOpen(false)}
          onSelectPage={(p) => void handleSelectSearchPage(p)}
        />
      )}

      {!lockStatus.locked && settingsOpen && (
        <SettingsModal
          prefs={prefs}
          lockStatus={lockStatus}
          appInfo={appInfo}
          onUpdatePrefs={handleUpdatePrefs}
          onLockStatusChanged={handleLockStatusChanged}
          onDataImported={() => workspace.reloadAll()}
          onClearAllData={handleClearAllData}
          onClose={() => setSettingsOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-2xl text-xs font-semibold text-white animate-crystal"
          style={{
            background: 'linear-gradient(135deg, rgba(30, 41, 82, 0.94), rgba(79, 70, 229, 0.94))',
            border: '1px solid rgba(255, 255, 255, 0.28)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
