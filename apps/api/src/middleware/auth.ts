import type { RequestHandler } from 'express';
import { HTTP_STATUS, type UserRole } from '@twiggy/shared';
import type { JwtConfig } from '../security/jwt.js';
import { verifyAccessToken } from '../security/jwt.js';
import { HttpError } from './error-handler.js';

export interface AuthContext {
  readonly userId: string;
  readonly email: string;
  readonly role: UserRole;
  readonly tokenId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function createRequireAuth(
  jwtConfig: JwtConfig,
  isUserActive?: (userId: string) => Promise<boolean>,
): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) {
        throw new HttpError(
          HTTP_STATUS.UNAUTHORIZED,
          'UNAUTHORIZED',
          'Missing or invalid authorization header.',
        );
      }

      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new HttpError(
          HTTP_STATUS.UNAUTHORIZED,
          'UNAUTHORIZED',
          'Missing bearer access token.',
        );
      }

      const payload = await verifyAccessToken(token, jwtConfig);
      if (isUserActive) {
        const active = await isUserActive(payload.userId);
        if (!active) {
          throw new HttpError(
            HTTP_STATUS.UNAUTHORIZED,
            'ACCOUNT_DISABLED',
            'Account is inactive or has been deleted.',
          );
        }
      }
      req.auth = {
        userId: payload.userId,
        email: payload.email,
        role: payload.role,
        tokenId: payload.jti,
      };
      next();
    } catch (error) {
      if (error instanceof HttpError) {
        next(error);
        return;
      }
      next(
        new HttpError(
          HTTP_STATUS.UNAUTHORIZED,
          'INVALID_TOKEN',
          'Access token is invalid or expired.',
        ),
      );
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  const allowed = new Set<UserRole>(allowedRoles);
  return (req, _res, next) => {
    if (!req.auth) {
      next(new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.'));
      return;
    }
    if (!allowed.has(req.auth.role)) {
      next(
        new HttpError(
          HTTP_STATUS.FORBIDDEN,
          'FORBIDDEN',
          'You do not have permission to access this resource.',
        ),
      );
      return;
    }
    next();
  };
}
