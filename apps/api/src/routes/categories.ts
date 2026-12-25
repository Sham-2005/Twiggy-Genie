import { Router } from 'express';
import { HTTP_STATUS, type ApiResponse, type FoodCategoryDto } from '@twiggy/shared';
import type { CommerceService } from '../services/commerce.service.js';

export function createCategoriesRouter(commerceService: CommerceService): Router {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const categories = await commerceService.listCategories();
      const payload: ApiResponse<FoodCategoryDto[]> = {
        success: true,
        data: categories,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
