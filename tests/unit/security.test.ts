import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assertAuthEnvConfigured, loadEnv } from '../../apps/api/src/config/env.js';
import {
  resolveCookieSameSite,
  setRefreshTokenCookie,
} from '../../apps/api/src/security/cookies.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  type JwtConfig,
} from '../../apps/api/src/security/jwt.js';
import { hashPassword, hashToken, verifyPassword } from '../../apps/api/src/security/password.js';

const testJwtConfig: JwtConfig = {
  accessSecret: crypto.randomBytes(32).toString('hex'),
  refreshSecret: crypto.randomBytes(32).toString('hex'),
  issuer: 'twiggy-genie-x-test',
  audience: 'twiggy-genie-x-api-test',
  accessExpiresIn: '15m',
  refreshExpiresIn: '7d',
};

describe('Password hashing & token hashing', () => {
  it('hashes passwords with unique salts and verifies in constant time', async () => {
    const plain = 'S3cure!Passphrase#2026';
    const h1 = await hashPassword(plain);
    const h2 = await hashPassword(plain);

    expect(h1).not.toBe(plain);
    expect(h1).not.toBe(h2);
    expect(/^\$2[aby]\$12\$/.test(h1)).toBe(true);
    expect(await verifyPassword(plain, h1)).toBe(true);
    expect(await verifyPassword('wrong-password', h1)).toBe(false);
    expect(await verifyPassword(plain, 'malformed-hash')).toBe(false);
  });

  it('produces deterministic SHA-256 token digests without storing raw token', () => {
    const raw = 'opaque.refresh.token.sample';
    const digest = hashToken(raw);
    expect(digest).toHaveLength(64);
    expect(digest).not.toContain(raw);
    expect(hashToken(raw)).toBe(digest);
  });
});

describe('JWT access and refresh tokens', () => {
  const sampleUser = {
    id: 'user-1',
    email: 'customer@example.com',
    role: 'CUSTOMER' as const,
  };

  it('signs and verifies access and refresh tokens with strict type separation', async () => {
    const access = await signAccessToken(sampleUser, testJwtConfig);
    const refresh = await signRefreshToken(sampleUser, testJwtConfig);

    const verifiedAccess = await verifyAccessToken(access, testJwtConfig);
    expect(verifiedAccess.userId).toBe(sampleUser.id);
    expect(verifiedAccess.role).toBe('CUSTOMER');
    expect(verifiedAccess.typ).toBe('access');

    const verifiedRefresh = await verifyRefreshToken(refresh.token, testJwtConfig);
    expect(verifiedRefresh.userId).toBe(sampleUser.id);
    expect(verifiedRefresh.typ).toBe('refresh');

    // Cross-type token confusion must always fail.
    await expect(verifyAccessToken(refresh.token, testJwtConfig)).rejects.toThrow();
    await expect(verifyRefreshToken(access, testJwtConfig)).rejects.toThrow();
  });

  it('rejects tampered and expired tokens', async () => {
    const access = await signAccessToken(sampleUser, testJwtConfig);
    const tampered = `${access.slice(0, -2)}xx`;
    await expect(verifyAccessToken(tampered, testJwtConfig)).rejects.toThrow();

    const expiredToken = await signAccessToken(sampleUser, {
      ...testJwtConfig,
      accessExpiresIn: '0s',
    });
    await expect(verifyAccessToken(expiredToken, testJwtConfig)).rejects.toThrow();
  });
});

describe('Environment validation for auth secrets', () => {
  it('rejects short secrets and identical access/refresh secrets', () => {
    expect(() => loadEnv({ JWT_ACCESS_SECRET: 'too-short' })).toThrow(/at least 32 characters/);

    const sameSecret = 'a'.repeat(48);
    const env = loadEnv({
      JWT_ACCESS_SECRET: sameSecret,
      JWT_REFRESH_SECRET: sameSecret,
    });
    expect(() => assertAuthEnvConfigured(env)).toThrow(/distinct values/);
  });

  it('supports platform PORT injection and safe cross-origin refresh cookie defaults', () => {
    const prodEnv = loadEnv({ NODE_ENV: 'production', PORT: '10000' });
    expect(prodEnv.PORT).toBe(10000);
    expect(resolveCookieSameSite(false)).toBe('lax');
    expect(resolveCookieSameSite(true)).toBe('none');
    expect(resolveCookieSameSite(true, 'lax')).toBe('lax');

    let capturedOptions: Record<string, unknown> | undefined;
    const mockRes = {
      cookie(_name: string, _val: string, opts: Record<string, unknown>) {
        capturedOptions = opts;
      },
    };
    setRefreshTokenCookie(mockRes as never, 'tok', new Date(Date.now() + 60_000), true);
    expect(capturedOptions?.httpOnly).toBe(true);
    expect(capturedOptions?.sameSite).toBe('none');
    expect(capturedOptions?.secure).toBe(true);
  });
});
