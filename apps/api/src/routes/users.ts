import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type AddressDto,
  type ApiResponse,
  type UserProfileDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from '../repositories/contracts.js';
import type { UserService } from '../services/user.service.js';
import { extractRequestMeta } from './request-meta.js';

const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().min(6).max(20).nullable().optional(),
    preferredCity: z.string().trim().min(1).max(80).nullable().optional(),
    cuisinePreferences: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    spicePreference: z.number().int().min(0).max(5).nullable().optional(),
    budgetMin: z.number().int().min(0).max(100_000).nullable().optional(),
    budgetMax: z.number().int().min(0).max(100_000).nullable().optional(),
    defaultAddressId: z.string().uuid().nullable().optional(),
  })
  .strict();

const dietaryPreferencesSchema = z
  .object({
    codes: z.array(z.string().trim().min(1).max(40)).max(20),
  })
  .strict();

const allergiesSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            code: z.string().trim().min(1).max(40),
            severity: z.enum(['MILD', 'MODERATE', 'SEVERE']).default('MODERATE'),
          })
          .strict(),
      )
      .max(30),
  })
  .strict();

const createAddressSchema = z
  .object({
    label: z.string().trim().min(1).max(50),
    line1: z.string().trim().min(1).max(200),
    line2: z.string().trim().max(200).nullable().optional(),
    landmark: z.string().trim().max(120).nullable().optional(),
    city: z.string().trim().min(1).max(80),
    state: z.string().trim().max(80).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    country: z.string().trim().length(2).default('IN'),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    isDefault: z.boolean().default(false),
  })
  .strict();

const updateAddressSchema = createAddressSchema.partial().strict();

const addressIdParamSchema = z.object({
  addressId: z.string().uuid(),
});

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

function toUpdateProfileInput(parsed: z.infer<typeof updateProfileSchema>): UpdateProfileInput {
  const input: UpdateProfileInput = {};
  if (parsed.fullName !== undefined) input.fullName = parsed.fullName;
  if (parsed.phone !== undefined) input.phone = parsed.phone;
  if (parsed.preferredCity !== undefined) input.preferredCity = parsed.preferredCity;
  if (parsed.cuisinePreferences !== undefined) input.cuisinePreferences = parsed.cuisinePreferences;
  if (parsed.spicePreference !== undefined) input.spicePreference = parsed.spicePreference;
  if (parsed.budgetMin !== undefined) input.budgetMin = parsed.budgetMin;
  if (parsed.budgetMax !== undefined) input.budgetMax = parsed.budgetMax;
  if (parsed.defaultAddressId !== undefined) input.defaultAddressId = parsed.defaultAddressId;
  return input;
}

function toCreateAddressInput(parsed: z.infer<typeof createAddressSchema>): CreateAddressInput {
  const input: CreateAddressInput = {
    label: parsed.label,
    line1: parsed.line1,
    city: parsed.city,
    country: parsed.country,
    isDefault: parsed.isDefault,
  };
  if (parsed.line2 !== undefined) input.line2 = parsed.line2;
  if (parsed.landmark !== undefined) input.landmark = parsed.landmark;
  if (parsed.state !== undefined) input.state = parsed.state;
  if (parsed.postalCode !== undefined) input.postalCode = parsed.postalCode;
  if (parsed.lat !== undefined) input.lat = parsed.lat;
  if (parsed.lng !== undefined) input.lng = parsed.lng;
  return input;
}

function toUpdateAddressInput(parsed: z.infer<typeof updateAddressSchema>): UpdateAddressInput {
  const input: UpdateAddressInput = {};
  if (parsed.label !== undefined) input.label = parsed.label;
  if (parsed.line1 !== undefined) input.line1 = parsed.line1;
  if (parsed.line2 !== undefined) input.line2 = parsed.line2;
  if (parsed.landmark !== undefined) input.landmark = parsed.landmark;
  if (parsed.city !== undefined) input.city = parsed.city;
  if (parsed.state !== undefined) input.state = parsed.state;
  if (parsed.postalCode !== undefined) input.postalCode = parsed.postalCode;
  if (parsed.country !== undefined) input.country = parsed.country;
  if (parsed.lat !== undefined) input.lat = parsed.lat;
  if (parsed.lng !== undefined) input.lng = parsed.lng;
  if (parsed.isDefault !== undefined) input.isDefault = parsed.isDefault;
  return input;
}

export function createUsersRouter(
  userService: UserService,
  requireAuth: RequestHandler,
  onProfileChanged?: (userId: string) => void,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/me/profile', async (req, res, next) => {
    try {
      const profile = await userService.getProfile(requireUserId(req.auth?.userId));
      const payload: ApiResponse<UserProfileDto> = {
        success: true,
        data: profile,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/me/profile', async (req, res, next) => {
    try {
      const parsed = updateProfileSchema.parse(req.body);
      const userId = requireUserId(req.auth?.userId);
      const profile = await userService.updateProfile(
        userId,
        toUpdateProfileInput(parsed),
        extractRequestMeta(req),
      );
      onProfileChanged?.(userId);
      const payload: ApiResponse<UserProfileDto> = {
        success: true,
        data: profile,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.put('/me/dietary-preferences', async (req, res, next) => {
    try {
      const body = dietaryPreferencesSchema.parse(req.body);
      const userId = requireUserId(req.auth?.userId);
      const profile = await userService.replaceDietaryPreferences(
        userId,
        body.codes,
        extractRequestMeta(req),
      );
      onProfileChanged?.(userId);
      const payload: ApiResponse<UserProfileDto> = {
        success: true,
        data: profile,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.put('/me/allergies', async (req, res, next) => {
    try {
      const body = allergiesSchema.parse(req.body);
      const userId = requireUserId(req.auth?.userId);
      const profile = await userService.replaceAllergies(
        userId,
        body.items,
        extractRequestMeta(req),
      );
      onProfileChanged?.(userId);
      const payload: ApiResponse<UserProfileDto> = {
        success: true,
        data: profile,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/addresses', async (req, res, next) => {
    try {
      const addresses = await userService.listAddresses(requireUserId(req.auth?.userId));
      const payload: ApiResponse<AddressDto[]> = {
        success: true,
        data: addresses,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/me/addresses', async (req, res, next) => {
    try {
      const parsed = createAddressSchema.parse(req.body);
      const address = await userService.createAddress(
        requireUserId(req.auth?.userId),
        toCreateAddressInput(parsed),
        extractRequestMeta(req),
      );
      const payload: ApiResponse<AddressDto> = {
        success: true,
        data: address,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/addresses/:addressId', async (req, res, next) => {
    try {
      const { addressId } = addressIdParamSchema.parse(req.params);
      const address = await userService.getAddress(requireUserId(req.auth?.userId), addressId);
      const payload: ApiResponse<AddressDto> = {
        success: true,
        data: address,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/me/addresses/:addressId', async (req, res, next) => {
    try {
      const { addressId } = addressIdParamSchema.parse(req.params);
      const parsed = updateAddressSchema.parse(req.body);
      const address = await userService.updateAddress(
        requireUserId(req.auth?.userId),
        addressId,
        toUpdateAddressInput(parsed),
        extractRequestMeta(req),
      );
      const payload: ApiResponse<AddressDto> = {
        success: true,
        data: address,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/me/addresses/:addressId', async (req, res, next) => {
    try {
      const { addressId } = addressIdParamSchema.parse(req.params);
      await userService.deleteAddress(
        requireUserId(req.auth?.userId),
        addressId,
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
