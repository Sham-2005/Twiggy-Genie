import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { RecommendationRequestContext } from '@twiggy/recommendation-engine';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { RecommendationService } from '../services/recommendation.service.js';
import { booleanQuerySchema, csvListSchema, safeIdParamSchema } from './commerce-schemas.js';
import { extractRequestMeta } from './request-meta.js';

const recQuerySchema = z.object({
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  mealSlot: z.enum(['breakfast', 'lunch', 'snacks', 'dinner', 'late_night', 'any']).optional(),
  season: z.enum(['summer', 'monsoon', 'winter']).optional(),
  timezone: z.string().trim().max(64).optional(),
  maxBudget: z.coerce.number().int().min(1).max(100_000).optional(),
  maxDeliveryMinutes: z.coerce.number().int().min(5).max(180).optional(),
  weather: z.enum(['hot', 'rainy', 'cold', 'clear']).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  spiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  dietaryOverride: z.enum(['veg', 'vegan', 'egg', 'nonveg', 'jain']).optional(),
  excludeAllergens: csvListSchema.optional(),
  quickDelivery: booleanQuerySchema.optional(),
  personalizationStrength: z.coerce.number().min(0).max(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

const trendingQuerySchema = z.object({
  city: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

const feedbackSchema = z
  .object({
    targetType: z.enum(['DISH', 'RESTAURANT', 'PREFERENCES']),
    targetId: safeIdParamSchema.default('preferences'),
    action: z.enum(['LIKE', 'DISLIKE', 'FAVOURITE', 'UNFAVOURITE', 'DISMISS', 'RESET']),
  })
  .strict();

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

function toRecContext(parsed: z.infer<typeof recQuerySchema>): RecommendationRequestContext {
  const ctx: RecommendationRequestContext = {
    limit: parsed.limit,
  };
  if (parsed.city !== undefined) (ctx as { city?: string }).city = parsed.city;
  if (parsed.cuisine !== undefined) (ctx as { cuisine?: string }).cuisine = parsed.cuisine;
  if (parsed.mealSlot !== undefined)
    (ctx as { mealSlot?: typeof parsed.mealSlot }).mealSlot = parsed.mealSlot;
  if (parsed.season !== undefined)
    (ctx as { season?: typeof parsed.season }).season = parsed.season;
  if (parsed.timezone !== undefined) (ctx as { timezone?: string }).timezone = parsed.timezone;
  if (parsed.lat !== undefined && parsed.lng !== undefined) {
    (ctx as { lat?: number }).lat = parsed.lat;
    (ctx as { lng?: number }).lng = parsed.lng;
  }
  if (parsed.maxBudget !== undefined) (ctx as { maxBudget?: number }).maxBudget = parsed.maxBudget;
  if (parsed.maxDeliveryMinutes !== undefined) {
    (ctx as { maxDeliveryMinutes?: number }).maxDeliveryMinutes = parsed.maxDeliveryMinutes;
  }
  if (parsed.weather !== undefined)
    (ctx as { weather?: typeof parsed.weather }).weather = parsed.weather;
  if (parsed.spiceLevel !== undefined)
    (ctx as { spiceLevel?: number }).spiceLevel = parsed.spiceLevel;
  if (parsed.dietaryOverride !== undefined) {
    (ctx as { dietaryOverride?: typeof parsed.dietaryOverride }).dietaryOverride =
      parsed.dietaryOverride;
  }
  if (parsed.excludeAllergens !== undefined && parsed.excludeAllergens.length > 0) {
    (ctx as { excludeAllergens?: readonly string[] }).excludeAllergens = parsed.excludeAllergens;
  }
  if (parsed.quickDelivery !== undefined) {
    (ctx as { quickDelivery?: boolean }).quickDelivery = parsed.quickDelivery;
  }
  if (parsed.personalizationStrength !== undefined) {
    (ctx as { personalizationStrength?: number }).personalizationStrength =
      parsed.personalizationStrength;
  }
  return ctx;
}

export function createRecommendationsRouter(
  recService: RecommendationService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const parsed = recQuerySchema.parse(req.query);
      const data = await recService.getRecommendations(
        requireUserId(req.auth?.userId),
        toRecContext(parsed),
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

  router.get('/dishes', async (req, res, next) => {
    try {
      const parsed = recQuerySchema.parse(req.query);
      const data = await recService.getDishRecommendations(
        requireUserId(req.auth?.userId),
        toRecContext(parsed),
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

  router.get('/restaurants', async (req, res, next) => {
    try {
      const parsed = recQuerySchema.parse(req.query);
      const data = await recService.getRestaurantRecommendations(
        requireUserId(req.auth?.userId),
        toRecContext(parsed),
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

  router.get('/trending', async (req, res, next) => {
    try {
      const parsed = trendingQuerySchema.parse(req.query);
      const input: { city?: string; limit: number } = { limit: parsed.limit };
      if (parsed.city !== undefined) input.city = parsed.city;

      const data = await recService.getTrending(requireUserId(req.auth?.userId), input);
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

  router.post('/feedback', async (req, res, next) => {
    try {
      const body = feedbackSchema.parse(req.body);
      const data = await recService.recordFeedback(
        requireUserId(req.auth?.userId),
        body,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
