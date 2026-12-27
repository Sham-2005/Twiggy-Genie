import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type AuthResponse,
  type AuthUserSummary,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import {
  clearRefreshTokenCookie,
  getRefreshTokenFromCookie,
  setRefreshTokenCookie,
  type CookieSameSite,
} from '../security/cookies.js';
import type { AuthService } from '../services/auth.service.js';
import { extractRequestMeta } from './request-meta.js';

const registerSchema = z
  .object({
    email: z.email().max(254),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(128, 'Password must not exceed 128 characters.'),
    fullName: z.string().trim().min(1).max(120),
  })
  .strict();

const loginSchema = z
  .object({
    email: z.email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

const refreshSchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters long.')
      .max(128, 'New password must not exceed 128 characters.'),
  })
  .strict();

const deleteAccountSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    confirmation: z.literal('DELETE', {
      error: 'Type DELETE to confirm account deletion.',
    }),
  })
  .strict();

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler,
  isProduction: boolean,
  onAccountDeleted?: (userId: string) => void,
  cookieSameSite?: CookieSameSite,
): Router {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const { response, refreshExpiresAt } = await authService.register(
        body,
        extractRequestMeta(req),
      );
      setRefreshTokenCookie(
        res,
        response.tokens.refreshToken,
        refreshExpiresAt,
        isProduction,
        cookieSameSite,
      );
      const payload: ApiResponse<AuthResponse> = {
        success: true,
        data: response,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const { response, refreshExpiresAt } = await authService.login(body, extractRequestMeta(req));
      setRefreshTokenCookie(
        res,
        response.tokens.refreshToken,
        refreshExpiresAt,
        isProduction,
        cookieSameSite,
      );
      const payload: ApiResponse<AuthResponse> = {
        success: true,
        data: response,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/refresh', async (req, res, next) => {
    try {
      const body = refreshSchema.parse(req.body ?? {});
      const token = body.refreshToken ?? getRefreshTokenFromCookie(req);
      if (!token) {
        throw new HttpError(
          HTTP_STATUS.UNAUTHORIZED,
          'MISSING_REFRESH_TOKEN',
          'Refresh token is required.',
        );
      }

      const { response, refreshExpiresAt } = await authService.refresh(
        token,
        extractRequestMeta(req),
      );
      setRefreshTokenCookie(
        res,
        response.tokens.refreshToken,
        refreshExpiresAt,
        isProduction,
        cookieSameSite,
      );
      const payload: ApiResponse<AuthResponse> = {
        success: true,
        data: response,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const body = refreshSchema.parse(req.body ?? {});
      const token = body.refreshToken ?? getRefreshTokenFromCookie(req);
      await authService.logout(token, req.auth?.userId ?? null, extractRequestMeta(req));
      clearRefreshTokenCookie(res, isProduction, cookieSameSite);
      const payload: ApiResponse<{ loggedOut: true }> = {
        success: true,
        data: { loggedOut: true },
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      if (!req.auth) {
        throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication required.');
      }
      const user = await authService.getCurrentUser(req.auth.userId);
      const payload: ApiResponse<AuthUserSummary> = {
        success: true,
        data: user,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      if (!req.auth) {
        throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication required.');
      }
      const body = changePasswordSchema.parse(req.body);
      const result = await authService.changePassword(
        req.auth.userId,
        body,
        extractRequestMeta(req),
      );
      clearRefreshTokenCookie(res, isProduction, cookieSameSite);
      const payload: ApiResponse<typeof result> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/logout-all', requireAuth, async (req, res, next) => {
    try {
      if (!req.auth) {
        throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication required.');
      }
      const result = await authService.logoutAll(req.auth.userId, extractRequestMeta(req));
      clearRefreshTokenCookie(res, isProduction, cookieSameSite);
      const payload: ApiResponse<typeof result> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/delete-account', requireAuth, async (req, res, next) => {
    try {
      if (!req.auth) {
        throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication required.');
      }
      const body = deleteAccountSchema.parse(req.body);
      const userId = req.auth.userId;
      const result = await authService.deleteAccount(
        userId,
        { currentPassword: body.currentPassword },
        extractRequestMeta(req),
      );
      onAccountDeleted?.(userId);
      clearRefreshTokenCookie(res, isProduction, cookieSameSite);
      const payload: ApiResponse<typeof result> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
