import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { systemPreferences } from 'electron';
import { ServiceError } from './attachment-service.js';
import type { TouchIdProvider } from './privacy-service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface HelperCheckResult {
  systemAuthAvailable: boolean;
  biometricsAvailable: boolean;
  biometryType: string;
}

function resolveMacOsAuthHelperPath(): string | null {
  if (process.platform !== 'darwin') return null;

  const candidates = [
    path.join(process.resourcesPath || '', 'bin', 'airnote-macos-auth'),
    path.resolve(__dirname, '..', '..', '..', '..', 'build', 'airnote-macos-auth'),
    path.resolve(__dirname, '..', '..', '..', 'build', 'airnote-macos-auth'),
    path.resolve(process.cwd(), 'build', 'airnote-macos-auth'),
  ];

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function runHelperCheck(helperPath: string): HelperCheckResult | null {
  try {
    const stdout = execFileSync(helperPath, ['check'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!stdout) return null;
    const parsed = JSON.parse(stdout) as Partial<HelperCheckResult>;
    return {
      systemAuthAvailable: Boolean(parsed.systemAuthAvailable),
      biometricsAvailable: Boolean(parsed.biometricsAvailable),
      biometryType: typeof parsed.biometryType === 'string' ? parsed.biometryType : 'none',
    };
  } catch {
    return null;
  }
}

function runHelperAuth(helperPath: string, reason: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      helperPath,
      ['auth', reason],
      {
        encoding: 'utf8',
        timeout: 120_000,
      },
      (err, _stdout, stderr) => {
        if (!err) {
          resolve();
          return;
        }
        const detail = (stderr || '').trim();
        const exitCode = typeof (err as NodeJS.ErrnoException & { code?: number | string }).code === 'number'
          ? (err as NodeJS.ErrnoException & { code?: number }).code
          : undefined;

        if (exitCode === 3 || detail.startsWith('CANCELLED:')) {
          reject(new ServiceError(401, 'SYSTEM_AUTH_CANCELLED', 'System authentication cancelled'));
          return;
        }
        if (exitCode === 2 || detail.startsWith('UNAVAILABLE:')) {
          reject(
            new ServiceError(
              400,
              'SYSTEM_AUTH_UNAVAILABLE',
              'System authentication is not available on this device',
            ),
          );
          return;
        }
        reject(new ServiceError(401, 'SYSTEM_AUTH_FAILED', 'System authentication failed'));
      },
    );
  });
}

export function createMacOsSystemAuthProvider(): TouchIdProvider {
  const canPromptTouchID = (): boolean => {
    if (process.platform !== 'darwin') return false;
    try {
      if (
        typeof systemPreferences.canPromptTouchID === 'function' &&
        systemPreferences.canPromptTouchID()
      ) {
        return true;
      }
    } catch {
      // Fallback to helper check
    }
    const helperPath = resolveMacOsAuthHelperPath();
    if (!helperPath) return false;
    return Boolean(runHelperCheck(helperPath)?.biometricsAvailable);
  };

  const canPromptSystemAuth = (): boolean => {
    if (process.platform !== 'darwin') return false;
    const helperPath = resolveMacOsAuthHelperPath();
    if (helperPath) {
      const check = runHelperCheck(helperPath);
      if (check) return check.systemAuthAvailable;
    }
    return canPromptTouchID();
  };

  const promptTouchID = (reason: string): Promise<void> =>
    systemPreferences.promptTouchID(reason);

  const promptSystemAuth = async (reason: string): Promise<void> => {
    if (process.platform !== 'darwin') {
      throw new ServiceError(
        400,
        'SYSTEM_AUTH_UNAVAILABLE',
        'System authentication is not supported on this platform',
      );
    }
    const helperPath = resolveMacOsAuthHelperPath();
    if (helperPath) {
      await runHelperAuth(helperPath, reason);
      return;
    }
    if (canPromptTouchID()) {
      try {
        await promptTouchID(reason);
        return;
      } catch {
        throw new ServiceError(
          401,
          'SYSTEM_AUTH_CANCELLED',
          'Touch ID verification failed or was cancelled',
        );
      }
    }
    throw new ServiceError(
      400,
      'SYSTEM_AUTH_UNAVAILABLE',
      'System authentication is not available on this device',
    );
  };

  return {
    canPromptTouchID,
    promptTouchID,
    canPromptSystemAuth,
    promptSystemAuth,
  };
}
