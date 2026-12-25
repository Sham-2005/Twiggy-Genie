import { Router } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type DishAvailabilityDto,
  type DishDto,
  type PaginatedResponse,
} from '@twiggy/shared';
import type { CommerceService } from '../services/commerce.service.js';
import { dishListQuerySchema, safeIdParamSchema, toDishQueryParams } from './commerce-schemas.js';

const dishIdParamsSchema = z.object({
  dishId: safeIdParamSchema,
});

export function createDishesRouter(commerceService: CommerceService): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const query = dishListQuerySchema.parse(req.query);
      const result = await commerceService.listDishes(toDishQueryParams(query));
      const payload: ApiResponse<PaginatedResponse<DishDto>> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:dishId', async (req, res, next) => {
    try {
      const { dishId } = dishIdParamsSchema.parse(req.params);
      const dish = await commerceService.getDishById(dishId);
      const payload: ApiResponse<DishDto> = {
        success: true,
        data: dish,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:dishId/availability', async (req, res, next) => {
    try {
      const { dishId } = dishIdParamsSchema.parse(req.params);
      const availability = await commerceService.getDishAvailability(dishId);
      const payload: ApiResponse<DishAvailabilityDto> = {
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
