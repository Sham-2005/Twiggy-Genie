import type { Request, Response } from 'express';

export const REFRESH_COOKIE_NAME = 'twiggy_refresh_token' as const;

export function parseCookies(cookieHeader: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      map.set(key, decodeURIComponent(rawValue));
    } catch {
      map.set(key, rawValue);
    }
  }
  return map;
}

export function getRefreshTokenFromCookie(req: Request): string | undefined {
  return parseCookies(req.headers.cookie).get(REFRESH_COOKIE_NAME);
}

export type CookieSameSite = 'lax' | 'strict' | 'none';

export function resolveCookieSameSite(
  isProduction: boolean,
  override?: CookieSameSite,
): CookieSameSite {
  return override ?? (isProduction ? 'none' : 'lax');
}

export function setRefreshTokenCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  isProduction: boolean,
  sameSiteOverride?: CookieSameSite,
): void {
  const sameSite = resolveCookieSameSite(isProduction, sameSiteOverride);
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction || sameSite === 'none',
    sameSite,
    path: '/api/v1/auth',
    expires: expiresAt,
  });
}

export function clearRefreshTokenCookie(
  res: Response,
  isProduction: boolean,
  sameSiteOverride?: CookieSameSite,
): void {
  const sameSite = resolveCookieSameSite(isProduction, sameSiteOverride);
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProduction || sameSite === 'none',
    sameSite,
    path: '/api/v1/auth',
  });
}
