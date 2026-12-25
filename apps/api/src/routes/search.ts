import { Router } from 'express';
import { z } from 'zod';
import { HTTP_STATUS, type ApiResponse, type UnifiedSearchResultDto } from '@twiggy/shared';
import type { CommerceService, UnifiedSearchParams } from '../services/commerce.service.js';
import { booleanQuerySchema, csvListSchema } from './commerce-schemas.js';

const searchQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  vegType: z.enum(['VEG', 'EGG', 'NONVEG', 'veg', 'egg', 'nonveg']).optional(),
  jainFriendly: booleanQuerySchema.optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  minPrice: z.coerce.number().int().min(0).max(100_000).optional(),
  maxPrice: z.coerce.number().int().min(0).max(100_000).optional(),
  excludeAllergens: csvListSchema.optional(),
  availableOnly: booleanQuerySchema.optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export function createSearchRouter(commerceService: CommerceService): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const parsed = searchQuerySchema.parse(req.query);
      const params: UnifiedSearchParams = {
        page: parsed.page,
        limit: parsed.limit,
      };
      if (parsed.q !== undefined && parsed.q.length > 0) params.q = parsed.q;
      if (parsed.city !== undefined) params.city = parsed.city;
      if (parsed.cuisine !== undefined) params.cuisine = parsed.cuisine;
      if (parsed.vegType !== undefined) {
        params.vegType = parsed.vegType.toUpperCase() as 'VEG' | 'EGG' | 'NONVEG';
      }
      if (parsed.jainFriendly !== undefined) params.jainFriendly = parsed.jainFriendly;
      if (parsed.minRating !== undefined) params.minRating = parsed.minRating;
      if (parsed.minPrice !== undefined) params.minPrice = parsed.minPrice;
      if (parsed.maxPrice !== undefined) params.maxPrice = parsed.maxPrice;
      if (parsed.excludeAllergens !== undefined && parsed.excludeAllergens.length > 0) {
        params.excludeAllergens = parsed.excludeAllergens;
      }
      if (parsed.availableOnly !== undefined) params.availableOnly = parsed.availableOnly;
      if (parsed.lat !== undefined && parsed.lng !== undefined) {
        params.lat = parsed.lat;
        params.lng = parsed.lng;
      }

      const result = await commerceService.search(params);
      const payload: ApiResponse<UnifiedSearchResultDto> = {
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
