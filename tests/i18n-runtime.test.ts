import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLEAR_ALL_DATA_CONFIRM_PHRASES,
  isDesktopLocalePreference,
  normalizeLocale,
  resolveDesktopLocale,
} from '../src/shared/locales.js';
import { LOCAL_USER_ID } from '../src/shared/types.js';
import { initDatabase } from '../src/main/db/client.js';
import { createScopedDb } from '../src/main/db/scoped.js';
import { getMainLocale, setMainLocale, tMain } from '../src/main/i18n/index.js';
import { BackupService } from '../src/main/services/backup-service.js';
import { PrivacyAndPrefsService } from '../src/main/services/privacy-service.js';
import { SqliteFts5SearchService } from '../src/main/services/search-service.js';
import { ApiError } from '../src/renderer/api/client.js';
import i18n, { i18nReady, syncDesktopLocale } from '../src/renderer/i18n/index.js';
import { getErrorMessage } from '../src/renderer/i18n/errors.js';
import {
  createDraftDrainController,
  createSerializedPreferenceController,
} from '../src/renderer/utils/asyncGuards.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Desktop i18n runtime behavior', () => {
  it('normalizes and resolves desktop locale preferences', () => {
    expect(normalizeLocale('zh-CN')).toBe('zh-CN');
    expect(normalizeLocale('zh_Hans_CN')).toBe('zh-CN');
    expect(normalizeLocale('en-GB')).toBe('en');
    expect(normalizeLocale('fr-FR')).toBeNull();

    expect(isDesktopLocalePreference('system')).toBe(true);
    expect(isDesktopLocalePreference('zh-CN')).toBe(true);
    expect(isDesktopLocalePreference('en')).toBe(true);
    expect(isDesktopLocalePreference('fr')).toBe(false);

    expect(resolveDesktopLocale('system', ['en-US'])).toBe('en');
    expect(resolveDesktopLocale('system', ['zh-Hans-CN'])).toBe('zh-CN');
    expect(resolveDesktopLocale('system', ['ja-JP'])).toBe('en');
    expect(resolveDesktopLocale('en', ['zh-CN'])).toBe('en');
    expect(resolveDesktopLocale('zh-CN', ['en-US'])).toBe('zh-CN');
  });

  it('translates main process strings in zh-CN and en', () => {
    setMainLocale('zh-CN');
    expect(getMainLocale()).toBe('zh-CN');
    expect(tMain('menu.preferences')).toBe('偏好设置...');

    setMainLocale('en');
    expect(getMainLocale()).toBe('en');
    expect(tMain('menu.preferences')).toBe('Settings…');
    expect(tMain('tray.showApp')).toBe('Show AirNote Personal');
    expect(tMain('dialog.exportPdfTitle')).toBe('Export as PDF');

    setMainLocale('zh-CN');
  });

  it('translates structured IPC errors on renderer in zh-CN and en', async () => {
    await i18nReady;
    await syncDesktopLocale('en');

    const phraseErr = new ApiError(400, 'INVALID_CONFIRMATION', 'Confirmation phrase mismatch', {
      reason: 'confirm_phrase_mismatch',
      params: { phrase: CLEAR_ALL_DATA_CONFIRM_PHRASES.en },
    });
    expect(getErrorMessage(phraseErr, 'errors:unknown', 'en')).toContain(
      CLEAR_ALL_DATA_CONFIRM_PHRASES.en,
    );

    const archiveErr = new ApiError(400, 'INVALID_ARCHIVE', 'Bad password', {
      reason: 'wrong_password_or_tampered',
    });
    expect(getErrorMessage(archiveErr, 'errors:unknown', 'en')).toBe(
      'Incorrect backup password or file has been tampered with.',
    );

    const validationErr = new ApiError(400, 'VALIDATION_ERROR', 'Validation failed', {
      issues: [{ key: 'validation.notebookNameMax' }],
    });
    expect(getErrorMessage(validationErr, 'errors:unknown', 'en')).toBe(
      'Notebook name cannot exceed 80 characters.',
    );

    await syncDesktopLocale('zh-CN');
    expect(getErrorMessage(archiveErr, 'errors:unknown', 'zh-CN')).toBe(
      '备份密码不正确或文件已被篡改',
    );
  });

  it('defaults legacy preferences.json without locale to system and preserves locale on reset', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-prefs-i18n-'));
    tempDirs.push(tmp);
    const prefsFile = path.join(tmp, 'preferences.json');

    // Simulate legacy preferences.json written before locale support existed
    fs.writeFileSync(
      prefsFile,
      JSON.stringify({ theme: 'dark', softGlow: true, trayEnabled: false }),
      'utf8',
    );

    const privacy = new PrivacyAndPrefsService(prefsFile);
    expect(privacy.getPreferences().locale).toBe('system');
    expect(privacy.getPreferences().theme).toBe('dark');

    privacy.updatePreferences({ locale: 'en' });
    expect(privacy.getPreferences().locale).toBe('en');

    // Wipe reset preserves user locale preference
    const { preferences: afterReset } = privacy.resetToDefaults({ preserveLocale: true });
    expect(afterReset.locale).toBe('en');
    expect(afterReset.theme).toBe('system');
    expect(afterReset.softGlow).toBe(false);
  });

  it('seeds English welcome workspace on initial init and on clearAllLocalData(en)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-seed-i18n-'));
    tempDirs.push(tmp);

    const dbPath = path.join(tmp, 'airnote.db');
    const uploads = path.join(tmp, 'uploads');
    const backups = path.join(tmp, 'backups');

    const db = initDatabase(dbPath, uploads, 'en');
    const scoped = createScopedDb(db, LOCAL_USER_ID);

    const notebooks = scoped.listNotebooks();
    expect(notebooks).toHaveLength(1);
    expect(notebooks[0]!.name).toBe('My Notebook');

    const sections = scoped.listSections(notebooks[0]!.id);
    expect(sections[0]!.name).toBe('Getting Started');

    const pages = scoped.listPages(sections[0]!.id);
    expect(pages[0]!.title).toBe('Welcome to AirNote Personal');

    // Add extra notebook, then wipe and re-seed in English
    scoped.createNotebook({ name: 'Temporary Notebook', defaultSectionName: 'Default section' });
    expect(scoped.listNotebooks()).toHaveLength(2);

    const backup = new BackupService(db, tmp, dbPath, uploads, backups);
    backup.clearAllLocalData('en');

    const afterNotebooks = scoped.listNotebooks();
    expect(afterNotebooks).toHaveLength(1);
    expect(afterNotebooks[0]!.name).toBe('My Notebook');
    const afterSections = scoped.listSections(afterNotebooks[0]!.id);
    expect(afterSections[0]!.name).toBe('Getting Started');
    const afterPages = scoped.listPages(afterSections[0]!.id);
    expect(afterPages[0]!.title).toBe('Welcome to AirNote Personal');

    // Full-text search hits all sections of the English welcome note including tasks and callout (P3-1)
    const search = new SqliteFts5SearchService(db);
    expect(search.search(LOCAL_USER_ID, 'Touch ID').length).toBeGreaterThan(0);
    expect(search.search(LOCAL_USER_ID, 'backup').length).toBeGreaterThan(0);
    expect(search.search(LOCAL_USER_ID, 'encrypted').length).toBeGreaterThan(0);

    // Wipe and re-seed in zh-CN, verifying FTS coverage for Chinese tasks too
    backup.clearAllLocalData('zh-CN');
    expect(search.search(LOCAL_USER_ID, '防窥').length).toBeGreaterThan(0);
    expect(search.search(LOCAL_USER_ID, 'Touch ID').length).toBeGreaterThan(0);

    db.close();
  });

  it('serializes rapid desktop locale switches so the last selection wins and preserves slash aliases', async () => {
    await i18nReady;
    const p1 = syncDesktopLocale('en');
    const p2 = syncDesktopLocale('zh-CN');
    const [, finalLocale] = await Promise.all([p1, p2]);
    expect(finalLocale).toBe('zh-CN');
    expect(i18n.language).toBe('zh-CN');

    // Slash command Chinese aliases (P3-2)
    expect(String(i18n.t('editor:slashKeywords.callout', { lng: 'zh-CN' }))).toContain('卡片');
    expect(String(i18n.t('editor:slashKeywords.clearFormat', { lng: 'zh-CN' }))).toContain('纯文本');

    // Target-locale toast resolution (P3-5)
    expect(String(i18n.t('settings:appearance.languageSaved', { lng: 'en' }))).toBe(
      '✦ Interface language updated',
    );
  });

  it('waits for ALL queued edits before relaunch and blocks relaunch/switch on save failure (R2, R5)', async () => {
    type Draft = { pageId: string; title: string };
    const drain = createDraftDrainController<Draft>();
    const order: string[] = [];

    let releaseV1!: () => void;
    let releaseV2!: () => void;
    const v1Gate = new Promise<void>((r) => {
      releaseV1 = r;
    });
    const v2Gate = new Promise<void>((r) => {
      releaseV2 = r;
    });

    // 1. v1 auto-save starts (delayed), user edits v2 (201-char invalid title), clicks Restart
    drain.enqueue({ pageId: 'p1', title: 'v1' });
    const autoSave = drain.flush(async (draft) => {
      order.push(`save:${draft.title}:start`);
      if (draft.title === 'v1') {
        await v1Gate;
        order.push('save:v1:ok');
        return true;
      }
      await v2Gate;
      if (draft.title.length > 200) {
        order.push('save:v2:fail');
        return false;
      }
      order.push(`save:${draft.title}:ok`);
      return true;
    });

    await Promise.resolve();
    const invalidTitle = 'x'.repeat(201);
    drain.enqueue({ pageId: 'p1', title: invalidTitle });

    let relaunchCalls = 0;
    const relaunchAttempt = (async () => {
      const ok = await drain.flush(async () => true);
      if (ok) {
        relaunchCalls += 1;
        order.push('system:relaunch');
      }
      return ok;
    })();

    // Release v1; v2 starts, relaunch MUST NOT fire while v2 is pending
    releaseV1();
    await new Promise((r) => setTimeout(r, 10));
    expect(relaunchCalls).toBe(0);
    expect(order).toEqual(['save:v1:start', 'save:v1:ok', `save:${invalidTitle}:start`]);

    // Release v2 (fails validation); relaunch is blocked and draft is preserved (R2 + R5)
    releaseV2();
    const [autoOk, relaunchOk] = await Promise.all([autoSave, relaunchAttempt]);
    expect(autoOk).toBe(false);
    expect(relaunchOk).toBe(false);
    expect(relaunchCalls).toBe(0);
    expect(drain.getPending()).toEqual({ pageId: 'p1', title: invalidTitle });

    // Page switch check: failing flush refuses switch and preserves page A's draft (R5)
    const switchAllowed = await drain.flush(async (d) => d.title.length <= 200);
    expect(switchAllowed).toBe(false);
    expect(drain.getPending()?.pageId).toBe('p1');

    // Fix title and retry relaunch -> succeeds and relaunches exactly once
    drain.enqueue({ pageId: 'p1', title: 'valid-v2' });
    const finalOk = await drain.flush(async (d) => {
      order.push(`save:${d.title}:ok`);
      return true;
    });
    expect(finalOk).toBe(true);
    if (finalOk) {
      relaunchCalls += 1;
      order.push('system:relaunch');
    }
    expect(relaunchCalls).toBe(1);
    expect(order[order.length - 1]).toBe('system:relaunch');
  });

  it('does not ignore clicking back to original locale while slow IPC updatePreferences is in flight (R7)', async () => {
    const ctrl = createSerializedPreferenceController<'system' | 'zh-CN' | 'en'>('zh-CN');
    const ipcOrder: Array<'system' | 'zh-CN' | 'en'> = [];
    const committed: Array<'system' | 'zh-CN' | 'en'> = [];
    const optimistic: Array<'system' | 'zh-CN' | 'en'> = [];

    let releaseFirstIpc!: () => void;
    const firstIpcGate = new Promise<void>((r) => {
      releaseFirstIpc = r;
    });

    // User clicks English (slow IPC), then immediately clicks back to zh-CN before IPC #1 resolves
    const pEn = ctrl.update('en', {
      onOptimistic: (v) => optimistic.push(v),
      persist: async (v) => {
        await firstIpcGate;
        ipcOrder.push(v);
        return v;
      },
      onLatestCommitted: (v) => {
        committed.push(v);
      },
    });

    expect(ctrl.isInFlight()).toBe(true);
    expect(ctrl.getLatestDesired()).toBe('en');

    const pZh = ctrl.update('zh-CN', {
      onOptimistic: (v) => optimistic.push(v),
      persist: async (v) => {
        ipcOrder.push(v);
        return v;
      },
      onLatestCommitted: (v) => {
        committed.push(v);
      },
    });

    expect(ctrl.getLatestDesired()).toBe('zh-CN');
    releaseFirstIpc();

    const [rEn, rZh] = await Promise.all([pEn, pZh]);
    expect(rEn).toBe(false);
    expect(rZh).toBe(true);
    expect(optimistic).toEqual(['en', 'zh-CN']);
    expect(ipcOrder).toEqual(['en', 'zh-CN']);
    expect(committed).toEqual(['zh-CN']);
    expect(ctrl.isInFlight()).toBe(false);
  });

  it('preserves multi-page drafts without overwriting across page switches (F5)', async () => {
    type Draft = { pageId: string; title: string };
    const drain = createDraftDrainController<Draft>();

    // User types into page-A while switching to page-B, then edits page-B
    drain.enqueue({ pageId: 'page-A', title: 'A-edited' });
    expect(drain.hasPendingForOtherPage('page-B')).toBe(true);
    expect(drain.hasPendingForOtherPage('page-A')).toBe(false);

    drain.enqueue({ pageId: 'page-B', title: 'B-edited' });
    expect(drain.getAllPending()).toHaveLength(2);
    expect(drain.getPending('page-A')?.title).toBe('A-edited');
    expect(drain.getPending('page-B')?.title).toBe('B-edited');

    let releaseA!: () => void;
    const gateA = new Promise<void>((r) => {
      releaseA = r;
    });
    const saved: string[] = [];
    const flushPromise = drain.flush(async (draft) => {
      if (draft.pageId === 'page-A') {
        await gateA;
      }
      saved.push(`${draft.pageId}:${draft.title}`);
      return true;
    });
    await Promise.resolve();
    // In-flight page-A is still tracked by hasPendingForOtherPage('page-C')
    expect(drain.hasPending()).toBe(true);
    expect(drain.hasPendingForOtherPage('page-C')).toBe(true);
    releaseA();
    const ok = await flushPromise;
    expect(ok).toBe(true);
    expect(saved).toEqual(['page-A:A-edited', 'page-B:B-edited']);
    expect(drain.hasPending()).toBe(false);
  });

  it('rolls back Desktop locale UI to lastCommitted when first click succeeds and second click fails (F7)', async () => {
    const ctrl = createSerializedPreferenceController<'system' | 'zh-CN' | 'en'>('zh-CN');
    let mainProcessLocale: 'system' | 'zh-CN' | 'en' = 'zh-CN';
    let rendererLocale: 'system' | 'zh-CN' | 'en' = 'zh-CN';

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    // Click 1: zh-CN -> en (delayed, SUCCEEDS in main process)
    const p1 = ctrl.update('en', {
      onOptimistic: (v) => {
        rendererLocale = v;
      },
      persist: async (v) => {
        await firstGate;
        mainProcessLocale = v;
        return v;
      },
      onLatestCommitted: (v) => {
        rendererLocale = v;
      },
    });

    // Click 2: en -> zh-CN (queued behind Click 1, FAILS in main process)
    const p2 = ctrl.update('zh-CN', {
      onOptimistic: (v) => {
        rendererLocale = v;
      },
      persist: async () => {
        throw new Error('IPC_WRITE_FAILED');
      },
      onLatestCommitted: (v) => {
        rendererLocale = v;
      },
      onLatestRollback: async (committedLocale) => {
        rendererLocale = committedLocale;
      },
    });

    releaseFirst();
    const r1 = await p1;
    await expect(p2).rejects.toThrow('IPC_WRITE_FAILED');

    // Main process persisted 'en' -> renderer MUST roll back to 'en' (not stale 'zh-CN')
    expect(r1).toBe(false);
    expect(mainProcessLocale).toBe('en');
    expect(rendererLocale).toBe('en');
    expect(ctrl.getLastCommitted()).toBe('en');
    expect(ctrl.getLatestDesired()).toBe('en');

    // Clicking 'zh-CN' again works cleanly
    const r3 = await ctrl.update('zh-CN', {
      onOptimistic: (v) => {
        rendererLocale = v;
      },
      persist: async (v) => {
        mainProcessLocale = v;
        return v;
      },
      onLatestCommitted: (v) => {
        rendererLocale = v;
      },
    });
    expect(r3).toBe(true);
    expect(mainProcessLocale).toBe('zh-CN');
    expect(rendererLocale).toBe('zh-CN');
  });
});
