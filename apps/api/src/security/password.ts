import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 12;

/**
 * Hashes a plaintext password using bcrypt with a per-password random salt.
 * Never stores or logs plaintext passwords.
 */
export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/**
 * Verifies a plaintext password against a stored bcrypt hash using bcrypt's constant-time compare.
 */
export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(storedHash)) {
    return Promise.resolve(false);
  }
  return bcrypt.compare(password, storedHash);
}

/**
 * Deterministically hashes a refresh token using SHA-256 before DB storage.
 * Raw refresh tokens are never persisted.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
