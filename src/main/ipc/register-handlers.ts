import fs from 'node:fs';
import path from 'node:path';
import {
  type BrowserWindow,
  app,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
} from 'electron';
import {
  CLEAR_ALL_DATA_CONFIRM_PHRASE,
  LOCAL_USER_ID,
  type ClearAllLocalDataResult,
  type DesktopAppInfo,
  type DesktopPreferences,
} from '../../shared/types.js';
import {
  createNotebookSchema,
  createPageSchema,
  createSectionSchema,
  reorderIdsSchema,
  updateNotebookSchema,
  updatePageSchema,
  updateSectionSchema,
} from '../../shared/validators.js';
import type { ScopedDatabase } from '../db/scoped.js';
import { type AttachmentService, ServiceError } from '../services/attachment-service.js';
import { isPasswordProtectedArchive } from '../services/backup-archive.js';
import type { BackupService } from '../services/backup-service.js';
import type { PrivacyAndPrefsService } from '../services/privacy-service.js';
import type { SqliteFts5SearchService } from '../services/search-service.js';

export interface IpcContext {
  scopedDb: ScopedDatabase;
  searchService: SqliteFts5SearchService;
  attachmentService: AttachmentService;
  privacyService: PrivacyAndPrefsService;
  backupService: BackupService;
  dataDir: string;
  getMainWindow: () => BrowserWindow | null;
  onPreferencesApplied: (prefs: DesktopPreferences) => void;
  onLockStateChanged: (locked: boolean) => void;
}

type IpcEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { status: number; code: string; message: string; details?: unknown } };

function wrapHandler<TArgs extends unknown[], TResult>(
  channel: string,
  fn: (...args: TArgs) => Promise<TResult> | TResult,
  options?: { allowWhenLocked?: boolean; isLocked: () => boolean },
): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]): Promise<IpcEnvelope<TResult>> => {
    try {
      if (!options?.allowWhenLocked && options?.isLocked()) {
        throw new ServiceError(423, 'APP_LOCKED', '应用已锁定，请先解锁');
      }
      const data = await fn(...(args as TArgs));
      return { ok: true, data };
    } catch (err) {
      if (err instanceof ServiceError) {
        return {
          ok: false,
          error: { status: err.status, code: err.code, message: err.message },
        };
      }
      const message = err instanceof Error ? err.message : '内部处理失败';
      return {
        ok: false,
        error: { status: 500, code: 'INTERNAL_ERROR', message },
      };
    }
  });
}

function parseOrThrow<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || '参数校验失败');
  }
  return parsed.data;
}

export function registerIpcHandlers(ctx: IpcContext): void {
  const isLocked = () => ctx.privacyService.isLocked();
  const guard = { isLocked };
  const open = { allowWhenLocked: true, isLocked };

  // ==================== Notebooks ====================
  wrapHandler('notes:listNotebooks', () => ({ notebooks: ctx.scopedDb.listNotebooks() }), guard);

  wrapHandler(
    'notes:createNotebook',
    (input: unknown) => {
      const data = parseOrThrow(createNotebookSchema, input);
      return ctx.scopedDb.createNotebook(data);
    },
    guard,
  );

  wrapHandler(
    'notes:updateNotebook',
    (id: string, patch: unknown) => {
      const data = parseOrThrow(updateNotebookSchema, patch);
      const notebook = ctx.scopedDb.updateNotebook(id, data);
      if (!notebook) throw new ServiceError(404, 'NOT_FOUND', '笔记本不存在');
      return { notebook };
    },
    guard,
  );

  wrapHandler(
    'notes:reorderNotebooks',
    (orderedIds: string[]) => {
      const { orderedIds: validIds } = parseOrThrow(reorderIdsSchema, { orderedIds });
      ctx.scopedDb.reorderNotebooks(validIds);
      return { ok: true as const, notebooks: ctx.scopedDb.listNotebooks() };
    },
    guard,
  );

  wrapHandler(
    'notes:deleteNotebook',
    (id: string) => {
      const ok = ctx.scopedDb.deleteNotebook(id);
      if (!ok) throw new ServiceError(404, 'NOT_FOUND', '笔记本不存在');
      return { ok: true as const };
    },
    guard,
  );

  // ==================== Sections ====================
  wrapHandler('notes:listAllSections', () => ({ sections: ctx.scopedDb.listAllSections() }), guard);

  wrapHandler(
    'notes:listSections',
    (notebookId: string) => {
      const sections = ctx.scopedDb.listSections(notebookId);
      if (!sections) throw new ServiceError(404, 'NOT_FOUND', '笔记本不存在');
      return { sections };
    },
    guard,
  );

  wrapHandler(
    'notes:createSection',
    (notebookId: string, input: unknown) => {
      const data = parseOrThrow(createSectionSchema, input);
      const section = ctx.scopedDb.createSection(notebookId, data);
      if (!section) throw new ServiceError(404, 'NOT_FOUND', '目标笔记本不存在');
      return { section };
    },
    guard,
  );

  wrapHandler(
    'notes:updateSection',
    (id: string, patch: unknown) => {
      const data = parseOrThrow(updateSectionSchema, patch);
      const section = ctx.scopedDb.updateSection(id, data);
      if (!section) throw new ServiceError(404, 'NOT_FOUND', '分区或目标笔记本不存在');
      return { section };
    },
    guard,
  );

  wrapHandler(
    'notes:reorderSections',
    (notebookId: string, orderedIds: string[]) => {
      const { orderedIds: validIds } = parseOrThrow(reorderIdsSchema, { orderedIds });
      const ok = ctx.scopedDb.reorderSections(notebookId, validIds);
      if (!ok) throw new ServiceError(404, 'NOT_FOUND', '笔记本不存在');
      return { ok: true as const, sections: ctx.scopedDb.listSections(notebookId) ?? [] };
    },
    guard,
  );

  wrapHandler(
    'notes:deleteSection',
    (id: string) => {
      const ok = ctx.scopedDb.deleteSection(id);
      if (!ok) throw new ServiceError(404, 'NOT_FOUND', '分区不存在');
      return { ok: true as const };
    },
    guard,
  );

  // ==================== Pages ====================
  wrapHandler(
    'notes:listPages',
    (sectionId: string) => {
      const pages = ctx.scopedDb.listPages(sectionId);
      if (!pages) throw new ServiceError(404, 'NOT_FOUND', '分区不存在');
      return { pages };
    },
    guard,
  );

  wrapHandler(
    'notes:createPage',
    (sectionId: string, input: unknown = {}) => {
      const data = parseOrThrow(createPageSchema, input);
      const page = ctx.scopedDb.createPage(sectionId, data);
      if (!page) throw new ServiceError(404, 'NOT_FOUND', '目标分区或父页面不存在');
      return { page };
    },
    guard,
  );

  wrapHandler(
    'notes:reorderPages',
    (sectionId: string, orderedIds: string[]) => {
      const { orderedIds: validIds } = parseOrThrow(reorderIdsSchema, { orderedIds });
      const ok = ctx.scopedDb.reorderPages(sectionId, validIds);
      if (!ok) throw new ServiceError(404, 'NOT_FOUND', '分区不存在');
      return { ok: true as const, pages: ctx.scopedDb.listPages(sectionId) ?? [] };
    },
    guard,
  );

  wrapHandler(
    'notes:getPage',
    (pageId: string) => {
      const page = ctx.scopedDb.getPage(pageId);
      if (!page) throw new ServiceError(404, 'NOT_FOUND', '页面不存在');
      return { page };
    },
    guard,
  );

  wrapHandler(
    'notes:updatePage',
    (pageId: string, patch: unknown) => {
      const data = parseOrThrow(updatePageSchema, patch);
      const page = ctx.scopedDb.updatePage(pageId, data);
      if (!page) throw new ServiceError(404, 'NOT_FOUND', '页面或目标分区不存在');
      return { page };
    },
    guard,
  );

  wrapHandler(
    'notes:deletePage',
    (pageId: string, permanent = false) => {
      const ok = ctx.scopedDb.deletePage(pageId, Boolean(permanent));
      if (!ok) throw new ServiceError(404, 'NOT_FOUND', '页面不存在');
      return { ok: true as const, permanent: Boolean(permanent) };
    },
    guard,
  );

  wrapHandler('notes:listPinnedPages', () => ({ pages: ctx.scopedDb.listPinnedPages() }), guard);
  wrapHandler('notes:listTrashPages', () => ({ pages: ctx.scopedDb.listTrashPages() }), guard);
  wrapHandler(
    'notes:emptyTrash',
    () => ({ ok: true as const, deletedCount: ctx.scopedDb.emptyTrash() }),
    guard,
  );
  wrapHandler(
    'notes:quickSearch',
    (q: string) => ({ pages: ctx.scopedDb.searchPagesQuick(q || '') }),
    guard,
  );

  // ==================== FTS5 Search ====================
  wrapHandler(
    'search:query',
    (q: string, limit?: number) => ({
      results: ctx.searchService.search(LOCAL_USER_ID, q || '', limit ?? 30),
    }),
    guard,
  );

  // ==================== Attachments ====================
  wrapHandler(
    'attachments:list',
    (pageId: string) => ({ attachments: ctx.attachmentService.listByPage(pageId) }),
    guard,
  );

  wrapHandler(
    'attachments:upload',
    (pageId: string, payload: { filename: string; mimeType: string; bytes: Uint8Array }) => ({
      attachment: ctx.attachmentService.upload(pageId, {
        filename: payload.filename,
        mimeType: payload.mimeType,
        data: payload.bytes,
      }),
    }),
    guard,
  );

  wrapHandler(
    'attachments:remove',
    (attachmentId: string) => {
      const ok = ctx.attachmentService.remove(attachmentId);
      if (!ok) throw new ServiceError(404, 'NOT_FOUND', '附件不存在');
      return { ok: true as const };
    },
    guard,
  );

  wrapHandler(
    'attachments:saveAs',
    async (attachmentId: string) => {
      const file = ctx.attachmentService.readFile(attachmentId);
      if (!file) throw new ServiceError(404, 'NOT_FOUND', '附件不存在');
      const win = ctx.getMainWindow();
      const saveResult = win
        ? await dialog.showSaveDialog(win, { defaultPath: file.row.filename })
        : await dialog.showSaveDialog({ defaultPath: file.row.filename });
      if (saveResult.canceled || !saveResult.filePath) {
        return { saved: false };
      }
      fs.writeFileSync(saveResult.filePath, file.bytes);
      return { saved: true, filePath: saveResult.filePath };
    },
    guard,
  );

  // ==================== Privacy & App Lock ====================
  wrapHandler('privacy:getStatus', () => ctx.privacyService.getLockStatus(), open);

  wrapHandler(
    'privacy:enableLock',
    (password: string, touchIdEnabled?: boolean) => {
      const status = ctx.privacyService.enableLock(password, touchIdEnabled);
      ctx.onPreferencesApplied(ctx.privacyService.getPreferences());
      return status;
    },
    guard,
  );

  wrapHandler(
    'privacy:changePassword',
    (currentPassword: string, newPassword: string) =>
      ctx.privacyService.changeLockPassword(currentPassword, newPassword),
    guard,
  );

  wrapHandler(
    'privacy:disableLock',
    (currentPassword: string) => {
      const status = ctx.privacyService.disableLock(currentPassword);
      ctx.onPreferencesApplied(ctx.privacyService.getPreferences());
      return status;
    },
    guard,
  );

  wrapHandler(
    'privacy:lockNow',
    () => {
      const status = ctx.privacyService.lockNow();
      ctx.onLockStateChanged(status.locked);
      return status;
    },
    open,
  );

  wrapHandler(
    'privacy:unlockWithPassword',
    (password: string) => {
      const status = ctx.privacyService.unlockWithPassword(password);
      ctx.onLockStateChanged(status.locked);
      return status;
    },
    open,
  );

  wrapHandler(
    'privacy:unlockWithTouchId',
    async () => {
      const status = await ctx.privacyService.unlockWithTouchId();
      ctx.onLockStateChanged(status.locked);
      return status;
    },
    open,
  );

  wrapHandler(
    'privacy:resetPasswordWithSystemAuth',
    async (newPassword: string) => {
      const status = await ctx.privacyService.resetLockPasswordWithSystemAuth(newPassword);
      ctx.onPreferencesApplied(ctx.privacyService.getPreferences());
      ctx.onLockStateChanged(status.locked);
      return status;
    },
    open,
  );

  wrapHandler(
    'privacy:disableLockWithSystemAuth',
    async () => {
      const status = await ctx.privacyService.disableLockWithSystemAuth();
      ctx.onPreferencesApplied(ctx.privacyService.getPreferences());
      ctx.onLockStateChanged(status.locked);
      return status;
    },
    open,
  );

  // ==================== Backup & Native Export ====================
  wrapHandler('backup:getInfo', () => ctx.backupService.getStorageInfo(), guard);

  wrapHandler(
    'backup:createSnapshot',
    () => ({ snapshot: ctx.backupService.createSnapshot('manual') }),
    guard,
  );

  wrapHandler(
    'backup:exportArchive',
    async (password?: string) => {
      const win = ctx.getMainWindow();
      const stamp = new Date().toISOString().slice(0, 10);
      const defaultPath = `airnote-backup-${stamp}.airnote`;
      const saveResult = win
        ? await dialog.showSaveDialog(win, {
            title: '导出 AirNote 备份包',
            defaultPath,
            filters: [{ name: 'AirNote Backup', extensions: ['airnote'] }],
          })
        : await dialog.showSaveDialog({
            title: '导出 AirNote 备份包',
            defaultPath,
            filters: [{ name: 'AirNote Backup', extensions: ['airnote'] }],
          });
      if (saveResult.canceled || !saveResult.filePath) {
        return { exported: false };
      }
      const buffer = ctx.backupService.exportArchiveBuffer(password?.trim() || undefined);
      fs.writeFileSync(saveResult.filePath, buffer, { mode: 0o600 });
      return { exported: true, filePath: saveResult.filePath, sizeBytes: buffer.byteLength };
    },
    guard,
  );

  wrapHandler(
    'backup:pickArchiveFile',
    async () => {
      const win = ctx.getMainWindow();
      const pick = win
        ? await dialog.showOpenDialog(win, {
            title: '选择 AirNote 备份文件',
            properties: ['openFile'],
            filters: [{ name: 'AirNote Backup', extensions: ['airnote'] }],
          })
        : await dialog.showOpenDialog({
            title: '选择 AirNote 备份文件',
            properties: ['openFile'],
            filters: [{ name: 'AirNote Backup', extensions: ['airnote'] }],
          });
      if (pick.canceled || pick.filePaths.length === 0) {
        return { selected: false };
      }
      const filePath = pick.filePaths[0];
      const header = fs.readFileSync(filePath).subarray(0, 16);
      return {
        selected: true,
        filePath,
        filename: path.basename(filePath),
        passwordProtected: isPasswordProtectedArchive(header),
      };
    },
    guard,
  );

  wrapHandler(
    'backup:importArchive',
    (filePath: string, mode: 'merge' | 'overwrite', password?: string) => {
      if (!filePath || !fs.existsSync(filePath)) {
        throw new ServiceError(400, 'FILE_NOT_FOUND', '所选备份文件不存在');
      }
      const buffer = fs.readFileSync(filePath);
      return ctx.backupService.importArchiveBuffer(buffer, mode, password?.trim() || undefined);
    },
    guard,
  );

  wrapHandler(
    'backup:openDataDir',
    async () => {
      await shell.openPath(ctx.dataDir);
      return { ok: true as const };
    },
    guard,
  );

  wrapHandler(
    'backup:clearAllData',
    (confirmPhrase: string, lockPassword?: string): ClearAllLocalDataResult => {
      if (typeof confirmPhrase !== 'string' || confirmPhrase.trim() !== CLEAR_ALL_DATA_CONFIRM_PHRASE) {
        throw new ServiceError(
          400,
          'INVALID_CONFIRMATION',
          `请输入“${CLEAR_ALL_DATA_CONFIRM_PHRASE}”以确认此危险操作`,
        );
      }
      ctx.privacyService.verifyCurrentPassword(lockPassword);
      ctx.backupService.clearAllLocalData();
      const { preferences, lockStatus } = ctx.privacyService.resetToDefaults();
      ctx.onPreferencesApplied(preferences);
      ctx.onLockStateChanged(lockStatus.locked);
      return {
        ok: true,
        preferences,
        lockStatus,
      };
    },
    guard,
  );

  wrapHandler(
    'backup:exportMarkdown',
    async (defaultFilename: string, markdownContent: string) => {
      const win = ctx.getMainWindow();
      const saveResult = win
        ? await dialog.showSaveDialog(win, {
            title: '导出为 Markdown',
            defaultPath: defaultFilename.endsWith('.md') ? defaultFilename : `${defaultFilename}.md`,
            filters: [{ name: 'Markdown', extensions: ['md'] }],
          })
        : await dialog.showSaveDialog({
            title: '导出为 Markdown',
            defaultPath: defaultFilename.endsWith('.md') ? defaultFilename : `${defaultFilename}.md`,
          });
      if (saveResult.canceled || !saveResult.filePath) {
        return { exported: false };
      }
      fs.writeFileSync(saveResult.filePath, markdownContent, 'utf8');
      return { exported: true, filePath: saveResult.filePath };
    },
    guard,
  );

  wrapHandler(
    'backup:exportPdf',
    async (defaultFilename: string) => {
      const win = ctx.getMainWindow();
      if (!win) throw new ServiceError(500, 'NO_WINDOW', '窗口未就绪');
      const saveResult = await dialog.showSaveDialog(win, {
        title: '导出为 PDF',
        defaultPath: defaultFilename.endsWith('.pdf') ? defaultFilename : `${defaultFilename}.pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (saveResult.canceled || !saveResult.filePath) {
        return { exported: false };
      }
      const pdfBytes = await win.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
      });
      fs.writeFileSync(saveResult.filePath, pdfBytes);
      return { exported: true, filePath: saveResult.filePath };
    },
    guard,
  );

  // ==================== System & Preferences ====================
  wrapHandler(
    'system:getAppInfo',
    (): DesktopAppInfo => ({
      version: app.getVersion(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      dataDir: ctx.dataDir,
      resolvedTheme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
    }),
    open,
  );

  wrapHandler('system:getPreferences', () => ctx.privacyService.getPreferences(), open);

  wrapHandler(
    'system:updatePreferences',
    (patch: Partial<DesktopPreferences>) => {
      const updated = ctx.privacyService.updatePreferences(patch);
      ctx.onPreferencesApplied(updated);
      return updated;
    },
    open,
  );

  wrapHandler(
    'system:openExternal',
    async (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl);
        if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
          await shell.openExternal(parsed.toString());
          return { ok: true as const };
        }
      } catch {
        // Invalid URL ignored
      }
      throw new ServiceError(400, 'INVALID_URL', '不支持打开该链接协议');
    },
    open,
  );

  wrapHandler(
    'edit:paste-plain',
    () => {
      const win = ctx.getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.pasteAndMatchStyle();
      }
      return { ok: true as const };
    },
    open,
  );
}
