import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PrivacyAndPrefsService } from '../src/main/services/privacy-service.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('PrivacyAndPrefsService', () => {
  it('supports enabling lock, locking/unlocking with password & Touch ID, changing and disabling lock', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-priv-'));
    tempDirs.push(tmp);
    const prefsFile = path.join(tmp, 'preferences.json');

    let touchIdShouldSucceed = true;
    const mockTouchId = {
      canPromptTouchID: () => true,
      promptTouchID: async () => {
        if (!touchIdShouldSucceed) throw new Error('Cancelled');
      },
    };

    const service = new PrivacyAndPrefsService(prefsFile, mockTouchId);
    expect(service.getLockStatus().lockEnabled).toBe(false);
    expect(service.isLocked()).toBe(false);

    // Enable lock
    const enabled = service.enableLock('secret123', true);
    expect(enabled.lockEnabled).toBe(true);
    expect(enabled.locked).toBe(false);

    // Lock now
    service.lockNow();
    expect(service.isLocked()).toBe(true);

    // Wrong password rejected
    expect(() => service.unlockWithPassword('wrong')).toThrow();
    expect(service.isLocked()).toBe(true);

    // Correct password unlocks
    service.unlockWithPassword('secret123');
    expect(service.isLocked()).toBe(false);

    // Touch ID unlock
    service.lockNow();
    touchIdShouldSucceed = false;
    await expect(service.unlockWithTouchId()).rejects.toThrow();
    expect(service.isLocked()).toBe(true);

    touchIdShouldSucceed = true;
    await service.unlockWithTouchId();
    expect(service.isLocked()).toBe(false);

    // Reloading from disk with lockEnabled starts locked
    const reloaded = new PrivacyAndPrefsService(prefsFile, mockTouchId);
    expect(reloaded.isLocked()).toBe(true);
    reloaded.unlockWithPassword('secret123');

    // Change & disable password
    reloaded.changeLockPassword('secret123', 'newpass456');
    expect(() => reloaded.disableLock('secret123')).toThrow();
    const disabled = reloaded.disableLock('newpass456');
    expect(disabled.lockEnabled).toBe(false);
    expect(disabled.locked).toBe(false);
  });
});
