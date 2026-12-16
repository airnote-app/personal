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

  it('supports resetting or disabling lock via macOS system authentication even when Touch ID is unavailable', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-priv-sysauth-'));
    tempDirs.push(tmp);
    const prefsFile = path.join(tmp, 'preferences.json');

    let systemAuthShouldSucceed = false;
    let systemAuthPromptCount = 0;
    const mockProvider = {
      canPromptTouchID: () => false,
      promptTouchID: async () => {
        throw new Error('Touch ID unavailable');
      },
      canPromptSystemAuth: () => true,
      promptSystemAuth: async () => {
        systemAuthPromptCount += 1;
        if (!systemAuthShouldSucceed) throw new Error('Cancelled');
      },
    };

    const service = new PrivacyAndPrefsService(prefsFile, mockProvider);
    expect(service.getLockStatus().touchIdAvailable).toBe(false);
    expect(service.getLockStatus().systemAuthAvailable).toBe(true);

    service.enableLock('oldpass123', false);
    service.lockNow();
    expect(service.isLocked()).toBe(true);

    // Invalid new password fails before invoking system auth
    await expect(service.resetLockPasswordWithSystemAuth('123')).rejects.toThrow();
    expect(systemAuthPromptCount).toBe(0);
    expect(service.isLocked()).toBe(true);

    // Cancelled system auth keeps lock intact and old password valid
    await expect(service.resetLockPasswordWithSystemAuth('fresh999')).rejects.toThrow();
    expect(systemAuthPromptCount).toBe(1);
    expect(service.isLocked()).toBe(true);

    // Approved system auth resets password and unlocks immediately
    systemAuthShouldSucceed = true;
    const resetStatus = await service.resetLockPasswordWithSystemAuth('fresh999');
    expect(resetStatus.lockEnabled).toBe(true);
    expect(resetStatus.locked).toBe(false);

    // Reload from disk and verify new password works while old password fails
    const reloaded = new PrivacyAndPrefsService(prefsFile, mockProvider);
    expect(reloaded.isLocked()).toBe(true);
    expect(() => reloaded.unlockWithPassword('oldpass123')).toThrow();
    reloaded.unlockWithPassword('fresh999');
    expect(reloaded.isLocked()).toBe(false);

    // Disable lock via system auth while locked
    reloaded.lockNow();
    systemAuthShouldSucceed = false;
    await expect(reloaded.disableLockWithSystemAuth()).rejects.toThrow();
    expect(reloaded.isLocked()).toBe(true);

    systemAuthShouldSucceed = true;
    const disabledStatus = await reloaded.disableLockWithSystemAuth();
    expect(disabledStatus.lockEnabled).toBe(false);
    expect(disabledStatus.locked).toBe(false);

    const afterDisable = new PrivacyAndPrefsService(prefsFile, mockProvider);
    expect(afterDisable.getLockStatus().lockEnabled).toBe(false);
    expect(afterDisable.isLocked()).toBe(false);
  });

  it('rejects system auth reset when neither Touch ID nor system auth is available', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-priv-nosys-'));
    tempDirs.push(tmp);
    const prefsFile = path.join(tmp, 'preferences.json');

    const service = new PrivacyAndPrefsService(prefsFile, {
      canPromptTouchID: () => false,
      promptTouchID: async () => {
        throw new Error('Unavailable');
      },
      canPromptSystemAuth: () => false,
    });

    expect(service.getLockStatus().systemAuthAvailable).toBe(false);
    service.enableLock('secret123', false);
    service.lockNow();

    await expect(service.resetLockPasswordWithSystemAuth('newpass456')).rejects.toMatchObject({
      code: 'SYSTEM_AUTH_UNAVAILABLE',
    });
    await expect(service.disableLockWithSystemAuth()).rejects.toMatchObject({
      code: 'SYSTEM_AUTH_UNAVAILABLE',
    });
    expect(service.isLocked()).toBe(true);
  });

  it('verifies current lock password and resets all preferences and lock state to defaults', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airnote-priv-reset-'));
    tempDirs.push(tmp);
    const prefsFile = path.join(tmp, 'preferences.json');

    const service = new PrivacyAndPrefsService(prefsFile);

    // When lock is disabled, verification passes without a password
    expect(() => service.verifyCurrentPassword(undefined)).not.toThrow();

    // Customize preferences and enable lock
    service.updatePreferences({
      theme: 'dark',
      softGlow: true,
      globalShortcutEnabled: true,
      blurOnUnfocus: true,
    });
    service.enableLock('pass9999', false);
    expect(fs.existsSync(prefsFile)).toBe(true);

    // Wrong or missing password is rejected
    expect(() => service.verifyCurrentPassword(undefined)).toThrow(/passcode/i);
    expect(() => service.verifyCurrentPassword('wrong')).toThrow(/passcode/i);
    expect(() => service.verifyCurrentPassword('pass9999')).not.toThrow();

    // Reset to defaults clears prefs file, disables lock, and restores defaults
    const { preferences, lockStatus } = service.resetToDefaults();
    expect(preferences.theme).toBe('system');
    expect(preferences.softGlow).toBe(false);
    expect(preferences.globalShortcutEnabled).toBe(false);
    expect(preferences.blurOnUnfocus).toBe(false);
    expect(lockStatus.lockEnabled).toBe(false);
    expect(lockStatus.locked).toBe(false);
    expect(fs.existsSync(prefsFile)).toBe(false);

    // Reloading from disk after reset starts unlocked with defaults
    const reloaded = new PrivacyAndPrefsService(prefsFile);
    expect(reloaded.getLockStatus().lockEnabled).toBe(false);
    expect(reloaded.isLocked()).toBe(false);
    expect(reloaded.getPreferences().theme).toBe('system');
  });
});
