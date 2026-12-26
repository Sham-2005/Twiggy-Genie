import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { GroupOrderService } from '../services/group-order.service.js';
import { extractRequestMeta } from './request-meta.js';

const createGroupSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(32),
    title: z.string().trim().min(2).max(80).optional(),
    maxParticipants: z.number().int().min(2).max(25).default(10),
    expiresInMinutes: z.number().int().min(15).max(1440).default(120),
  })
  .strict();

const joinGroupSchema = z
  .object({
    code: z.string().trim().min(4).max(20),
  })
  .strict();

const statusSchema = z
  .object({
    status: z.enum(['OPEN', 'LOCKED', 'CANCELLED']),
  })
  .strict();

const addItemSchema = z
  .object({
    dishId: z.string().trim().min(1).max(32),
    quantity: z.number().int().min(1).max(50),
    notes: z.string().trim().max(250).optional(),
  })
  .strict();

const updateItemSchema = z
  .object({
    quantity: z.number().int().min(0).max(50),
    notes: z.string().trim().max(250).optional(),
  })
  .strict();

const previewSchema = z
  .object({
    addressId: z.string().uuid(),
    couponCode: z.string().trim().min(2).max(32).optional(),
    paymentMethod: z.enum(['COD', 'ONLINE_PLACEHOLDER']).default('COD'),
  })
  .strict();

const confirmHighValueSchema = z
  .object({
    confirmationId: z.string().trim().min(8).max(120),
  })
  .strict();

const placeSchema = z
  .object({
    confirmationId: z.string().trim().min(8).max(120),
    explicitConfirm: z.boolean(),
    highValueConfirmed: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

export function createGroupOrdersRouter(
  groupService: GroupOrderService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const data = await groupService.listGroups(requireUserId(req.auth?.userId));
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const body = createGroupSchema.parse(req.body);
      const data = await groupService.createGroup(
        requireUserId(req.auth?.userId),
        {
          restaurantId: body.restaurantId,
          maxParticipants: body.maxParticipants,
          expiresInMinutes: body.expiresInMinutes,
          ...(body.title !== undefined ? { title: body.title } : {}),
        },
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/join', async (req, res, next) => {
    try {
      const body = joinGroupSchema.parse(req.body);
      const data = await groupService.joinGroupByCode(
        requireUserId(req.auth?.userId),
        body.code,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:groupId', async (req, res, next) => {
    try {
      const data = await groupService.getGroup(requireUserId(req.auth?.userId), req.params.groupId);
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:groupId/status', async (req, res, next) => {
    try {
      const body = statusSchema.parse(req.body);
      const data = await groupService.updateGroupStatus(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        body.status,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:groupId/leave', async (req, res, next) => {
    try {
      const data = await groupService.leaveGroup(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/:groupId/members/:memberUserId', async (req, res, next) => {
    try {
      const data = await groupService.removeParticipant(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        req.params.memberUserId,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:groupId/items', async (req, res, next) => {
    try {
      const body = addItemSchema.parse(req.body);
      const data = await groupService.addItem(requireUserId(req.auth?.userId), req.params.groupId, {
        dishId: body.dishId,
        quantity: body.quantity,
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      });
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:groupId/items/:itemId', async (req, res, next) => {
    try {
      const body = updateItemSchema.parse(req.body);
      const data = await groupService.updateItem(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        req.params.itemId,
        {
          quantity: body.quantity,
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
        },
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/:groupId/items/:itemId', async (req, res, next) => {
    try {
      const data = await groupService.removeItem(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        req.params.itemId,
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:groupId/checkout/preview', async (req, res, next) => {
    try {
      const body = previewSchema.parse(req.body);
      const data = await groupService.createCheckoutPreview(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        {
          addressId: body.addressId,
          paymentMethod: body.paymentMethod,
          ...(body.couponCode !== undefined ? { couponCode: body.couponCode } : {}),
        },
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:groupId/checkout/confirm', async (req, res, next) => {
    try {
      const body = confirmHighValueSchema.parse(req.body);
      const data = await groupService.confirmHighValue(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        body.confirmationId,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:groupId/checkout/place', async (req, res, next) => {
    try {
      const body = placeSchema.parse(req.body);
      const data = await groupService.placeGroupOrder(
        requireUserId(req.auth?.userId),
        req.params.groupId,
        {
          confirmationId: body.confirmationId,
          explicitConfirm: body.explicitConfirm,
          ...(body.highValueConfirmed !== undefined
            ? { highValueConfirmed: body.highValueConfirmed }
            : {}),
          ...(body.idempotencyKey !== undefined ? { idempotencyKey: body.idempotencyKey } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
        },
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof data> = {
        success: true,
        data,
        timestamp: new Date().toISOString(),
      };
      res.status(data.idempotentReplay ? HTTP_STATUS.OK : HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
