import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_LOCALE, type Locale } from '../../shared/locales.js';
import {
  LOCAL_USER_ID,
  type BackupStorageInfo,
  type ImportArchiveResult,
  type SnapshotItem,
} from '../../shared/types.js';
import { ensureLocalUserAndSeed } from '../db/client.js';
import { ensureUserUploadDir } from '../db/scoped.js';
import { ServiceError } from './attachment-service.js';
import {
  type AirNoteArchivePayload,
  BackupArchiveError,
  decodeAirNoteArchive,
  encodeAirNoteArchive,
} from './backup-archive.js';

const MAX_AUTO_SNAPSHOTS = 10;

function dirSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += dirSizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // Ignore transient files
      }
    }
  }
  return total;
}

function clearDirectoryContents(dirPath: string): void {
  const resolved = path.resolve(dirPath);
  if (fs.existsSync(resolved)) {
    for (const entry of fs.readdirSync(resolved)) {
      fs.rmSync(path.join(resolved, entry), { recursive: true, force: true });
    }
  }
  fs.mkdirSync(resolved, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(resolved, 0o700);
  } catch {
    // Ignore on non-POSIX filesystems
  }
}

export class BackupService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly dataDir: string,
    private readonly dbPath: string,
    private readonly uploadsDir: string,
    private readonly backupsDir: string,
  ) {
    fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
  }

  getStorageInfo(): BackupStorageInfo {
    const dbSizeBytes =
      this.dbPath !== ':memory:' && fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0;
    const uploadsSizeBytes = dirSizeBytes(this.uploadsDir);
    const nbRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM notebooks WHERE user_id = ?')
      .get(LOCAL_USER_ID) as { cnt: number };
    const pageRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM pages WHERE user_id = ? AND is_deleted = 0')
      .get(LOCAL_USER_ID) as { cnt: number };
    const trashPageRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM pages WHERE user_id = ? AND is_deleted = 1')
      .get(LOCAL_USER_ID) as { cnt: number };
    const attRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM attachments WHERE user_id = ?')
      .get(LOCAL_USER_ID) as { cnt: number };

    return {
      dataDir: this.dataDir,
      dbSizeBytes,
      uploadsSizeBytes,
      notebookCount: Number(nbRow.cnt || 0),
      pageCount: Number(pageRow.cnt || 0),
      trashPageCount: Number(trashPageRow.cnt || 0),
      attachmentCount: Number(attRow.cnt || 0),
      snapshots: this.listSnapshots(),
    };
  }

  listSnapshots(): SnapshotItem[] {
    if (!fs.existsSync(this.backupsDir)) return [];
    const items: SnapshotItem[] = [];
    for (const name of fs.readdirSync(this.backupsDir)) {
      if (!name.endsWith('.db')) continue;
      const full = path.join(this.backupsDir, name);
      try {
        const stat = fs.statSync(full);
        if (!stat.isFile()) continue;
        items.push({
          filename: name,
          sizeBytes: stat.size,
          createdAt: stat.mtimeMs,
        });
      } catch {
        // Ignore
      }
    }
    return items.sort((a, b) => b.createdAt - a.createdAt);
  }

  createSnapshot(prefix = 'auto'): SnapshotItem {
    fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '-',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
    ].join('');
    const filename = `${prefix}-${stamp}.db`;
    const targetPath = path.join(this.backupsDir, filename);
    const escapedPath = targetPath.replace(/'/g, "''");

    this.db.exec(`VACUUM INTO '${escapedPath}'`);
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      // Ignore
    }

    this.pruneOldAutoSnapshots();
    const stat = fs.statSync(targetPath);
    return {
      filename,
      sizeBytes: stat.size,
      createdAt: stat.mtimeMs,
    };
  }

  private pruneOldAutoSnapshots(): void {
    const autoSnapshots = this.listSnapshots().filter((s) => s.filename.startsWith('auto-'));
    if (autoSnapshots.length <= MAX_AUTO_SNAPSHOTS) return;
    for (const stale of autoSnapshots.slice(MAX_AUTO_SNAPSHOTS)) {
      try {
        fs.unlinkSync(path.join(this.backupsDir, stale.filename));
      } catch {
        // Ignore
      }
    }
  }

  exportArchiveBuffer(password?: string): Buffer {
    const notebooks = this.db
      .prepare('SELECT * FROM notebooks WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(LOCAL_USER_ID) as unknown as AirNoteArchivePayload['tables']['notebooks'];
    const sections = this.db
      .prepare('SELECT * FROM sections WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(LOCAL_USER_ID) as unknown as AirNoteArchivePayload['tables']['sections'];
    const pages = this.db
      .prepare('SELECT * FROM pages WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(LOCAL_USER_ID) as unknown as AirNoteArchivePayload['tables']['pages'];
    const attachments = this.db
      .prepare('SELECT * FROM attachments WHERE user_id = ? ORDER BY created_at ASC')
      .all(LOCAL_USER_ID) as unknown as AirNoteArchivePayload['tables']['attachments'];

    const normalizedAttachments = attachments.map((att) => ({
      ...att,
      storage_path: att.storage_path.replace(/\\/g, '/'),
    }));

    const files: AirNoteArchivePayload['files'] = [];
    for (const att of normalizedAttachments) {
      const fullPath = path.resolve(this.uploadsDir, att.storage_path);
      if (fullPath.startsWith(`${path.resolve(this.uploadsDir)}${path.sep}`) && fs.existsSync(fullPath)) {
        files.push({
          storagePath: att.storage_path,
          dataBase64: fs.readFileSync(fullPath).toString('base64'),
        });
      }
    }

    const payload: AirNoteArchivePayload = {
      format: 'airnote-archive',
      version: 1,
      exportedAt: Date.now(),
      tables: {
        users: [],
        recovery_codes: [],
        notebooks,
        sections,
        pages,
        attachments: normalizedAttachments,
        audit_logs: [],
      },
      files,
    };

    return encodeAirNoteArchive(payload, password);
  }

  importArchiveBuffer(
    archiveBuffer: Buffer,
    mode: 'merge' | 'overwrite',
    password?: string,
  ): ImportArchiveResult {
    let payload: AirNoteArchivePayload;
    try {
      payload = decodeAirNoteArchive(archiveBuffer, password);
    } catch (err) {
      if (err instanceof BackupArchiveError && err.reason === 'password_required') {
        throw new ServiceError(
          400,
          'ARCHIVE_PASSWORD_REQUIRED',
          'Backup archive is password-protected',
        );
      }
      const msg = err instanceof Error ? err.message : 'Failed to parse backup archive';
      throw new ServiceError(
        400,
        'INVALID_ARCHIVE',
        msg,
        err instanceof BackupArchiveError ? { reason: err.reason } : undefined,
      );
    }

    if (mode === 'overwrite' && this.dbPath !== ':memory:') {
      // Safety snapshot before destructive overwrite
      this.createSnapshot('pre-restore');
    }

    const fileMap = new Map<string, Buffer>();
    for (const f of payload.files) {
      fileMap.set(f.storagePath.replace(/\\/g, '/'), Buffer.from(f.dataBase64, 'base64'));
    }

    let importedNotebooks = 0;
    let importedSections = 0;
    let importedPages = 0;
    let importedAttachments = 0;

    const userDir = ensureUserUploadDir(this.uploadsDir, LOCAL_USER_ID);

    this.db.exec('BEGIN');
    try {
      if (mode === 'overwrite') {
        this.db.prepare('DELETE FROM pages_fts WHERE user_id = ?').run(LOCAL_USER_ID);
        this.db.prepare('DELETE FROM attachments WHERE user_id = ?').run(LOCAL_USER_ID);
        this.db.prepare('DELETE FROM pages WHERE user_id = ?').run(LOCAL_USER_ID);
        this.db.prepare('DELETE FROM sections WHERE user_id = ?').run(LOCAL_USER_ID);
        this.db.prepare('DELETE FROM notebooks WHERE user_id = ?').run(LOCAL_USER_ID);
      }

      const insertNb = this.db.prepare(
        `INSERT OR IGNORE INTO notebooks (id, user_id, name, icon, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const nb of payload.tables.notebooks) {
        const res = insertNb.run(
          nb.id,
          LOCAL_USER_ID,
          nb.name,
          nb.icon,
          nb.color,
          nb.sort_order,
          nb.created_at,
          nb.updated_at,
        );
        if (Number(res.changes) > 0) importedNotebooks += 1;
      }

      const insertSec = this.db.prepare(
        `INSERT OR IGNORE INTO sections (id, user_id, notebook_id, name, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const sec of payload.tables.sections) {
        const res = insertSec.run(
          sec.id,
          LOCAL_USER_ID,
          sec.notebook_id,
          sec.name,
          sec.color,
          sec.sort_order,
          sec.created_at,
          sec.updated_at,
        );
        if (Number(res.changes) > 0) importedSections += 1;
      }

      // Insert top-level pages first, then child pages so parent_page_id FK always succeeds
      const sortedPages = [...payload.tables.pages].sort((a, b) => {
        const aChild = a.parent_page_id ? 1 : 0;
        const bChild = b.parent_page_id ? 1 : 0;
        return aChild - bChild;
      });

      const insertPage = this.db.prepare(
        `INSERT OR IGNORE INTO pages (
          id, user_id, section_id, parent_page_id, title,
          content_json, content_text, encryption_ver,
          is_pinned, is_deleted, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertFts = this.db.prepare(
        'INSERT INTO pages_fts (page_id, user_id, title, content_text) VALUES (?, ?, ?, ?)',
      );

      for (const p of sortedPages) {
        const res = insertPage.run(
          p.id,
          LOCAL_USER_ID,
          p.section_id,
          p.parent_page_id ?? null,
          p.title,
          p.content_json,
          p.content_text,
          p.encryption_ver,
          p.is_pinned,
          p.is_deleted,
          p.sort_order,
          p.created_at,
          p.updated_at,
        );
        if (Number(res.changes) > 0) {
          importedPages += 1;
          if (p.is_deleted === 0) {
            insertFts.run(p.id, LOCAL_USER_ID, p.title, p.content_text);
          }
        }
      }

      const insertAtt = this.db.prepare(
        `INSERT OR IGNORE INTO attachments (
          id, user_id, page_id, filename, mime_type, size_bytes, storage_path, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const att of payload.tables.attachments) {
        const normalizedArchivePath = att.storage_path.replace(/\\/g, '/');
        const fileBytes = fileMap.get(normalizedArchivePath);
        const storedName = path.posix.basename(normalizedArchivePath);
        const normalizedRelPath = `${LOCAL_USER_ID}/${storedName}`;
        const destPath = path.resolve(this.uploadsDir, normalizedRelPath);

        if (fileBytes && destPath.startsWith(`${userDir}${path.sep}`)) {
          fs.writeFileSync(destPath, fileBytes, { mode: 0o600 });
        }

        const res = insertAtt.run(
          att.id,
          LOCAL_USER_ID,
          att.page_id,
          att.filename,
          att.mime_type,
          att.size_bytes,
          normalizedRelPath,
          att.created_at,
        );
        if (Number(res.changes) > 0) importedAttachments += 1;
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      ok: true,
      mode,
      stats: {
        notebooks: importedNotebooks,
        sections: importedSections,
        pages: importedPages,
        attachments: importedAttachments,
      },
    };
  }

  /**
   * 永久清除全部本地笔记、附件、全文索引与本地快照，并重建全新初始状态。
   */
  clearAllLocalData(locale: Locale = DEFAULT_LOCALE): void {
    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM pages_fts;');
      this.db.exec('DELETE FROM attachments;');
      this.db.exec('DELETE FROM pages;');
      this.db.exec('DELETE FROM sections;');
      this.db.exec('DELETE FROM notebooks;');
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (this.dbPath !== ':memory:') {
      try {
        this.db.exec('VACUUM;');
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Best-effort space reclamation
      }
    }

    clearDirectoryContents(this.uploadsDir);
    clearDirectoryContents(this.backupsDir);
    ensureLocalUserAndSeed(this.db, locale);
  }
}
