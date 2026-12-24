import fs from 'node:fs';
import path from 'node:path';
import { isDesktopLocalePreference } from '../../shared/locales.js';
import { getDefaultGlobalShortcut, isMacPlatform } from '../../shared/platform.js';
import type { DesktopPreferences, PrivacyLockStatus } from '../../shared/types.js';
import { lockPasswordSchema, validationErrorDetails } from '../../shared/validators.js';
import { tMain } from '../i18n/index.js';
import { ServiceError } from './attachment-service.js';
import { hashLockPassword, verifyLockPassword } from './crypto.js';

interface StoredPreferences extends DesktopPreferences {
  lockSaltHex?: string;
  lockHashHex?: string;
}

function createDefaultPreferences(platform: NodeJS.Platform = process.platform): StoredPreferences {
  return {
    theme: 'system',
    softGlow: false,
    locale: 'system',
    trayEnabled: true,
    globalShortcutEnabled: false,
    globalShortcut: getDefaultGlobalShortcut(platform),
    lockEnabled: false,
    touchIdEnabled: isMacPlatform(platform),
    autoLockMinutes: 10,
    lockOnSleep: true,
    blurOnUnfocus: false,
  };
}

export interface TouchIdProvider {
  canPromptTouchID(): boolean;
  promptTouchID(reason: string): Promise<void>;
  canPromptSystemAuth?: () => boolean;
  promptSystemAuth?: (reason: string) => Promise<void>;
}

export class PrivacyAndPrefsService {
  private readonly defaultPrefs: StoredPreferences;
  private prefs: StoredPreferences;
  private locked = false;

  constructor(
    private readonly prefsFilePath: string,
    private readonly touchIdProvider: TouchIdProvider = {
      canPromptTouchID: () => false,
      promptTouchID: async () => {
        throw new Error('Touch ID unavailable');
      },
    },
    platform: NodeJS.Platform = process.platform,
  ) {
    this.defaultPrefs = createDefaultPreferences(platform);
    this.prefs = this.loadFromDisk();
    // If lock is enabled, start locked on cold launch
    this.locked = Boolean(this.prefs.lockEnabled && this.prefs.lockHashHex && this.prefs.lockSaltHex);
  }

  private loadFromDisk(): StoredPreferences {
    try {
      if (!fs.existsSync(this.prefsFilePath)) {
        return { ...this.defaultPrefs };
      }
      const raw = JSON.parse(fs.readFileSync(this.prefsFilePath, 'utf8')) as Partial<StoredPreferences>;
      return {
        ...this.defaultPrefs,
        ...raw,
        locale: isDesktopLocalePreference(raw.locale) ? raw.locale : 'system',
      };
    } catch {
      return { ...this.defaultPrefs };
    }
  }

  private saveToDisk(): void {
    fs.mkdirSync(path.dirname(this.prefsFilePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(this.prefsFilePath, JSON.stringify(this.prefs, null, 2), { mode: 0o600 });
    try {
      fs.chmodSync(this.prefsFilePath, 0o600);
    } catch {
      // Ignore chmod error on non-POSIX filesystems
    }
  }

  getPreferences(): DesktopPreferences {
    return {
      theme: this.prefs.theme,
      softGlow: this.prefs.softGlow,
      locale: this.prefs.locale,
      trayEnabled: this.prefs.trayEnabled,
      globalShortcutEnabled: this.prefs.globalShortcutEnabled,
      globalShortcut: this.prefs.globalShortcut,
      lockEnabled: this.prefs.lockEnabled,
      touchIdEnabled: this.prefs.touchIdEnabled,
      autoLockMinutes: this.prefs.autoLockMinutes,
      lockOnSleep: this.prefs.lockOnSleep,
      blurOnUnfocus: this.prefs.blurOnUnfocus,
    };
  }

  updatePreferences(patch: Partial<DesktopPreferences>): DesktopPreferences {
    if (patch.theme !== undefined) this.prefs.theme = patch.theme;
    if (patch.softGlow !== undefined) this.prefs.softGlow = patch.softGlow;
    if (patch.locale !== undefined && isDesktopLocalePreference(patch.locale)) {
      this.prefs.locale = patch.locale;
    }
    if (patch.trayEnabled !== undefined) this.prefs.trayEnabled = patch.trayEnabled;
    if (patch.globalShortcutEnabled !== undefined) {
      this.prefs.globalShortcutEnabled = patch.globalShortcutEnabled;
    }
    if (patch.globalShortcut !== undefined && patch.globalShortcut.trim()) {
      this.prefs.globalShortcut = patch.globalShortcut.trim();
    }
    if (patch.touchIdEnabled !== undefined) this.prefs.touchIdEnabled = patch.touchIdEnabled;
    if (patch.autoLockMinutes !== undefined) {
      this.prefs.autoLockMinutes = Math.max(0, Math.min(240, Math.round(patch.autoLockMinutes)));
    }
    if (patch.lockOnSleep !== undefined) this.prefs.lockOnSleep = patch.lockOnSleep;
    if (patch.blurOnUnfocus !== undefined) this.prefs.blurOnUnfocus = patch.blurOnUnfocus;

    this.saveToDisk();
    return this.getPreferences();
  }

  private canUseSystemAuth(): boolean {
    if (typeof this.touchIdProvider.canPromptSystemAuth === 'function') {
      return this.touchIdProvider.canPromptSystemAuth();
    }
    return this.touchIdProvider.canPromptTouchID();
  }

  private async verifySystemAuth(reason: string): Promise<void> {
    if (!this.canUseSystemAuth()) {
      throw new ServiceError(
        400,
        'SYSTEM_AUTH_UNAVAILABLE',
        'System authentication is not available on this device',
      );
    }
    try {
      if (typeof this.touchIdProvider.promptSystemAuth === 'function') {
        await this.touchIdProvider.promptSystemAuth(reason);
      } else {
        await this.touchIdProvider.promptTouchID(reason);
      }
    } catch (err) {
      if (err instanceof ServiceError) {
        throw err;
      }
      throw new ServiceError(
        401,
        'SYSTEM_AUTH_CANCELLED',
        'System authentication failed or was cancelled',
      );
    }
  }

  getLockStatus(): PrivacyLockStatus {
    return {
      lockEnabled: Boolean(this.prefs.lockEnabled && this.prefs.lockHashHex),
      locked: this.locked,
      touchIdAvailable: this.touchIdProvider.canPromptTouchID(),
      touchIdEnabled: this.prefs.touchIdEnabled,
      systemAuthAvailable: this.canUseSystemAuth(),
      autoLockMinutes: this.prefs.autoLockMinutes,
      lockOnSleep: this.prefs.lockOnSleep,
      blurOnUnfocus: this.prefs.blurOnUnfocus,
    };
  }

  isLocked(): boolean {
    return this.locked;
  }

  enableLock(password: string, touchIdEnabled?: boolean): PrivacyLockStatus {
    const parsed = lockPasswordSchema.safeParse(password);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        'INVALID_PASSWORD',
        'Invalid passcode format',
        validationErrorDetails(parsed.error),
      );
    }

    const { saltHex, hashHex } = hashLockPassword(parsed.data);
    this.prefs.lockEnabled = true;
    this.prefs.lockSaltHex = saltHex;
    this.prefs.lockHashHex = hashHex;
    if (touchIdEnabled !== undefined) {
      this.prefs.touchIdEnabled = touchIdEnabled;
    }
    this.locked = false;
    this.saveToDisk();
    return this.getLockStatus();
  }

  changeLockPassword(currentPassword: string, newPassword: string): PrivacyLockStatus {
    if (!this.prefs.lockEnabled || !this.prefs.lockSaltHex || !this.prefs.lockHashHex) {
      throw new ServiceError(400, 'LOCK_NOT_ENABLED', 'App Lock is not enabled');
    }
    if (!verifyLockPassword(currentPassword, this.prefs.lockSaltHex, this.prefs.lockHashHex)) {
      throw new ServiceError(401, 'INVALID_PASSWORD', 'Current passcode is incorrect', {
        reason: 'current_mismatch',
      });
    }
    return this.enableLock(newPassword);
  }

  disableLock(currentPassword: string): PrivacyLockStatus {
    if (!this.prefs.lockEnabled || !this.prefs.lockSaltHex || !this.prefs.lockHashHex) {
      this.prefs.lockEnabled = false;
      this.locked = false;
      this.saveToDisk();
      return this.getLockStatus();
    }
    if (!verifyLockPassword(currentPassword, this.prefs.lockSaltHex, this.prefs.lockHashHex)) {
      throw new ServiceError(401, 'INVALID_PASSWORD', 'Current passcode is incorrect', {
        reason: 'current_mismatch',
      });
    }

    this.prefs.lockEnabled = false;
    delete this.prefs.lockSaltHex;
    delete this.prefs.lockHashHex;
    this.locked = false;
    this.saveToDisk();
    return this.getLockStatus();
  }

  lockNow(): PrivacyLockStatus {
    if (this.prefs.lockEnabled && this.prefs.lockHashHex) {
      this.locked = true;
    }
    return this.getLockStatus();
  }

  unlockWithPassword(password: string): PrivacyLockStatus {
    if (!this.prefs.lockEnabled || !this.prefs.lockSaltHex || !this.prefs.lockHashHex) {
      this.locked = false;
      return this.getLockStatus();
    }
    if (!verifyLockPassword(password, this.prefs.lockSaltHex, this.prefs.lockHashHex)) {
      throw new ServiceError(401, 'INVALID_PASSWORD', 'Incorrect passcode', {
        reason: 'unlock_mismatch',
      });
    }
    this.locked = false;
    return this.getLockStatus();
  }

  async unlockWithTouchId(): Promise<PrivacyLockStatus> {
    if (!this.prefs.lockEnabled) {
      this.locked = false;
      return this.getLockStatus();
    }
    if (!this.prefs.touchIdEnabled || !this.touchIdProvider.canPromptTouchID()) {
      throw new ServiceError(
        400,
        'TOUCH_ID_UNAVAILABLE',
        'Touch ID is disabled or unavailable on this device',
      );
    }
    try {
      await this.touchIdProvider.promptTouchID(tMain('authPrompt.unlockTouchId'));
      this.locked = false;
      return this.getLockStatus();
    } catch {
      throw new ServiceError(401, 'TOUCH_ID_CANCELLED', 'Touch ID verification failed or was cancelled');
    }
  }

  async resetLockPasswordWithSystemAuth(newPassword: string): Promise<PrivacyLockStatus> {
    if (!this.prefs.lockEnabled || !this.prefs.lockSaltHex || !this.prefs.lockHashHex) {
      throw new ServiceError(400, 'LOCK_NOT_ENABLED', 'App Lock is not enabled');
    }
    const parsed = lockPasswordSchema.safeParse(newPassword);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        'INVALID_PASSWORD',
        'Invalid passcode format',
        validationErrorDetails(parsed.error),
      );
    }

    await this.verifySystemAuth(tMain('authPrompt.resetPassword'));

    const { saltHex, hashHex } = hashLockPassword(parsed.data);
    this.prefs.lockEnabled = true;
    this.prefs.lockSaltHex = saltHex;
    this.prefs.lockHashHex = hashHex;
    this.locked = false;
    this.saveToDisk();
    return this.getLockStatus();
  }

  async disableLockWithSystemAuth(): Promise<PrivacyLockStatus> {
    if (!this.prefs.lockEnabled || !this.prefs.lockSaltHex || !this.prefs.lockHashHex) {
      this.prefs.lockEnabled = false;
      this.locked = false;
      this.saveToDisk();
      return this.getLockStatus();
    }

    await this.verifySystemAuth(tMain('authPrompt.disableLock'));

    this.prefs.lockEnabled = false;
    delete this.prefs.lockSaltHex;
    delete this.prefs.lockHashHex;
    this.locked = false;
    this.saveToDisk();
    return this.getLockStatus();
  }

  verifyCurrentPassword(password?: string): void {
    if (!this.prefs.lockEnabled || !this.prefs.lockSaltHex || !this.prefs.lockHashHex) {
      return;
    }
    if (!password || !verifyLockPassword(password, this.prefs.lockSaltHex, this.prefs.lockHashHex)) {
      throw new ServiceError(
        401,
        'INVALID_PASSWORD',
        'Current passcode is incorrect; cannot clear local data',
        { reason: 'clear_data_mismatch' },
      );
    }
  }

  resetToDefaults(options?: { preserveLocale?: boolean }): {
    preferences: DesktopPreferences;
    lockStatus: PrivacyLockStatus;
  } {
    const preservedLocale = options?.preserveLocale ? this.prefs.locale : this.defaultPrefs.locale;
    this.prefs = { ...this.defaultPrefs, locale: preservedLocale };
    this.locked = false;
    if (options?.preserveLocale && preservedLocale !== this.defaultPrefs.locale) {
      this.saveToDisk();
    } else {
      try {
        fs.rmSync(this.prefsFilePath, { force: true });
      } catch {
        // Ignore file removal errors
      }
    }
    return {
      preferences: this.getPreferences(),
      lockStatus: this.getLockStatus(),
    };
  }
}
