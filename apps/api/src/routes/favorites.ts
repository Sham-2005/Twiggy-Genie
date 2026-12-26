import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type FavoriteDishItemDto,
  type FavoriteIdsDto,
  type FavoriteRestaurantItemDto,
  type FavoriteStatusDto,
  type PaginatedResponse,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { FavoritesService } from '../services/favorites.service.js';
import { safeIdParamSchema } from './commerce-schemas.js';

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

export function createFavoritesRouter(
  service: FavoritesService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/ids', async (req, res, next) => {
    try {
      const data = await service.getFavoriteIds(requireUserId(req.auth?.userId));
      const payload: ApiResponse<FavoriteIdsDto> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  // ---- Dishes ----
  router.get('/dishes', async (req, res, next) => {
    try {
      const query = paginationQuerySchema.parse(req.query);
      const data = await service.listFavoriteDishes(requireUserId(req.auth?.userId), query);
      const payload: ApiResponse<PaginatedResponse<FavoriteDishItemDto>> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/dishes/:dishId/status', async (req, res, next) => {
    try {
      const dishId = safeIdParamSchema.parse(req.params.dishId);
      const data = await service.getDishFavoriteStatus(requireUserId(req.auth?.userId), dishId);
      const payload: ApiResponse<FavoriteStatusDto> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/dishes/:dishId', async (req, res, next) => {
    try {
      const dishId = safeIdParamSchema.parse(req.params.dishId);
      const { item, created } = await service.addFavoriteDish(
        requireUserId(req.auth?.userId),
        dishId,
      );
      const payload: ApiResponse<FavoriteDishItemDto> = {
        success: true,
        data: item,
        timestamp: new Date().toISOString(),
      };
      res.status(created ? HTTP_STATUS.CREATED : HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/dishes/:dishId', async (req, res, next) => {
    try {
      const dishId = safeIdParamSchema.parse(req.params.dishId);
      const data = await service.removeFavoriteDish(requireUserId(req.auth?.userId), dishId);
      const payload: ApiResponse<{ removed: boolean; dishId: string }> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  // ---- Restaurants ----
  router.get('/restaurants', async (req, res, next) => {
    try {
      const query = paginationQuerySchema.parse(req.query);
      const data = await service.listFavoriteRestaurants(requireUserId(req.auth?.userId), query);
      const payload: ApiResponse<PaginatedResponse<FavoriteRestaurantItemDto>> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/restaurants/:restaurantId/status', async (req, res, next) => {
    try {
      const restaurantId = safeIdParamSchema.parse(req.params.restaurantId);
      const data = await service.getRestaurantFavoriteStatus(
        requireUserId(req.auth?.userId),
        restaurantId,
      );
      const payload: ApiResponse<FavoriteStatusDto> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/restaurants/:restaurantId', async (req, res, next) => {
    try {
      const restaurantId = safeIdParamSchema.parse(req.params.restaurantId);
      const { item, created } = await service.addFavoriteRestaurant(
        requireUserId(req.auth?.userId),
        restaurantId,
      );
      const payload: ApiResponse<FavoriteRestaurantItemDto> = {
        success: true,
        data: item,
        timestamp: new Date().toISOString(),
      };
      res.status(created ? HTTP_STATUS.CREATED : HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/restaurants/:restaurantId', async (req, res, next) => {
    try {
      const restaurantId = safeIdParamSchema.parse(req.params.restaurantId);
      const data = await service.removeFavoriteRestaurant(
        requireUserId(req.auth?.userId),
        restaurantId,
      );
      const payload: ApiResponse<{ removed: boolean; restaurantId: string }> = {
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
