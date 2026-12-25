import { Router } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type DishDto,
  type PaginatedResponse,
  type RestaurantAvailabilityDto,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { RestaurantQueryParams } from '../repositories/commerce-contracts.js';
import type { CommerceService } from '../services/commerce.service.js';
import {
  booleanQuerySchema,
  dishListQuerySchema,
  safeIdParamSchema,
  toDishQueryParams,
} from './commerce-schemas.js';

const restaurantListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  priceBand: z.coerce.number().int().min(1).max(4).optional(),
  minPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  maxPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  availableOnly: booleanQuerySchema.optional(),
  maxDeliveryMinutes: z.coerce.number().int().min(5).max(180).optional(),
  vegOnly: booleanQuerySchema.optional(),
  jainOnly: booleanQuerySchema.optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  maxDistanceKm: z.coerce.number().min(0.1).max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['rating', 'name', 'priceBand', 'distance']).default('rating'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

const nearbyQuerySchema = restaurantListQuerySchema.extend({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

const coordsQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

const restaurantIdParamsSchema = z.object({
  restaurantId: safeIdParamSchema,
});

function toRestaurantQueryParams(
  parsed: z.infer<typeof restaurantListQuerySchema>,
): RestaurantQueryParams {
  const params: RestaurantQueryParams = {
    page: parsed.page,
    limit: parsed.limit,
    sortBy: parsed.sortBy,
    sortOrder: parsed.sortOrder,
  };
  if (parsed.q !== undefined && parsed.q.length > 0) params.q = parsed.q;
  if (parsed.city !== undefined) params.city = parsed.city;
  if (parsed.cuisine !== undefined) params.cuisine = parsed.cuisine;
  if (parsed.minRating !== undefined) params.minRating = parsed.minRating;
  if (parsed.priceBand !== undefined) params.priceBand = parsed.priceBand;
  if (parsed.minPriceBand !== undefined) params.minPriceBand = parsed.minPriceBand;
  if (parsed.maxPriceBand !== undefined) params.maxPriceBand = parsed.maxPriceBand;
  if (parsed.availableOnly !== undefined) params.availableOnly = parsed.availableOnly;
  if (parsed.maxDeliveryMinutes !== undefined) {
    params.maxDeliveryMinutes = parsed.maxDeliveryMinutes;
  }
  if (parsed.vegOnly !== undefined) params.vegOnly = parsed.vegOnly;
  if (parsed.jainOnly !== undefined) params.jainOnly = parsed.jainOnly;
  if (parsed.lat !== undefined) params.lat = parsed.lat;
  if (parsed.lng !== undefined) params.lng = parsed.lng;
  if (parsed.maxDistanceKm !== undefined) params.maxDistanceKm = parsed.maxDistanceKm;
  return params;
}

export function createRestaurantsRouter(commerceService: CommerceService): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const parsed = restaurantListQuerySchema.parse(req.query);
      if ((parsed.lat !== undefined) !== (parsed.lng !== undefined)) {
        throw new HttpError(
          HTTP_STATUS.BAD_REQUEST,
          'INVALID_COORDINATES',
          'Both lat and lng must be provided together.',
        );
      }
      const result = await commerceService.listRestaurants(toRestaurantQueryParams(parsed));
      const payload: ApiResponse<PaginatedResponse<RestaurantSummaryDto>> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  // Must be registered before /:restaurantId
  router.get('/nearby', async (req, res, next) => {
    try {
      const parsed = nearbyQuerySchema.parse(req.query);
      const result = await commerceService.listNearbyRestaurants({
        ...toRestaurantQueryParams(parsed),
        lat: parsed.lat,
        lng: parsed.lng,
      });
      const payload: ApiResponse<PaginatedResponse<RestaurantSummaryDto>> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:restaurantId', async (req, res, next) => {
    try {
      const { restaurantId } = restaurantIdParamsSchema.parse(req.params);
      const coordsParsed = coordsQuerySchema.parse(req.query);
      const coords =
        coordsParsed.lat !== undefined && coordsParsed.lng !== undefined
          ? { lat: coordsParsed.lat, lng: coordsParsed.lng }
          : undefined;
      const restaurant = await commerceService.getRestaurantById(restaurantId, coords);
      const payload: ApiResponse<RestaurantDetailDto> = {
        success: true,
        data: restaurant,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:restaurantId/menu', async (req, res, next) => {
    try {
      const { restaurantId } = restaurantIdParamsSchema.parse(req.params);
      const query = dishListQuerySchema.parse(req.query);
      const menu = await commerceService.getRestaurantMenu(restaurantId, toDishQueryParams(query));
      const payload: ApiResponse<PaginatedResponse<DishDto>> = {
        success: true,
        data: menu,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:restaurantId/availability', async (req, res, next) => {
    try {
      const { restaurantId } = restaurantIdParamsSchema.parse(req.params);
      const availability = await commerceService.getRestaurantAvailability(restaurantId);
      const payload: ApiResponse<RestaurantAvailabilityDto> = {
        success: true,
        data: availability,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
