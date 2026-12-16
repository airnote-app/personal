import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_LOCALE, type Locale } from '../../shared/locales.js';
import { LOCAL_USER_ID } from '../../shared/types.js';
import { generateId } from '../services/crypto.js';

/**
 * 与 AirNote-Cloud 保持完全兼容的 SQLite 表结构（WAL + FTS5）。
 * 单机版固定使用 user_id = 'local'，确保未来可直接导入/导出互通。
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')) DEFAULT 'user',
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled')) DEFAULT 'active',
  totp_secret_enc TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_last_step INTEGER,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS notebooks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '📓',
  color TEXT NOT NULL DEFAULT '#6366F1',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6366F1',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  parent_page_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL DEFAULT '{"type":"doc","content":[]}',
  content_text TEXT NOT NULL DEFAULT '',
  encryption_ver INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
  page_id UNINDEXED,
  user_id UNINDEXED,
  title,
  content_text,
  tokenize = 'unicode61'
);

CREATE INDEX IF NOT EXISTS idx_notebooks_user ON notebooks(user_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_sections_user_nb ON sections(user_id, notebook_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_pages_user_sec ON pages(user_id, section_id, is_deleted, sort_order);
`;

function safeChmod(targetPath: string, mode: number): void {
  try {
    fs.chmodSync(targetPath, mode);
  } catch {
    // Ignore on platforms/filesystems that do not support POSIX chmod
  }
}

export function initDatabase(
  dbPath: string,
  uploadsDir?: string,
  locale: Locale = DEFAULT_LOCALE,
): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    safeChmod(dir, 0o700);
  }
  if (uploadsDir) {
    const resolvedUploads = path.resolve(uploadsDir);
    fs.mkdirSync(resolvedUploads, { recursive: true, mode: 0o700 });
    safeChmod(resolvedUploads, 0o700);
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);

  if (dbPath !== ':memory:' && fs.existsSync(dbPath)) {
    safeChmod(dbPath, 0o600);
  }

  ensureLocalUserAndSeed(db, locale);
  return db;
}

interface WelcomeSeedCopy {
  localDisplayName: string;
  notebookName: string;
  sectionName: string;
  pageTitle: string;
  heading: string;
  intro: string;
  callout: string;
  task1: string;
  task2: string;
  task3: string;
}

const WELCOME_SEED_COPY: Record<Locale, WelcomeSeedCopy> = {
  'zh-CN': {
    localDisplayName: '本地工作台',
    notebookName: '我的笔记本',
    sectionName: '快速上手',
    pageTitle: '欢迎使用 AirNote 桌面版',
    heading: '轻盈、私密、完全离线的本地记事本',
    intro: '所有笔记、图片附件与全文索引均保存在您的本机磁盘中，无需联网、无需登录即可秒开写作。',
    callout:
      '小技巧：输入 "/" 唤出斜杠命令菜单；按 ⌘K 毫秒级全文检索；按 ⌘⇧L 一键锁定应用（可在「设置 → 隐私与锁定」中开启 Touch ID 指纹解锁）。',
    task1: '三级结构：笔记本 → 分区 → 页面与子页面',
    task2: '在「设置 → 隐私与锁定」中开启 Touch ID 与窗口失焦防窥',
    task3: '随时在「设置 → 数据与备份」中导出加密 .airnote 备份包',
  },
  en: {
    localDisplayName: 'Local Workspace',
    notebookName: 'My Notebook',
    sectionName: 'Getting Started',
    pageTitle: 'Welcome to AirNote Personal',
    heading: 'Weightless, private, 100% offline desktop notes',
    intro:
      'All your notes, image attachments, and full-text search index live locally on your Mac — no internet or account required.',
    callout:
      'Tips: Type "/" for the slash block menu, press ⌘K for instant full-text search, and press ⌘⇧L to lock the app immediately (enable Touch ID in Settings → Privacy & Lock).',
    task1: 'Three-level hierarchy: Notebook → Section → Page & Subpage',
    task2: 'Enable Touch ID and Privacy blur in Settings → Privacy & Lock',
    task3: 'Export an encrypted .airnote backup anytime in Settings → Data & Backup',
  },
};

export function ensureLocalUserAndSeed(db: DatabaseSync, locale: Locale = DEFAULT_LOCALE): void {
  const copy = WELCOME_SEED_COPY[locale] ?? WELCOME_SEED_COPY[DEFAULT_LOCALE];
  const now = Date.now();
  const existingUser = db
    .prepare('SELECT id FROM users WHERE id = ?')
    .get(LOCAL_USER_ID) as { id: string } | undefined;

  if (!existingUser) {
    db.prepare(
      `INSERT INTO users (
        id, username, display_name, password_hash, role, status,
        totp_enabled, must_change_password, created_at, last_login_at
      ) VALUES (?, ?, ?, ?, 'admin', 'active', 0, 0, ?, ?)`,
    ).run(LOCAL_USER_ID, 'local', copy.localDisplayName, 'offline-standalone', now, now);
  }

  const nbCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM notebooks WHERE user_id = ?')
    .get(LOCAL_USER_ID) as { cnt: number };

  if (nbCount.cnt === 0) {
    const nbId = generateId();
    const secId = generateId();
    const pageId = generateId();

    const welcomeTitle = copy.pageTitle;
    const welcomeJson = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: copy.heading }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: copy.intro,
            },
          ],
        },
        {
          type: 'callout',
          attrs: { icon: '✨' },
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: copy.callout,
                },
              ],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: copy.task1 }] }],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: copy.task2 }] }],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: copy.task3 }] }],
            },
          ],
        },
      ],
    });
    const welcomeText = [
      copy.heading,
      copy.intro,
      copy.callout,
      copy.task1,
      copy.task2,
      copy.task3,
    ].join('\n');

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO notebooks (id, user_id, name, icon, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(nbId, LOCAL_USER_ID, copy.notebookName, '💎', '#6366F1', now, now);

      db.prepare(
        `INSERT INTO sections (id, user_id, notebook_id, name, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(secId, LOCAL_USER_ID, nbId, copy.sectionName, '#06B6D4', now, now);

      db.prepare(
        `INSERT INTO pages (
          id, user_id, section_id, parent_page_id, title,
          content_json, content_text, encryption_ver,
          is_pinned, is_deleted, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, 0, 1, 0, 0, ?, ?)`,
      ).run(pageId, LOCAL_USER_ID, secId, welcomeTitle, welcomeJson, welcomeText, now, now);

      db.prepare(
        'INSERT INTO pages_fts (page_id, user_id, title, content_text) VALUES (?, ?, ?, ?)',
      ).run(pageId, LOCAL_USER_ID, welcomeTitle, welcomeText);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
