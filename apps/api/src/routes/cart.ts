import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HTTP_STATUS, type ApiResponse, type CartDto } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { CartService } from '../services/cart.service.js';
import { safeIdParamSchema } from './commerce-schemas.js';

const addItemSchema = z
  .object({
    dishId: safeIdParamSchema,
    quantity: z.number().int().min(1).max(50).default(1),
    notes: z.string().trim().max(300).nullable().optional(),
    replaceCart: z.boolean().default(false),
  })
  .strict();

const updateItemSchema = z
  .object({
    quantity: z.number().int().min(0).max(50),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .strict();

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

export function createCartRouter(cartService: CartService, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const cart = await cartService.getCart(requireUserId(req.auth?.userId));
      const payload: ApiResponse<CartDto> = {
        success: true,
        data: cart,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/items', async (req, res, next) => {
    try {
      const body = addItemSchema.parse(req.body);
      const input: {
        dishId: string;
        quantity: number;
        notes?: string | null;
        replaceCart?: boolean;
      } = {
        dishId: body.dishId,
        quantity: body.quantity,
        replaceCart: body.replaceCart,
      };
      if (body.notes !== undefined) input.notes = body.notes;

      const cart = await cartService.addItem(requireUserId(req.auth?.userId), input);
      const payload: ApiResponse<CartDto> = {
        success: true,
        data: cart,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/items/:itemId', async (req, res, next) => {
    try {
      const itemId = z.string().uuid().parse(req.params.itemId);
      const body = updateItemSchema.parse(req.body);
      const input: { quantity: number; notes?: string | null } = { quantity: body.quantity };
      if (body.notes !== undefined) input.notes = body.notes;

      const cart = await cartService.updateItem(requireUserId(req.auth?.userId), itemId, input);
      const payload: ApiResponse<CartDto> = {
        success: true,
        data: cart,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/items/:itemId', async (req, res, next) => {
    try {
      const itemId = z.string().uuid().parse(req.params.itemId);
      const cart = await cartService.removeItem(requireUserId(req.auth?.userId), itemId);
      const payload: ApiResponse<CartDto> = {
        success: true,
        data: cart,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/', async (req, res, next) => {
    try {
      const cart = await cartService.clearCart(requireUserId(req.auth?.userId));
      const payload: ApiResponse<CartDto> = {
        success: true,
        data: cart,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
