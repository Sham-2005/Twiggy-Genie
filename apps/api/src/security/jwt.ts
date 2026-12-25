import crypto from 'node:crypto';
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { UserRole } from '@twiggy/shared';

export type TokenType = 'access' | 'refresh';

export interface VerifiedTokenPayload {
  userId: string;
  email: string;
  role: UserRole;
  typ: TokenType;
  jti: string;
  exp: number;
}

export interface JwtConfig {
  accessSecret: string;
  refreshSecret: string;
  issuer: string;
  audience: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
}

const VALID_ROLES = new Set<UserRole>(['CUSTOMER', 'RESTAURANT_OWNER', 'ADMIN', 'AGENT']);

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match?.[1] || !match[2]) {
    throw new Error(`Invalid duration format: "${duration}"`);
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier =
    unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
  return amount * multiplier;
}

export async function signAccessToken(
  user: { id: string; email: string; role: UserRole },
  config: JwtConfig,
): Promise<string> {
  return new SignJWT({ email: user.email, role: user.role, typ: 'access' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setJti(crypto.randomUUID())
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setIssuedAt()
    .setExpirationTime(config.accessExpiresIn)
    .sign(encodeSecret(config.accessSecret));
}

export async function signRefreshToken(
  user: { id: string; email: string; role: UserRole },
  config: JwtConfig,
): Promise<{ token: string; jti: string; expiresAt: Date }> {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + parseDurationToMs(config.refreshExpiresIn));

  const token = await new SignJWT({ email: user.email, role: user.role, typ: 'refresh' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setJti(jti)
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setIssuedAt()
    .setExpirationTime(config.refreshExpiresIn)
    .sign(encodeSecret(config.refreshSecret));

  return { token, jti, expiresAt };
}

function validateClaims(payload: JWTPayload, expectedType: TokenType): VerifiedTokenPayload {
  if (payload.typ !== expectedType) {
    throw new Error('Invalid token type.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new Error('Missing token subject.');
  }
  if (typeof payload.email !== 'string' || payload.email.length === 0) {
    throw new Error('Missing token email.');
  }
  if (typeof payload.role !== 'string' || !VALID_ROLES.has(payload.role as UserRole)) {
    throw new Error('Invalid token role.');
  }
  if (typeof payload.jti !== 'string' || payload.jti.length === 0) {
    throw new Error('Missing token identifier.');
  }
  if (typeof payload.exp !== 'number') {
    throw new Error('Missing token expiration.');
  }

  return {
    userId: payload.sub,
    email: payload.email,
    role: payload.role as UserRole,
    typ: expectedType,
    jti: payload.jti,
    exp: payload.exp,
  };
}

export async function verifyAccessToken(
  token: string,
  config: JwtConfig,
): Promise<VerifiedTokenPayload> {
  const { payload } = await jwtVerify(token, encodeSecret(config.accessSecret), {
    algorithms: ['HS256'],
    issuer: config.issuer,
    audience: config.audience,
  });
  return validateClaims(payload, 'access');
}

export async function verifyRefreshToken(
  token: string,
  config: JwtConfig,
): Promise<VerifiedTokenPayload> {
  const { payload } = await jwtVerify(token, encodeSecret(config.refreshSecret), {
    algorithms: ['HS256'],
    issuer: config.issuer,
    audience: config.audience,
  });
  return validateClaims(payload, 'refresh');
}
