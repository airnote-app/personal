import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  globalShortcut,
  nativeImage,
  nativeTheme,
  powerMonitor,
  protocol,
  session,
  shell,
} from 'electron';
import {
  resolveDesktopLocale,
  type DesktopLocalePreference,
} from '../shared/locales.js';
import { LOCAL_USER_ID, type DesktopPreferences } from '../shared/types.js';
import { initDatabase } from './db/client.js';
import { createScopedDb } from './db/scoped.js';
import { getMainLocale, setMainLocale, tMain } from './i18n/index.js';
import { registerIpcHandlers } from './ipc/register-handlers.js';
import { AttachmentService } from './services/attachment-service.js';
import { BackupService } from './services/backup-service.js';
import { createMacOsSystemAuthProvider } from './services/macos-auth.js';
import { PrivacyAndPrefsService } from './services/privacy-service.js';
import { SqliteFts5SearchService } from './services/search-service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_PROTOCOL = 'airnote-local';
const APP_HOST = 'app';

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let idleCheckTimer: NodeJS.Timeout | null = null;
let currentGlobalShortcut: string | null = null;

function getMimeTypeForStatic(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.json': 'application/json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
  };
  return map[ext] ?? 'application/octet-stream';
}

function resolveRendererDistDir(): string {
  // dist/main/main/index.js -> dist/renderer
  return path.resolve(__dirname, '..', '..', 'renderer');
}

function resolvePreloadPath(): string {
  // dist/main/main/index.js -> dist/preload/preload/index.cjs
  return path.resolve(__dirname, '..', '..', 'preload', 'preload', 'index.cjs');
}

function resolveIconPath(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', 'public', 'icon-512.png'),
    path.resolve(process.resourcesPath || '', 'public', 'icon-512.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

function showAndFocusWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function sendToRenderer(channel: string, payload?: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });

  app.whenReady().then(() => {
    const dataDir = app.getPath('userData');
    const dbPath = path.join(dataDir, 'airnote.db');
    const uploadsDir = path.join(dataDir, 'uploads');
    const backupsDir = path.join(dataDir, 'backups');
    const prefsPath = path.join(dataDir, 'preferences.json');

    // Load preferences first so initial locale drives welcome workspace seeding & native menus
    const privacyService = new PrivacyAndPrefsService(prefsPath, createMacOsSystemAuthProvider());
    const initialLocale = resolveDesktopLocale(
      privacyService.getPreferences().locale,
      app.getPreferredSystemLanguages(),
    );
    setMainLocale(initialLocale);

    const db = initDatabase(dbPath, uploadsDir, initialLocale);
    const scopedDb = createScopedDb(db, LOCAL_USER_ID);
    const searchService = new SqliteFts5SearchService(db);
    const attachmentService = new AttachmentService(db, uploadsDir, LOCAL_USER_ID);
    const backupService = new BackupService(db, dataDir, dbPath, uploadsDir, backupsDir);

    // Create a daily auto snapshot if none exists within the last 24h
    const existingSnapshots = backupService.listSnapshots();
    const latestSnapshot = existingSnapshots[0];
    if (!latestSnapshot || Date.now() - latestSnapshot.createdAt > 24 * 60 * 60 * 1000) {
      try {
        backupService.createSnapshot('auto');
      } catch {
        // Non-fatal on startup
      }
    }

    // Register airnote://app protocol (serves both SPA assets & /api/attachments/:id)
    const rendererDistDir = resolveRendererDistDir();
    protocol.handle(APP_PROTOCOL, (request) => {
      const url = new URL(request.url);
      if (url.hostname !== APP_HOST) {
        return new Response('Forbidden', { status: 403 });
      }

      const attachmentMatch = url.pathname.match(/^\/api\/attachments\/([^/]+)(?:\/[^/]+)?$/);
      if (attachmentMatch) {
        if (privacyService.isLocked()) {
          return new Response('Locked', { status: 423 });
        }
        const attachmentId = decodeURIComponent(attachmentMatch[1]);
        const file = attachmentService.readFile(attachmentId);
        if (!file) {
          return new Response('Not Found', { status: 404 });
        }
        const forceDownload = url.searchParams.get('download') === '1';
        const canInline = !forceDownload && file.canInline;
        const asciiFallback =
          file.row.filename
            .replace(/[^\x20-\x7e]/g, '_')
            .replace(/["\\;]/g, '_')
            .trim() || 'attachment';
        const encodedName = encodeURIComponent(file.row.filename).replace(
          /[!'()*]/g,
          (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
        );
        return new Response(file.bytes, {
          status: 200,
          headers: {
            'Content-Type': canInline ? file.row.mime_type : 'application/octet-stream',
            'Content-Length': String(file.bytes.byteLength),
            'Content-Disposition': canInline
              ? `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
              : `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=3600',
          },
        });
      }

      // Static renderer assets
      const requestedRel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
      let targetFile = path.resolve(rendererDistDir, requestedRel);
      if (!targetFile.startsWith(`${rendererDistDir}${path.sep}`) || !fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
        targetFile = path.join(rendererDistDir, 'index.html');
      }
      if (!fs.existsSync(targetFile)) {
        return new Response('Renderer build missing', { status: 404 });
      }
      const content = fs.readFileSync(targetFile);
      return new Response(content, {
        status: 200,
        headers: {
          'Content-Type': getMimeTypeForStatic(targetFile),
          'Content-Length': String(content.byteLength),
        },
      });
    });

    // In dev mode, redirect http://127.0.0.1:5174/api/attachments/* -> airnote://app/api/attachments/*
    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl) {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: [`${devServerUrl}/api/attachments/*`] },
        (details, callback) => {
          const parsed = new URL(details.url);
          callback({
            redirectURL: `${APP_PROTOCOL}://${APP_HOST}${parsed.pathname}${parsed.search}`,
          });
        },
      );
    }

    function buildTrayMenu(): Menu {
      return Menu.buildFromTemplate([
        { label: tMain('tray.showApp'), click: () => showAndFocusWindow() },
        {
          label: tMain('tray.quickSearch'),
          click: () => {
            showAndFocusWindow();
            sendToRenderer('menu:command', 'search');
          },
        },
        {
          label: tMain('tray.lockNow'),
          click: () => {
            const status = privacyService.lockNow();
            sendToRenderer('privacy:locked', status.locked);
          },
        },
        { type: 'separator' },
        {
          label: tMain('tray.quit'),
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]);
    }

    function applyTray(enabled: boolean): void {
      if (enabled && !tray) {
        const iconPath = resolveIconPath();
        const img = fs.existsSync(iconPath)
          ? nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 })
          : nativeImage.createEmpty();
        tray = new Tray(img);
        tray.setToolTip('AirNote Personal');
        tray.on('click', () => {
          if (mainWindow?.isVisible() && mainWindow.isFocused()) {
            mainWindow.hide();
          } else {
            showAndFocusWindow();
          }
        });
        tray.setContextMenu(buildTrayMenu());
      } else if (enabled && tray) {
        tray.setContextMenu(buildTrayMenu());
      } else if (!enabled && tray) {
        tray.destroy();
        tray = null;
      }
    }

    function syncMacOsAppleLanguages(preference: DesktopLocalePreference): void {
      if (process.platform !== 'darwin' || !app.isPackaged) return;
      const bundleId = 'com.airnote.personal.desktop';
      try {
        if (preference === 'system') {
          execFile('defaults', ['delete', bundleId, 'AppleLanguages'], () => {
            // Best-effort cleanup
          });
        } else {
          const macLang = preference === 'zh-CN' ? 'zh-Hans' : 'en';
          execFile('defaults', ['write', bundleId, 'AppleLanguages', '-array', macLang], () => {
            // Takes effect on next app launch for native NSOpenPanel/NSSavePanel buttons
          });
        }
      } catch {
        // Ignore
      }
    }

    function applyGlobalShortcut(prefs: DesktopPreferences): void {
      if (currentGlobalShortcut) {
        try {
          globalShortcut.unregister(currentGlobalShortcut);
        } catch {
          // Ignore
        }
        currentGlobalShortcut = null;
      }
      if (prefs.globalShortcutEnabled && prefs.globalShortcut) {
        try {
          const registered = globalShortcut.register(prefs.globalShortcut, () => {
            if (mainWindow?.isVisible() && mainWindow.isFocused()) {
              mainWindow.hide();
            } else {
              showAndFocusWindow();
            }
          });
          if (registered) {
            currentGlobalShortcut = prefs.globalShortcut;
          }
        } catch {
          // Invalid or busy shortcut
        }
      }
    }

    let lastLocalePref: DesktopLocalePreference = privacyService.getPreferences().locale;

    function applyPreferences(prefs: DesktopPreferences): void {
      nativeTheme.themeSource = prefs.theme;
      const nextResolvedLocale = resolveDesktopLocale(
        prefs.locale,
        app.getPreferredSystemLanguages(),
      );
      const localeChanged = nextResolvedLocale !== getMainLocale();
      if (localeChanged) {
        setMainLocale(nextResolvedLocale);
        buildApplicationMenu();
        sendToRenderer('system:locale-changed', nextResolvedLocale);
      }
      if (prefs.locale !== lastLocalePref) {
        lastLocalePref = prefs.locale;
        syncMacOsAppleLanguages(prefs.locale);
      }
      applyTray(prefs.trayEnabled);
      applyGlobalShortcut(prefs);
    }

    function buildApplicationMenu(): void {
      const template: Electron.MenuItemConstructorOptions[] = [
        ...(process.platform === 'darwin'
          ? [
              {
                label: app.name,
                submenu: [
                  { role: 'about' as const, label: tMain('menu.about') },
                  { type: 'separator' as const },
                  {
                    label: tMain('menu.preferences'),
                    accelerator: 'Command+,',
                    click: () => {
                      showAndFocusWindow();
                      sendToRenderer('menu:command', 'settings');
                    },
                  },
                  {
                    label: tMain('menu.lockNow'),
                    accelerator: 'CommandOrControl+Shift+L',
                    click: () => {
                      const status = privacyService.lockNow();
                      sendToRenderer('privacy:locked', status.locked);
                    },
                  },
                  { type: 'separator' as const },
                  { role: 'services' as const },
                  { type: 'separator' as const },
                  { role: 'hide' as const, label: tMain('menu.hide') },
                  { role: 'hideOthers' as const, label: tMain('menu.hideOthers') },
                  { role: 'unhide' as const, label: tMain('menu.unhide') },
                  { type: 'separator' as const },
                  {
                    label: tMain('menu.quit'),
                    accelerator: 'Command+Q',
                    click: () => {
                      isQuitting = true;
                      app.quit();
                    },
                  },
                ],
              },
            ]
          : []),
        {
          label: tMain('menu.file'),
          submenu: [
            {
              label: tMain('menu.quickSearch'),
              accelerator: 'CommandOrControl+K',
              click: () => sendToRenderer('menu:command', 'search'),
            },
            { type: 'separator' as const },
            { role: 'close' as const, label: tMain('menu.closeWindow') },
          ],
        },
        {
          label: tMain('menu.edit'),
          submenu: [
            { role: 'undo' as const, label: tMain('menu.undo') },
            { role: 'redo' as const, label: tMain('menu.redo') },
            { type: 'separator' as const },
            { role: 'cut' as const, label: tMain('menu.cut') },
            { role: 'copy' as const, label: tMain('menu.copy') },
            { role: 'paste' as const, label: tMain('menu.paste') },
            {
              label: tMain('menu.pasteAndMatchStyle'),
              accelerator: process.platform === 'darwin' ? 'Alt+Shift+CmdOrCtrl+V' : 'Shift+CmdOrCtrl+V',
              click: (_menuItem, browserWindow) => {
                const win =
                  browserWindow instanceof BrowserWindow ? browserWindow : mainWindow;
                if (!win || win.isDestroyed()) return;
                // 由渲染进程先同步标记纯文本粘贴状态，再回调 edit:paste-plain 触发 pasteAndMatchStyle，消除时序竞态
                win.webContents.send('menu:command', 'paste-plain');
              },
            },
            { role: 'selectAll' as const, label: tMain('menu.selectAll') },
          ],
        },
        {
          label: tMain('menu.view'),
          submenu: [
            { role: 'reload' as const, label: tMain('menu.reload') },
            { role: 'toggleDevTools' as const, label: tMain('menu.toggleDevTools') },
            { type: 'separator' as const },
            { role: 'resetZoom' as const, label: tMain('menu.resetZoom') },
            { role: 'zoomIn' as const, label: tMain('menu.zoomIn') },
            { role: 'zoomOut' as const, label: tMain('menu.zoomOut') },
            { type: 'separator' as const },
            { role: 'togglefullscreen' as const, label: tMain('menu.toggleFullscreen') },
          ],
        },
        {
          label: tMain('menu.window'),
          submenu: [
            { role: 'minimize' as const, label: tMain('menu.minimize') },
            { role: 'zoom' as const, label: tMain('menu.zoom') },
            { type: 'separator' as const },
            { role: 'front' as const, label: tMain('menu.front') },
          ],
        },
      ];
      Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    }

    function createMainWindow(): void {
      const prefs = privacyService.getPreferences();
      const darkBg = nativeTheme.shouldUseDarkColors;

      mainWindow = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 960,
        minHeight: 640,
        title: 'AirNote Personal',
        backgroundColor: darkBg ? '#070b1a' : '#eef3ff',
        titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
        trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 16 } : undefined,
        show: false,
        webPreferences: {
          preload: resolvePreloadPath(),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: true,
        },
      });

      mainWindow.once('ready-to-show', () => {
        mainWindow?.show();
      });

      mainWindow.on('blur', () => {
        sendToRenderer('window:blur-changed', true);
      });

      mainWindow.on('focus', () => {
        sendToRenderer('window:blur-changed', false);
      });

      mainWindow.on('close', (e) => {
        if (process.platform === 'darwin' && !isQuitting && privacyService.getPreferences().trayEnabled) {
          e.preventDefault();
          mainWindow?.hide();
        }
      });

      mainWindow.on('closed', () => {
        mainWindow = null;
      });

      // External links open in system browser
      mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        try {
          const parsed = new URL(url);
          if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
            void shell.openExternal(parsed.toString());
          }
        } catch {
          // Ignore
        }
        return { action: 'deny' };
      });

      mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
        const isInternal =
          targetUrl.startsWith(`${APP_PROTOCOL}://${APP_HOST}`) ||
          (devServerUrl && targetUrl.startsWith(devServerUrl));
        if (!isInternal) {
          event.preventDefault();
          try {
            const parsed = new URL(targetUrl);
            if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
              void shell.openExternal(parsed.toString());
            }
          } catch {
            // Ignore
          }
        }
      });

      if (devServerUrl) {
        void mainWindow.loadURL(devServerUrl);
      } else {
        void mainWindow.loadURL(`${APP_PROTOCOL}://${APP_HOST}/index.html`);
      }

      applyPreferences(prefs);
    }

    registerIpcHandlers({
      scopedDb,
      searchService,
      attachmentService,
      privacyService,
      backupService,
      dataDir,
      getMainWindow: () => mainWindow,
      onPreferencesApplied: applyPreferences,
      onLockStateChanged: (locked) => sendToRenderer('privacy:locked', locked),
    });

    buildApplicationMenu();
    createMainWindow();

    // System dark/light theme sync
    nativeTheme.on('updated', () => {
      sendToRenderer('system:theme-changed', nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
    });

    // Power monitor: auto-lock on macOS sleep / screen lock
    const triggerSleepLock = () => {
      const prefs = privacyService.getPreferences();
      if (prefs.lockEnabled && prefs.lockOnSleep && !privacyService.isLocked()) {
        const status = privacyService.lockNow();
        sendToRenderer('privacy:locked', status.locked);
      }
    };
    powerMonitor.on('lock-screen', triggerSleepLock);
    powerMonitor.on('suspend', triggerSleepLock);

    // Idle auto-lock check every 15s
    idleCheckTimer = setInterval(() => {
      const prefs = privacyService.getPreferences();
      if (!prefs.lockEnabled || prefs.autoLockMinutes <= 0 || privacyService.isLocked()) {
        return;
      }
      const idleSeconds = powerMonitor.getSystemIdleTime();
      if (idleSeconds >= prefs.autoLockMinutes * 60) {
        const status = privacyService.lockNow();
        sendToRenderer('privacy:locked', status.locked);
      }
    }, 15_000);

    app.on('activate', () => {
      if (!mainWindow) {
        createMainWindow();
      } else {
        showAndFocusWindow();
      }
    });

    app.on('before-quit', () => {
      isQuitting = true;
      if (idleCheckTimer) clearInterval(idleCheckTimer);
      globalShortcut.unregisterAll();
      try {
        db.close();
      } catch {
        // Ignore
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
