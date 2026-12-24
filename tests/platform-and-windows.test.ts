import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  formatAcceleratorForDisplay,
  getDefaultGlobalShortcut,
  getPlatformShortcutLabels,
  isMacPlatform,
  isWindowsPlatform,
} from '../src/shared/platform.js';
import { LOCAL_USER_ID } from '../src/shared/types.js';
import { initDatabase } from '../src/main/db/client.js';
import { createScopedDb } from '../src/main/db/scoped.js';
import { setMainLocale } from '../src/main/i18n/index.js';
import { AttachmentService } from '../src/main/services/attachment-service.js';
import { encodeAirNoteArchive } from '../src/main/services/backup-archive.js';
import { BackupService } from '../src/main/services/backup-service.js';
import { buildContextMenuTemplate } from '../src/main/services/context-menu.js';
import { PrivacyAndPrefsService } from '../src/main/services/privacy-service.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Cross-platform & Windows desktop support', () => {
  it('resolves macOS vs Windows platform flags, default shortcuts, and display labels', () => {
    expect(isMacPlatform('darwin')).toBe(true);
    expect(isMacPlatform('win32')).toBe(false);
    expect(isWindowsPlatform('win32')).toBe(true);
    expect(isWindowsPlatform('darwin')).toBe(false);

    expect(getDefaultGlobalShortcut('darwin')).toBe('Alt+Space');
    expect(getDefaultGlobalShortcut('win32')).toBe('Alt+Shift+Space');

    const macLabels = getPlatformShortcutLabels('darwin');
    expect(macLabels.search).toBe('⌘K');
    expect(macLabels.settings).toBe('⌘,');
    expect(macLabels.lock).toBe('⌘⇧L');
    expect(macLabels.globalToggle).toBe('⌥ Space');

    const winLabels = getPlatformShortcutLabels('win32');
    expect(winLabels.search).toBe('Ctrl+K');
    expect(winLabels.settings).toBe('Ctrl+,');
    expect(winLabels.lock).toBe('Ctrl+Shift+L');
    expect(winLabels.globalToggle).toBe('Alt+Shift+Space');
    expect(winLabels.undo).toBe('Ctrl+Z');
    expect(winLabels.redo).toBe('Ctrl+Y');
    expect(winLabels.clearFormat).toBe('Ctrl+\\');

    expect(formatAcceleratorForDisplay('Alt+Space', 'darwin')).toEqual({
      short: '⌥ Space',
      verbose: 'Option + Space',
    });
    expect(formatAcceleratorForDisplay('Alt+Shift+Space', 'win32')).toEqual({
      short: 'Alt+Shift+Space',
      verbose: 'Alt + Shift + Space',
    });
  });

  it('uses Windows-safe defaults and passcode-only lock on win32', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-win-prefs-'));
    tempDirs.push(tmp);
    const prefsFile = path.join(tmp, 'preferences.json');

    const service = new PrivacyAndPrefsService(prefsFile, undefined, 'win32');
    const prefs = service.getPreferences();
    expect(prefs.globalShortcut).toBe('Alt+Shift+Space');
    expect(prefs.touchIdEnabled).toBe(false);

    const status = service.getLockStatus();
    expect(status.touchIdAvailable).toBe(false);
    expect(status.systemAuthAvailable).toBe(false);

    service.enableLock('winpass123');
    service.lockNow();
    expect(service.isLocked()).toBe(true);
    service.unlockWithPassword('winpass123');
    expect(service.isLocked()).toBe(false);

    const { preferences: afterReset } = service.resetToDefaults();
    expect(afterReset.globalShortcut).toBe('Alt+Shift+Space');
    expect(afterReset.touchIdEnabled).toBe(false);
  });

  it('normalizes Windows backslash attachment paths when importing and exporting .airnote archives', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-win-bak-'));
    tempDirs.push(tmp);

    const dbPath = path.join(tmp, 'airnote.db');
    const uploadsDir = path.join(tmp, 'uploads');
    const backupsDir = path.join(tmp, 'backups');
    const db = initDatabase(dbPath, uploadsDir, 'en');
    const scoped = createScopedDb(db, LOCAL_USER_ID);
    const attService = new AttachmentService(db, uploadsDir, LOCAL_USER_ID);
    const bakService = new BackupService(db, tmp, dbPath, uploadsDir, backupsDir);

    const { notebook, defaultSection } = scoped.createNotebook({ name: 'CrossOS' });
    const page = scoped.createPage(defaultSection!.id, {
      title: 'Windows Note',
      contentText: 'Portable attachment test',
    })!;

    // Upload stores POSIX forward-slash relative path
    const uploaded = attService.upload(page.id, {
      filename: 'diagram.png',
      mimeType: 'image/png',
      data: new Uint8Array([10, 20, 30, 40]),
    });
    const row = db
      .prepare('SELECT storage_path FROM attachments WHERE id = ?')
      .get(uploaded.id) as { storage_path: string };
    expect(row.storage_path).toContain('/');
    expect(row.storage_path).not.toContain('\\');

    // Simulate an archive created on Windows with backslash storage_path
    const payloadBytes = Buffer.from([7, 8, 9, 10]);
    const winArchive = encodeAirNoteArchive({
      format: 'airnote-archive',
      version: 1,
      exportedAt: Date.now(),
      tables: {
        users: [],
        recovery_codes: [],
        notebooks: [
          {
            id: notebook.id,
            user_id: LOCAL_USER_ID,
            name: notebook.name,
            icon: notebook.icon,
            color: notebook.color,
            sort_order: notebook.sortOrder,
            created_at: notebook.createdAt,
            updated_at: notebook.updatedAt,
          },
        ],
        sections: [
          {
            id: defaultSection!.id,
            user_id: LOCAL_USER_ID,
            notebook_id: notebook.id,
            name: defaultSection!.name,
            color: defaultSection!.color,
            sort_order: defaultSection!.sortOrder,
            created_at: defaultSection!.createdAt,
            updated_at: defaultSection!.updatedAt,
          },
        ],
        pages: [
          {
            id: page.id,
            user_id: LOCAL_USER_ID,
            section_id: defaultSection!.id,
            parent_page_id: null,
            title: page.title,
            content_json: page.contentJson,
            content_text: page.contentText,
            encryption_ver: 0,
            is_pinned: 0,
            is_deleted: 0,
            sort_order: 0,
            created_at: page.createdAt,
            updated_at: page.updatedAt,
          },
        ],
        attachments: [
          {
            id: 'win-att-1',
            user_id: LOCAL_USER_ID,
            page_id: page.id,
            filename: 'win-shot.png',
            mime_type: 'image/png',
            size_bytes: payloadBytes.byteLength,
            storage_path: 'local\\win-att-1.png',
            created_at: Date.now(),
          },
        ],
        audit_logs: [],
      },
      files: [
        {
          storagePath: 'local\\win-att-1.png',
          dataBase64: payloadBytes.toString('base64'),
        },
      ],
    });

    const imported = bakService.importArchiveBuffer(winArchive, 'overwrite');
    expect(imported.stats.attachments).toBe(1);

    const restoredFile = attService.readFile('win-att-1');
    expect(restoredFile).not.toBeNull();
    expect(restoredFile?.bytes).toEqual(payloadBytes);
    expect(restoredFile?.row.storage_path).toBe('local/win-att-1.png');

    db.close();
  });

  it('builds localized native context menus for editable text, read-only selections, and links', () => {
    const actions = {
      onPastePlain: () => {},
      onReplaceMisspelling: () => {},
      onOpenLink: () => {},
      onCopyLink: () => {},
    };
    const allFlags = {
      canUndo: true,
      canRedo: false,
      canCut: true,
      canCopy: true,
      canPaste: true,
      canDelete: true,
      canSelectAll: true,
      canEditRichly: true,
    };

    setMainLocale('zh-CN');

    // Editable selection on Windows shows full editing menu with Windows-idiomatic "复制"
    const editableWin = buildContextMenuTemplate(
      {
        isEditable: true,
        selectionText: '测试文本',
        linkURL: '',
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: allFlags,
      },
      actions,
      { platform: 'win32' },
    );
    const winLabels = editableWin.filter((i) => i.label).map((i) => i.label);
    expect(winLabels).toEqual(['撤销', '重做', '剪切', '复制', '粘贴', '粘贴并匹配样式', '删除', '全选']);

    // Read-only selection with external link shows link actions + Copy + Select All
    const readonlyWithLink = buildContextMenuTemplate(
      {
        isEditable: false,
        selectionText: 'AirNote',
        linkURL: 'https://airnote.uk',
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: { ...allFlags, canCut: false, canPaste: false, canDelete: false },
      },
      actions,
      { platform: 'win32' },
    );
    expect(readonlyWithLink.filter((i) => i.label).map((i) => i.label)).toEqual([
      '在浏览器中打开链接',
      '复制链接地址',
      '复制',
      '全选',
    ]);

    // Empty non-editable click produces no menu
    const emptyClick = buildContextMenuTemplate(
      {
        isEditable: false,
        selectionText: '',
        linkURL: '',
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: allFlags,
      },
      actions,
      { platform: 'win32' },
    );
    expect(emptyClick).toEqual([]);

    // English locale parity check
    setMainLocale('en');
    const editableEn = buildContextMenuTemplate(
      {
        isEditable: true,
        selectionText: 'Hello',
        linkURL: '',
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: allFlags,
      },
      actions,
      { platform: 'win32' },
    );
    expect(editableEn.filter((i) => i.label).map((i) => i.label)).toEqual([
      'Undo',
      'Redo',
      'Cut',
      'Copy',
      'Paste',
      'Paste and Match Style',
      'Delete',
      'Select All',
    ]);

    setMainLocale('zh-CN');
  });
});
