import { Router } from 'express';
import { z } from 'zod';
import { HTTP_STATUS } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { PreferenceCatalogRepository } from '../repositories/contracts.js';
import type { AuthService } from '../services/auth.service.js';
import type { UserService } from '../services/user.service.js';
import { extractRequestMeta } from './request-meta.js';

const SUPPORTED_EVAL_DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
type EvalDietInput = (typeof SUPPORTED_EVAL_DIETS)[number];

const EVAL_DIET_TO_CATALOG_CODE: Record<EvalDietInput, string> = {
  veg: 'veg',
  jain: 'jain',
  eggetarian: 'egg',
  nonveg: 'nonveg',
};

const evalTokenSchema = z
  .object({
    diet: z
      .string()
      .trim()
      .transform((value) => value.toLowerCase())
      .pipe(z.enum(SUPPORTED_EVAL_DIETS)),
    allergens: z
      .array(
        z
          .string()
          .trim()
          .transform((value) => value.toLowerCase())
          .pipe(
            z
              .string()
              .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Allergen code contains invalid characters.'),
          ),
      )
      .max(20)
      .default([]),
    city: z
      .string()
      .trim()
      .min(2, 'City must be at least 2 characters.')
      .max(80, 'City must not exceed 80 characters.')
      .regex(/^[A-Za-z][A-Za-z .'-]*$/, 'City contains invalid characters.'),
    budget: z.number().int().min(1).max(100_000),
  })
  .strict();

export function createEvalRouter(
  authService: AuthService,
  userService: UserService,
  preferencesRepo: PreferenceCatalogRepository,
): Router {
  const router = Router();

  // Official evaluator contract: returns strictly { "token": "<access-token>" }
  // without minting, setting, or exposing any refresh token or secret.
  router.post('/token', async (req, res, next) => {
    try {
      const body = evalTokenSchema.parse(req.body);
      const mappedDietCode = EVAL_DIET_TO_CATALOG_CODE[body.diet];
      const normalizedAllergens = [...new Set(body.allergens)];

      // Pre-validate against the preference catalog before creating any user row
      // so invalid inputs never leave orphaned accounts.
      const matchedDiets = await preferencesRepo.findDietaryPreferencesByCodes([mappedDietCode]);
      if (matchedDiets.length !== 1) {
        throw new HttpError(
          HTTP_STATUS.BAD_REQUEST,
          'UNKNOWN_DIETARY_PREFERENCE',
          `Dietary preference "${mappedDietCode}" is not configured.`,
        );
      }

      if (normalizedAllergens.length > 0) {
        const matchedAllergens = await preferencesRepo.findAllergiesByCodes(normalizedAllergens);
        if (matchedAllergens.length !== normalizedAllergens.length) {
          const found = new Set(matchedAllergens.map((item) => item.code));
          const unknown = normalizedAllergens.filter((code) => !found.has(code));
          throw new HttpError(
            HTTP_STATUS.BAD_REQUEST,
            'UNKNOWN_ALLERGY',
            `Unknown allergen code(s): ${unknown.join(', ')}`,
          );
        }
      }

      const meta = extractRequestMeta(req);
      const { user, accessToken } = await authService.registerEvaluationAccount(
        {
          diet: body.diet,
          allergenCount: normalizedAllergens.length,
          city: body.city,
          budget: body.budget,
        },
        meta,
      );

      await userService.updateProfile(
        user.id,
        { preferredCity: body.city, budgetMax: body.budget },
        meta,
      );
      await userService.replaceDietaryPreferences(user.id, [mappedDietCode], meta);
      if (normalizedAllergens.length > 0) {
        await userService.replaceAllergies(
          user.id,
          normalizedAllergens.map((code) => ({ code, severity: 'SEVERE' as const })),
          meta,
        );
      }

      res.status(HTTP_STATUS.OK).json({ token: accessToken });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
