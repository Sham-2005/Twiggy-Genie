import { z } from 'zod';
import type { DishQueryParams } from '../repositories/commerce-contracts.js';

export const booleanQuerySchema = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

export const csvListSchema = z
  .string()
  .max(300)
  .transform((raw) =>
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

export const safeIdParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid identifier format.');

export const dishListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  restaurantId: safeIdParamSchema.optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().int().min(0).max(100_000).optional(),
  maxPrice: z.coerce.number().int().min(0).max(100_000).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  vegType: z.enum(['VEG', 'EGG', 'NONVEG', 'veg', 'egg', 'nonveg']).optional(),
  jainFriendly: booleanQuerySchema.optional(),
  minSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  excludeAllergens: csvListSchema.optional(),
  availableOnly: booleanQuerySchema.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['price', 'rating', 'prepMinutes', 'name']).default('rating'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export function toDishQueryParams(parsed: z.infer<typeof dishListQuerySchema>): DishQueryParams {
  const params: DishQueryParams = {
    page: parsed.page,
    limit: parsed.limit,
    sortBy: parsed.sortBy,
    sortOrder: parsed.sortOrder,
  };
  if (parsed.q !== undefined && parsed.q.length > 0) params.q = parsed.q;
  if (parsed.restaurantId !== undefined) params.restaurantId = parsed.restaurantId;
  if (parsed.city !== undefined) params.city = parsed.city;
  if (parsed.cuisine !== undefined) params.cuisine = parsed.cuisine;
  if (parsed.category !== undefined) params.category = parsed.category;
  if (parsed.minPrice !== undefined) params.minPrice = parsed.minPrice;
  if (parsed.maxPrice !== undefined) params.maxPrice = parsed.maxPrice;
  if (parsed.minRating !== undefined) params.minRating = parsed.minRating;
  if (parsed.vegType !== undefined) {
    params.vegType = parsed.vegType.toUpperCase() as 'VEG' | 'EGG' | 'NONVEG';
  }
  if (parsed.jainFriendly !== undefined) params.jainFriendly = parsed.jainFriendly;
  if (parsed.minSpiceLevel !== undefined) params.minSpiceLevel = parsed.minSpiceLevel;
  if (parsed.maxSpiceLevel !== undefined) params.maxSpiceLevel = parsed.maxSpiceLevel;
  if (parsed.excludeAllergens !== undefined && parsed.excludeAllergens.length > 0) {
    params.excludeAllergens = parsed.excludeAllergens;
  }
  if (parsed.availableOnly !== undefined) params.availableOnly = parsed.availableOnly;
  return params;
}
