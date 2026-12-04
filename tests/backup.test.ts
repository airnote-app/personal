import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCAL_USER_ID } from '../src/shared/types.js';
import { initDatabase } from '../src/main/db/client.js';
import { createScopedDb } from '../src/main/db/scoped.js';
import { AttachmentService } from '../src/main/services/attachment-service.js';
import { isPasswordProtectedArchive } from '../src/main/services/backup-archive.js';
import { BackupService } from '../src/main/services/backup-service.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('BackupService (.airnote encrypted archive & WAL snapshots)', () => {
  it('exports password-encrypted archive and restores notebooks, pages, and attachments', () => {
    const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-bak-src-'));
    const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-bak-dst-'));
    tempDirs.push(tmp1, tmp2);

    const db1Path = path.join(tmp1, 'airnote.db');
    const uploads1 = path.join(tmp1, 'uploads');
    const backups1 = path.join(tmp1, 'backups');
    const db1 = initDatabase(db1Path, uploads1);
    const scoped1 = createScopedDb(db1, LOCAL_USER_ID);
    const att1 = new AttachmentService(db1, uploads1, LOCAL_USER_ID);
    const bak1 = new BackupService(db1, tmp1, db1Path, uploads1, backups1);

    const { defaultSection } = scoped1.createNotebook({ name: '旅行计划' });
    const page = scoped1.createPage(defaultSection!.id, {
      title: '京都路线',
      contentText: '清水寺与岚山行程安排',
    })!;
    att1.upload(page.id, {
      filename: 'map.png',
      mimeType: 'image/png',
      data: new Uint8Array([1, 2, 3, 4, 5]),
    });

    // WAL online snapshot
    const snap = bak1.createSnapshot('manual');
    expect(snap.filename.startsWith('manual-')).toBe(true);
    expect(snap.sizeBytes).toBeGreaterThan(0);

    // Export password-protected archive
    const archiveBuf = bak1.exportArchiveBuffer('MyBackupSecret!');
    expect(isPasswordProtectedArchive(archiveBuf)).toBe(true);

    // Restore into a brand new DB
    const db2Path = path.join(tmp2, 'airnote.db');
    const uploads2 = path.join(tmp2, 'uploads');
    const backups2 = path.join(tmp2, 'backups');
    const db2 = initDatabase(db2Path, uploads2);
    const scoped2 = createScopedDb(db2, LOCAL_USER_ID);
    const att2 = new AttachmentService(db2, uploads2, LOCAL_USER_ID);
    const bak2 = new BackupService(db2, tmp2, db2Path, uploads2, backups2);

    // Missing or wrong password must fail
    expect(() => bak2.importArchiveBuffer(archiveBuf, 'overwrite')).toThrow();
    expect(() => bak2.importArchiveBuffer(archiveBuf, 'overwrite', 'WrongPass')).toThrow();

    // Correct password restores cleanly
    const result = bak2.importArchiveBuffer(archiveBuf, 'overwrite', 'MyBackupSecret!');
    expect(result.ok).toBe(true);
    expect(result.stats.notebooks).toBe(2); // welcome + 旅行计划
    expect(result.stats.attachments).toBe(1);

    const restoredPage = scoped2.getPage(page.id);
    expect(restoredPage?.title).toBe('京都路线');
    const restoredAtts = att2.listByPage(page.id);
    expect(restoredAtts.length).toBe(1);
    expect(att2.readFile(restoredAtts[0].id)?.bytes.byteLength).toBe(5);

    db1.close();
    db2.close();
  });
});
