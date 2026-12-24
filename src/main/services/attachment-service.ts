import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { LOCAL_USER_ID, type AttachmentItem } from '../../shared/types.js';
import { ensureUserUploadDir } from '../db/scoped.js';
import { generateId } from './crypto.js';

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB

export const INLINE_SAFE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
]);

export interface AttachmentRow {
  id: string;
  user_id: string;
  page_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  created_at: number;
}

export class ServiceError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

function sanitizeFilename(raw: string): string {
  const base = path.basename(raw || 'attachment').replace(/[\r\n"\\]/g, '_').trim();
  return base.slice(0, 180) || 'attachment';
}

function safeExtension(filename: string, mimeType: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (/^\.[a-z0-9]{1,10}$/.test(ext)) return ext;
  const mimeMap: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/avif': '.avif',
    'application/pdf': '.pdf',
    'text/plain': '.txt',
  };
  return mimeMap[mimeType] ?? '';
}

function mapAttachmentRow(row: AttachmentRow): AttachmentItem {
  return {
    id: row.id,
    pageId: row.page_id,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    url: `/api/attachments/${row.id}`,
    createdAt: row.created_at,
  };
}

export class AttachmentService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly uploadsDir: string,
    private readonly userId: string = LOCAL_USER_ID,
  ) {}

  listByPage(pageId: string): AttachmentItem[] {
    const page = this.db
      .prepare('SELECT id FROM pages WHERE id = ? AND user_id = ?')
      .get(pageId, this.userId);
    if (!page) {
      throw new ServiceError(404, 'NOT_FOUND', 'Page not found', { reason: 'page' });
    }

    const rows = this.db
      .prepare(
        `SELECT * FROM attachments
         WHERE page_id = ? AND user_id = ?
         ORDER BY created_at DESC`,
      )
      .all(pageId, this.userId) as unknown as AttachmentRow[];

    return rows.map(mapAttachmentRow);
  }

  upload(
    pageId: string,
    input: { filename: string; mimeType: string; data: Uint8Array },
  ): AttachmentItem {
    const page = this.db
      .prepare('SELECT id FROM pages WHERE id = ? AND user_id = ?')
      .get(pageId, this.userId);
    if (!page) {
      throw new ServiceError(404, 'NOT_FOUND', 'Target page not found', { reason: 'page' });
    }

    const bytes = Buffer.from(input.data);
    if (bytes.byteLength === 0) {
      throw new ServiceError(400, 'EMPTY_FILE', 'Cannot upload an empty file');
    }
    if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      throw new ServiceError(413, 'FILE_TOO_LARGE', 'Attachment size exceeds 20 MB limit');
    }

    const id = generateId();
    const filename = sanitizeFilename(input.filename);
    const mimeType = (input.mimeType || 'application/octet-stream').trim().toLowerCase();
    const ext = safeExtension(filename, mimeType);
    const storedName = `${id}${ext}`;
    const userDir = ensureUserUploadDir(this.uploadsDir, this.userId);
    const storageRelPath = `${path.basename(this.userId)}/${storedName}`;
    const fullPath = path.resolve(this.uploadsDir, storageRelPath);

    if (!fullPath.startsWith(`${userDir}${path.sep}`)) {
      throw new ServiceError(400, 'INVALID_PATH', 'Invalid attachment storage path');
    }

    fs.writeFileSync(fullPath, bytes, { mode: 0o600 });

    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO attachments (id, user_id, page_id, filename, mime_type, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, this.userId, pageId, filename, mimeType, bytes.byteLength, storageRelPath, now);

    return {
      id,
      pageId,
      filename,
      mimeType,
      sizeBytes: bytes.byteLength,
      url: `/api/attachments/${id}`,
      createdAt: now,
    };
  }

  readFile(attachmentId: string): {
    row: AttachmentRow;
    fullPath: string;
    bytes: Buffer;
    canInline: boolean;
  } | null {
    const row = this.db
      .prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
      .get(attachmentId, this.userId) as unknown as AttachmentRow | undefined;
    if (!row) return null;

    const userDir = path.resolve(this.uploadsDir, path.basename(this.userId));
    const normalizedStoragePath = row.storage_path.replace(/\\/g, '/');
    const resolvedPath = path.resolve(this.uploadsDir, normalizedStoragePath);
    if (!resolvedPath.startsWith(`${userDir}${path.sep}`) || !fs.existsSync(resolvedPath)) {
      return null;
    }

    const bytes = fs.readFileSync(resolvedPath);
    return {
      row,
      fullPath: resolvedPath,
      bytes,
      canInline: INLINE_SAFE_IMAGE_MIMES.has(row.mime_type),
    };
  }

  remove(attachmentId: string): boolean {
    const row = this.db
      .prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
      .get(attachmentId, this.userId) as unknown as AttachmentRow | undefined;
    if (!row) return false;

    const userDir = path.resolve(this.uploadsDir, path.basename(this.userId));
    const normalizedStoragePath = row.storage_path.replace(/\\/g, '/');
    const resolvedPath = path.resolve(this.uploadsDir, normalizedStoragePath);

    this.db
      .prepare('DELETE FROM attachments WHERE id = ? AND user_id = ?')
      .run(attachmentId, this.userId);

    if (resolvedPath.startsWith(`${userDir}${path.sep}`) && fs.existsSync(resolvedPath)) {
      try {
        fs.unlinkSync(resolvedPath);
      } catch {
        // Ignore filesystem unlink failures after DB deletion
      }
    }

    return true;
  }
}
