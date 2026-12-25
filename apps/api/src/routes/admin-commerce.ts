import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type DishDto,
  type FoodCategoryDto,
  type RestaurantDetailDto,
} from '@twiggy/shared';
import { requireRole } from '../middleware/auth.js';
import { HttpError } from '../middleware/error-handler.js';
import type {
  CreateCategoryInput,
  CreateDishInput,
  CreateRestaurantInput,
  UpdateCategoryInput,
  UpdateDishInput,
  UpdateRestaurantInput,
} from '../repositories/commerce-contracts.js';
import type { AdminCommerceService } from '../services/admin-commerce.service.js';
import { safeIdParamSchema } from './commerce-schemas.js';
import { extractRequestMeta } from './request-meta.js';

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm time format.');

const hourSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    openTime: timeSchema,
    closeTime: timeSchema,
    closesNextDay: z.boolean().default(false),
    isClosed: z.boolean().default(false),
  })
  .strict();

const createRestaurantSchema = z
  .object({
    id: safeIdParamSchema,
    name: z.string().trim().min(1).max(160),
    city: z.string().trim().min(1).max(80),
    cuisine: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(1000),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    rating: z.number().min(0).max(5).default(4),
    openHoursRaw: z
      .string()
      .regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/)
      .default('10:00-23:00'),
    isOpen: z.boolean().default(true),
    priceBand: z.number().int().min(1).max(4).default(2),
    categoryId: z.string().uuid().nullable().optional(),
    hours: z.array(hourSchema).max(7).optional(),
  })
  .strict();

const updateRestaurantSchema = createRestaurantSchema
  .omit({ id: true, hours: true })
  .partial()
  .strict();

const restaurantAvailabilitySchema = z
  .object({
    isOpen: z.boolean(),
    hours: z.array(hourSchema).max(7).optional(),
  })
  .strict();

const createDishSchema = z
  .object({
    id: safeIdParamSchema,
    restaurantId: safeIdParamSchema,
    categoryId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000).nullable().optional(),
    imageUrl: z.string().url().max(500).nullable().optional(),
    vegType: z.enum(['VEG', 'EGG', 'NONVEG']),
    jainFriendly: z.boolean().default(false),
    spiceLevel: z.number().int().min(0).max(5),
    price: z.number().int().min(1).max(100_000),
    prepMinutes: z.number().int().min(1).max(180),
    rating: z.number().min(0).max(5).default(4),
    isAvailable: z.boolean().default(true),
    allergenCodes: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    ingredients: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(100),
            isOptional: z.boolean().default(false),
            isAllergenSource: z.boolean().default(false),
          })
          .strict(),
      )
      .max(50)
      .optional(),
  })
  .strict();

const updateDishSchema = createDishSchema
  .omit({ id: true, restaurantId: true, allergenCodes: true, ingredients: true })
  .partial()
  .strict();

const dishPriceSchema = z
  .object({
    price: z.number().int().min(1).max(100_000),
  })
  .strict();

const dishAvailabilitySchema = z
  .object({
    isAvailable: z.boolean(),
  })
  .strict();

const createCategorySchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[a-z0-9-]+$/),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(400).nullable().optional(),
  })
  .strict();

const updateCategorySchema = createCategorySchema.partial().strict();

function requireActorId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

export function createAdminCommerceRouter(
  adminService: AdminCommerceService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN'));

  router.post('/restaurants', async (req, res, next) => {
    try {
      const parsed = createRestaurantSchema.parse(req.body);
      const input: CreateRestaurantInput = {
        id: parsed.id,
        name: parsed.name,
        city: parsed.city,
        cuisine: parsed.cuisine,
        description: parsed.description,
        lat: parsed.lat,
        lng: parsed.lng,
        rating: parsed.rating,
        openHoursRaw: parsed.openHoursRaw,
        isOpen: parsed.isOpen,
        priceBand: parsed.priceBand,
      };
      if (parsed.categoryId !== undefined) input.categoryId = parsed.categoryId;
      if (parsed.hours !== undefined) input.hours = parsed.hours;

      const created = await adminService.createRestaurant(
        requireActorId(req.auth?.userId),
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<RestaurantDetailDto> = {
        success: true,
        data: created,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/restaurants/:restaurantId', async (req, res, next) => {
    try {
      const restaurantId = safeIdParamSchema.parse(req.params.restaurantId);
      const parsed = updateRestaurantSchema.parse(req.body);
      const input: UpdateRestaurantInput = {};
      if (parsed.name !== undefined) input.name = parsed.name;
      if (parsed.city !== undefined) input.city = parsed.city;
      if (parsed.cuisine !== undefined) input.cuisine = parsed.cuisine;
      if (parsed.description !== undefined) input.description = parsed.description;
      if (parsed.lat !== undefined) input.lat = parsed.lat;
      if (parsed.lng !== undefined) input.lng = parsed.lng;
      if (parsed.rating !== undefined) input.rating = parsed.rating;
      if (parsed.openHoursRaw !== undefined) input.openHoursRaw = parsed.openHoursRaw;
      if (parsed.isOpen !== undefined) input.isOpen = parsed.isOpen;
      if (parsed.priceBand !== undefined) input.priceBand = parsed.priceBand;
      if (parsed.categoryId !== undefined) input.categoryId = parsed.categoryId;

      const updated = await adminService.updateRestaurant(
        requireActorId(req.auth?.userId),
        restaurantId,
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<RestaurantDetailDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/restaurants/:restaurantId/availability', async (req, res, next) => {
    try {
      const restaurantId = safeIdParamSchema.parse(req.params.restaurantId);
      const parsed = restaurantAvailabilitySchema.parse(req.body);
      const updated = await adminService.updateRestaurantAvailability(
        requireActorId(req.auth?.userId),
        restaurantId,
        parsed.isOpen,
        parsed.hours,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<RestaurantDetailDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/dishes', async (req, res, next) => {
    try {
      const parsed = createDishSchema.parse(req.body);
      const input: CreateDishInput = {
        id: parsed.id,
        restaurantId: parsed.restaurantId,
        name: parsed.name,
        vegType: parsed.vegType,
        jainFriendly: parsed.jainFriendly,
        spiceLevel: parsed.spiceLevel,
        price: parsed.price,
        prepMinutes: parsed.prepMinutes,
        rating: parsed.rating,
        isAvailable: parsed.isAvailable,
      };
      if (parsed.categoryId !== undefined) input.categoryId = parsed.categoryId;
      if (parsed.description !== undefined) input.description = parsed.description;
      if (parsed.imageUrl !== undefined) input.imageUrl = parsed.imageUrl;
      if (parsed.allergenCodes !== undefined) input.allergenCodes = parsed.allergenCodes;
      if (parsed.ingredients !== undefined) input.ingredients = parsed.ingredients;

      const created = await adminService.createDish(
        requireActorId(req.auth?.userId),
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<DishDto> = {
        success: true,
        data: created,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/dishes/:dishId', async (req, res, next) => {
    try {
      const dishId = safeIdParamSchema.parse(req.params.dishId);
      const parsed = updateDishSchema.parse(req.body);
      const input: UpdateDishInput = {};
      if (parsed.categoryId !== undefined) input.categoryId = parsed.categoryId;
      if (parsed.name !== undefined) input.name = parsed.name;
      if (parsed.description !== undefined) input.description = parsed.description;
      if (parsed.imageUrl !== undefined) input.imageUrl = parsed.imageUrl;
      if (parsed.vegType !== undefined) input.vegType = parsed.vegType;
      if (parsed.jainFriendly !== undefined) input.jainFriendly = parsed.jainFriendly;
      if (parsed.spiceLevel !== undefined) input.spiceLevel = parsed.spiceLevel;
      if (parsed.price !== undefined) input.price = parsed.price;
      if (parsed.prepMinutes !== undefined) input.prepMinutes = parsed.prepMinutes;
      if (parsed.rating !== undefined) input.rating = parsed.rating;
      if (parsed.isAvailable !== undefined) input.isAvailable = parsed.isAvailable;

      const updated = await adminService.updateDish(
        requireActorId(req.auth?.userId),
        dishId,
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<DishDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/dishes/:dishId/price', async (req, res, next) => {
    try {
      const dishId = safeIdParamSchema.parse(req.params.dishId);
      const { price } = dishPriceSchema.parse(req.body);
      const updated = await adminService.updateDishPrice(
        requireActorId(req.auth?.userId),
        dishId,
        price,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<DishDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/dishes/:dishId/availability', async (req, res, next) => {
    try {
      const dishId = safeIdParamSchema.parse(req.params.dishId);
      const { isAvailable } = dishAvailabilitySchema.parse(req.body);
      const updated = await adminService.updateDishAvailability(
        requireActorId(req.auth?.userId),
        dishId,
        isAvailable,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<DishDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/categories', async (req, res, next) => {
    try {
      const parsed = createCategorySchema.parse(req.body);
      const input: CreateCategoryInput = {
        slug: parsed.slug,
        name: parsed.name,
      };
      if (parsed.description !== undefined) input.description = parsed.description;

      const created = await adminService.createCategory(
        requireActorId(req.auth?.userId),
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<FoodCategoryDto> = {
        success: true,
        data: created,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/categories/:categoryId', async (req, res, next) => {
    try {
      const categoryId = z.string().uuid().parse(req.params.categoryId);
      const parsed = updateCategorySchema.parse(req.body);
      const input: UpdateCategoryInput = {};
      if (parsed.slug !== undefined) input.slug = parsed.slug;
      if (parsed.name !== undefined) input.name = parsed.name;
      if (parsed.description !== undefined) input.description = parsed.description;

      const updated = await adminService.updateCategory(
        requireActorId(req.auth?.userId),
        categoryId,
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<FoodCategoryDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/categories/:categoryId', async (req, res, next) => {
    try {
      const categoryId = z.string().uuid().parse(req.params.categoryId);
      await adminService.deleteCategory(
        requireActorId(req.auth?.userId),
        categoryId,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<{ deleted: true }> = {
        success: true,
        data: { deleted: true },
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
