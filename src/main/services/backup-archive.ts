import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { z } from 'zod';

const MAGIC_V1 = Buffer.from('AIRNOTE_ARCHIVE1', 'ascii'); // 16 bytes (compatible with AirNote-Cloud)
const MAGIC_V2 = Buffer.from('AIRNOTE_ARCHIVE2', 'ascii'); // 16 bytes (user password encrypted)
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const APP_ARCHIVE_PEPPER = 'AirNote::ProprietaryBackupEnvelope::v1::2026';

const exportedNotebookSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  name: z.string(),
  icon: z.string(),
  color: z.string(),
  sort_order: z.number().int(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});

const exportedSectionSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  notebook_id: z.string().min(1),
  name: z.string(),
  color: z.string(),
  sort_order: z.number().int(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});

const exportedPageSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  section_id: z.string().min(1),
  parent_page_id: z.string().nullable().optional(),
  title: z.string(),
  content_json: z.string(),
  content_text: z.string(),
  encryption_ver: z.number().int(),
  is_pinned: z.number().int(),
  is_deleted: z.number().int(),
  sort_order: z.number().int(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});

const exportedAttachmentSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  page_id: z.string().min(1),
  filename: z.string(),
  mime_type: z.string(),
  size_bytes: z.number().int(),
  storage_path: z.string(),
  created_at: z.number().int(),
});

const exportedFileSchema = z.object({
  storagePath: z.string().min(1),
  dataBase64: z.string(),
});

export const airNoteArchivePayloadSchema = z.object({
  format: z.literal('airnote-archive'),
  version: z.literal(1),
  exportedAt: z.number().int(),
  tables: z.object({
    users: z.array(z.record(z.unknown())).optional().default([]),
    recovery_codes: z.array(z.record(z.unknown())).optional().default([]),
    notebooks: z.array(exportedNotebookSchema),
    sections: z.array(exportedSectionSchema),
    pages: z.array(exportedPageSchema),
    attachments: z.array(exportedAttachmentSchema),
    audit_logs: z.array(z.record(z.unknown())).optional().default([]),
  }),
  files: z.array(exportedFileSchema),
});

export type AirNoteArchivePayload = z.infer<typeof airNoteArchivePayloadSchema>;

function deriveArchiveKey(salt: Buffer, userPassword?: string): Buffer {
  const secret = userPassword ? `${APP_ARCHIVE_PEPPER}::${userPassword}` : APP_ARCHIVE_PEPPER;
  return crypto.scryptSync(secret, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function isPasswordProtectedArchive(buffer: Buffer): boolean {
  if (buffer.byteLength < 16) return false;
  return buffer.subarray(0, 16).equals(MAGIC_V2);
}

export function encodeAirNoteArchive(payload: AirNoteArchivePayload, userPassword?: string): Buffer {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const compressed = zlib.gzipSync(jsonBuf, { level: 6 });

  const usePassword = Boolean(userPassword && userPassword.length > 0);
  const magic = usePassword ? MAGIC_V2 : MAGIC_V1;
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = deriveArchiveKey(salt, usePassword ? userPassword : undefined);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(magic);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([magic, salt, iv, authTag, encrypted]);
}

export class BackupArchiveError extends Error {
  constructor(
    public readonly reason:
      | 'corrupted_or_unsupported'
      | 'invalid_format'
      | 'password_required'
      | 'wrong_password_or_tampered'
      | 'corrupted_or_tampered'
      | 'decompress_or_parse_failed'
      | 'incompatible_schema',
    message: string,
  ) {
    super(message);
    this.name = 'BackupArchiveError';
  }
}

export function decodeAirNoteArchive(
  buffer: Buffer,
  userPassword?: string,
): AirNoteArchivePayload {
  const minBytes = 16 + SALT_BYTES + IV_BYTES + TAG_BYTES + 1;
  if (buffer.byteLength < minBytes) {
    throw new BackupArchiveError(
      'corrupted_or_unsupported',
      'Backup archive is corrupted or unsupported',
    );
  }

  const header = buffer.subarray(0, 16);
  const isV1 = header.equals(MAGIC_V1);
  const isV2 = header.equals(MAGIC_V2);
  if (!isV1 && !isV2) {
    throw new BackupArchiveError('invalid_format', 'Not a valid AirNote backup archive (.airnote)');
  }
  if (isV2 && (!userPassword || userPassword.length === 0)) {
    throw new BackupArchiveError('password_required', 'ARCHIVE_PASSWORD_REQUIRED');
  }

  let offset = 16;
  const salt = buffer.subarray(offset, offset + SALT_BYTES);
  offset += SALT_BYTES;
  const iv = buffer.subarray(offset, offset + IV_BYTES);
  offset += IV_BYTES;
  const authTag = buffer.subarray(offset, offset + TAG_BYTES);
  offset += TAG_BYTES;
  const ciphertext = buffer.subarray(offset);

  const key = deriveArchiveKey(salt, isV2 ? userPassword : undefined);
  let compressed: Buffer;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(header);
    decipher.setAuthTag(authTag);
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new BackupArchiveError(
      isV2 ? 'wrong_password_or_tampered' : 'corrupted_or_tampered',
      isV2
        ? 'Incorrect backup password or file has been tampered with'
        : 'Backup verification failed; file may be corrupted or tampered with',
    );
  }

  let rawJson: unknown;
  try {
    const jsonBuf = zlib.gunzipSync(compressed);
    rawJson = JSON.parse(jsonBuf.toString('utf8'));
  } catch {
    throw new BackupArchiveError(
      'decompress_or_parse_failed',
      'Failed to decompress or parse backup archive',
    );
  }

  const parsed = airNoteArchivePayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new BackupArchiveError('incompatible_schema', 'Incompatible backup data schema');
  }
  return parsed.data;
}
