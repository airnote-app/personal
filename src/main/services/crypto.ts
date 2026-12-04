import crypto from 'node:crypto';

export function generateId(): string {
  return crypto.randomUUID();
}

export function hashLockPassword(password: string): { saltHex: string; hashHex: string } {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
  };
}

export function verifyLockPassword(password: string, saltHex: string, hashHex: string): boolean {
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  if (salt.length !== 16 || expected.length !== 32) return false;
  const actual = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}
