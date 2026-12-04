import { describe, expect, it } from 'vitest';
import { LOCAL_USER_ID } from '../src/shared/types.js';
import { initDatabase } from '../src/main/db/client.js';
import { createScopedDb } from '../src/main/db/scoped.js';
import { SqliteFts5SearchService } from '../src/main/services/search-service.js';

describe('Local SQLite DB & FTS5 Search', () => {
  it('initializes schema, seeds local user and welcome notebook', () => {
    const db = initDatabase(':memory:');
    const scoped = createScopedDb(db, LOCAL_USER_ID);

    const notebooks = scoped.listNotebooks();
    expect(notebooks.length).toBe(1);
    expect(notebooks[0].name).toBe('我的笔记本');

    const sections = scoped.listSections(notebooks[0].id);
    expect(sections?.length).toBe(1);

    const pages = scoped.listPages(sections![0].id);
    expect(pages?.length).toBe(1);
    expect(pages![0].title).toContain('欢迎使用 AirNote');
    db.close();
  });

  it('supports full notebook/section/page CRUD, sub-pages, trash, and CJK+EN FTS5 search', () => {
    const db = initDatabase(':memory:');
    const scoped = createScopedDb(db, LOCAL_USER_ID);
    const search = new SqliteFts5SearchService(db);

    const { notebook, defaultSection } = scoped.createNotebook({
      name: '研发手册',
      icon: '🚀',
      color: '#6366F1',
    });
    expect(defaultSection).toBeDefined();

    const parent = scoped.createPage(defaultSection!.id, {
      title: 'Electron 架构设计',
      contentText: '使用 node:sqlite WAL 模式和 FTS5 毫秒级检索。',
    });
    expect(parent).toBeDefined();

    const child = scoped.createPage(defaultSection!.id, {
      title: 'Touch ID 集成细节',
      parentPageId: parent!.id,
      contentText: 'macOS systemPreferences.promptTouchID 本地解锁体验。',
    });
    expect(child?.parentPageId).toBe(parent!.id);

    // English FTS5 search
    const enHits = search.search(LOCAL_USER_ID, 'promptTouchID');
    expect(enHits.some((r) => r.id === child!.id)).toBe(true);

    // Chinese substring search
    const zhHits = search.search(LOCAL_USER_ID, '毫秒级检索');
    expect(zhHits.some((r) => r.id === parent!.id)).toBe(true);

    // Soft delete removes from search and appears in trash
    expect(scoped.deletePage(parent!.id, false)).toBe(true);
    expect(scoped.listTrashPages().some((p) => p.id === parent!.id)).toBe(true);
    expect(search.search(LOCAL_USER_ID, '毫秒级检索').some((r) => r.id === parent!.id)).toBe(false);

    // Empty trash permanently removes deleted pages
    expect(scoped.emptyTrash()).toBe(1);
    expect(scoped.listTrashPages().length).toBe(0);
    db.close();
  });
});
