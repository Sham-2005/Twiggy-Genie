import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { AnalyticsService } from '../services/analytics.service.js';

// Client-supplied userId is deliberately ignored (strict schema allows only date range controls).
const rangeQuerySchema = z.object({
  preset: z.enum(['week', 'month', 'year', 'all']).optional(),
  from: z.string().trim().min(4).max(40).optional(),
  to: z.string().trim().min(4).max(40).optional(),
});

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

function parseRange(query: unknown) {
  const parsed = rangeQuerySchema.parse(query);
  return {
    ...(parsed.preset !== undefined ? { preset: parsed.preset } : {}),
    ...(parsed.from !== undefined ? { from: parsed.from } : {}),
    ...(parsed.to !== undefined ? { to: parsed.to } : {}),
  };
}

export function createAnalyticsRouter(
  analyticsService: AnalyticsService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/overview', async (req, res, next) => {
    try {
      const data = await analyticsService.getOverview(
        requireUserId(req.auth?.userId),
        parseRange(req.query),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/orders', async (req, res, next) => {
    try {
      const data = await analyticsService.getOrdersAnalytics(
        requireUserId(req.auth?.userId),
        parseRange(req.query),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/spending', async (req, res, next) => {
    try {
      const data = await analyticsService.getSpendingAnalytics(
        requireUserId(req.auth?.userId),
        parseRange(req.query),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/cuisines', async (req, res, next) => {
    try {
      const data = await analyticsService.getCuisineAnalytics(
        requireUserId(req.auth?.userId),
        parseRange(req.query),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/preferences', async (req, res, next) => {
    try {
      const data = await analyticsService.getPreferencesAnalytics(
        requireUserId(req.auth?.userId),
        parseRange(req.query),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/insights', async (req, res, next) => {
    try {
      const data = await analyticsService.getInsights(
        requireUserId(req.auth?.userId),
        parseRange(req.query),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createPersonalizationRouter(
  analyticsService: AnalyticsService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/profile', async (req, res, next) => {
    try {
      const data = await analyticsService.getPersonalizationProfile(
        requireUserId(req.auth?.userId),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/explanations', async (req, res, next) => {
    try {
      const data = await analyticsService.getPersonalizationExplanations(
        requireUserId(req.auth?.userId),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
