import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCAL_USER_ID } from '../src/shared/types.js';
import { initDatabase } from '../src/main/db/client.js';
import { createScopedDb } from '../src/main/db/scoped.js';
import { AttachmentService } from '../src/main/services/attachment-service.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Local AttachmentService', () => {
  it('uploads, lists, reads inline image safely, and removes attachment files', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-att-'));
    tempDirs.push(tmp);
    const uploadsDir = path.join(tmp, 'uploads');

    const db = initDatabase(':memory:', uploadsDir);
    const scoped = createScopedDb(db, LOCAL_USER_ID);
    const nb = scoped.listNotebooks()[0];
    const sec = scoped.listSections(nb.id)![0];
    const page = scoped.listPages(sec.id)![0];

    const service = new AttachmentService(db, uploadsDir, LOCAL_USER_ID);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const uploaded = service.upload(page.id, {
      filename: 'screenshot.png',
      mimeType: 'image/png',
      data: pngBytes,
    });
    expect(uploaded.url).toBe(`/api/attachments/${uploaded.id}`);
    expect(service.listByPage(page.id).length).toBe(1);

    const read = service.readFile(uploaded.id);
    expect(read).not.toBeNull();
    expect(read!.canInline).toBe(true);
    expect(read!.bytes.byteLength).toBe(pngBytes.byteLength);

    // SVG should NOT be inlineable (XSS defense)
    const svg = service.upload(page.id, {
      filename: 'vector.svg',
      mimeType: 'image/svg+xml',
      data: new TextEncoder().encode('<svg></svg>'),
    });
    expect(service.readFile(svg.id)!.canInline).toBe(false);

    // Remove cleans up DB and disk
    const fullPath = read!.fullPath;
    expect(fs.existsSync(fullPath)).toBe(true);
    expect(service.remove(uploaded.id)).toBe(true);
    expect(fs.existsSync(fullPath)).toBe(false);
    db.close();
  });
});
