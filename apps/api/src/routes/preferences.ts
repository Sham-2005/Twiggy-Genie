import { Router } from 'express';
import { HTTP_STATUS, type ApiResponse, type PreferenceOptionDto } from '@twiggy/shared';
import type { PreferenceCatalogRepository } from '../repositories/contracts.js';

export function createPreferencesRouter(preferencesRepo: PreferenceCatalogRepository): Router {
  const router = Router();

  router.get('/options', async (_req, res, next) => {
    try {
      const [dietaryPreferences, allergies] = await Promise.all([
        preferencesRepo.listDietaryPreferences(),
        preferencesRepo.listAllergies(),
      ]);

      const payload: ApiResponse<{
        dietaryPreferences: PreferenceOptionDto[];
        allergies: PreferenceOptionDto[];
      }> = {
        success: true,
        data: { dietaryPreferences, allergies },
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
