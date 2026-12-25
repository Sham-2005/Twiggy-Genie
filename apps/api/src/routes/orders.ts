import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type CheckoutPreviewDto,
  type OrderDto,
  type OrderTrackingDto,
  type PaginatedResponse,
} from '@twiggy/shared';
import { requireRole } from '../middleware/auth.js';
import { HttpError } from '../middleware/error-handler.js';
import type { CheckoutOrderService } from '../services/checkout-order.service.js';
import { extractRequestMeta } from './request-meta.js';

const previewSchema = z
  .object({
    addressId: z.string().uuid(),
    couponCode: z.string().trim().min(1).max(40).optional(),
    paymentMethod: z.enum(['COD', 'ONLINE_PLACEHOLDER']).default('COD'),
  })
  .strict();

const confirmSchema = z
  .object({
    confirmationId: z.string().trim().min(1).max(100),
  })
  .strict();

const placeOrderSchema = z
  .object({
    confirmationId: z.string().trim().min(1).max(100),
    explicitConfirm: z.boolean(),
    highValueConfirmed: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    notes: z.string().trim().max(400).nullable().optional(),
  })
  .strict();

const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const cancelOrderSchema = z
  .object({
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

const adminStatusSchema = z
  .object({
    status: z.enum([
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED',
    ]),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

const createCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/),
    description: z.string().trim().min(1).max(200),
    discountType: z.enum(['PERCENTAGE', 'FIXED']),
    discountValue: z.number().int().min(1).max(1_000_000),
    minOrderPaise: z.number().int().min(0).max(10_000_000).default(0),
    maxDiscountPaise: z.number().int().min(1).max(10_000_000).nullable().optional(),
    maxTotalUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    maxUsesPerUser: z.number().int().min(1).max(1000).default(1),
    expiresAt: z.string().datetime().nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .strict();

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

export function createCheckoutRouter(
  service: CheckoutOrderService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post('/preview', async (req, res, next) => {
    try {
      const body = previewSchema.parse(req.body);
      const input: {
        addressId: string;
        couponCode?: string;
        paymentMethod: 'COD' | 'ONLINE_PLACEHOLDER';
      } = {
        addressId: body.addressId,
        paymentMethod: body.paymentMethod,
      };
      if (body.couponCode !== undefined) input.couponCode = body.couponCode;

      const preview = await service.createPreview(
        requireUserId(req.auth?.userId),
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<CheckoutPreviewDto> = {
        success: true,
        data: preview,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/confirm', async (req, res, next) => {
    try {
      const body = confirmSchema.parse(req.body);
      const result = await service.confirmHighValue(
        requireUserId(req.auth?.userId),
        body.confirmationId,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof result> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createOrdersRouter(
  service: CheckoutOrderService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post('/', async (req, res, next) => {
    try {
      const body = placeOrderSchema.parse(req.body);
      const idempotencyHeader = req.headers['idempotency-key'];
      const idempotencyKey =
        body.idempotencyKey ??
        (typeof idempotencyHeader === 'string' && idempotencyHeader.trim().length >= 8
          ? idempotencyHeader.trim()
          : undefined);

      const input: {
        confirmationId: string;
        explicitConfirm: boolean;
        highValueConfirmed?: boolean;
        idempotencyKey?: string;
        notes?: string | null;
      } = {
        confirmationId: body.confirmationId,
        explicitConfirm: body.explicitConfirm,
      };
      if (body.highValueConfirmed !== undefined) input.highValueConfirmed = body.highValueConfirmed;
      if (idempotencyKey !== undefined) input.idempotencyKey = idempotencyKey;
      if (body.notes !== undefined) input.notes = body.notes;

      const { order, idempotentReplay } = await service.placeOrder(
        requireUserId(req.auth?.userId),
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<OrderDto> = {
        success: true,
        data: order,
        timestamp: new Date().toISOString(),
      };
      res.status(idempotentReplay ? HTTP_STATUS.OK : HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const { page, limit } = listOrdersQuerySchema.parse(req.query);
      const result = await service.listOrders(requireUserId(req.auth?.userId), page, limit);
      const payload: ApiResponse<PaginatedResponse<OrderDto>> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:orderId', async (req, res, next) => {
    try {
      const orderId = z.string().uuid().parse(req.params.orderId);
      const order = await service.getOrder(requireUserId(req.auth?.userId), orderId);
      const payload: ApiResponse<OrderDto> = {
        success: true,
        data: order,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:orderId/track', async (req, res, next) => {
    try {
      const orderId = z.string().uuid().parse(req.params.orderId);
      const tracking = await service.trackOrder(requireUserId(req.auth?.userId), orderId);
      const payload: ApiResponse<OrderTrackingDto> = {
        success: true,
        data: tracking,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:orderId/cancel', async (req, res, next) => {
    try {
      const orderId = z.string().uuid().parse(req.params.orderId);
      const { reason } = cancelOrderSchema.parse(req.body);
      const order = await service.cancelOrder(
        requireUserId(req.auth?.userId),
        orderId,
        reason,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<OrderDto> = {
        success: true,
        data: order,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createAdminOrdersRouter(
  service: CheckoutOrderService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN', 'RESTAURANT_OWNER'));

  router.patch('/orders/:orderId/status', async (req, res, next) => {
    try {
      const orderId = z.string().uuid().parse(req.params.orderId);
      const body = adminStatusSchema.parse(req.body);
      const order = await service.adminUpdateOrderStatus(
        requireUserId(req.auth?.userId),
        orderId,
        body.status,
        body.reason,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<OrderDto> = {
        success: true,
        data: order,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/coupons', requireRole('ADMIN'), async (req, res, next) => {
    try {
      const body = createCouponSchema.parse(req.body);
      const input: {
        code: string;
        description: string;
        discountType: 'PERCENTAGE' | 'FIXED';
        discountValue: number;
        minOrderPaise: number;
        maxDiscountPaise?: number | null;
        maxTotalUses?: number | null;
        maxUsesPerUser: number;
        expiresAt?: Date | null;
        isActive: boolean;
      } = {
        code: body.code,
        description: body.description,
        discountType: body.discountType,
        discountValue: body.discountValue,
        minOrderPaise: body.minOrderPaise,
        maxUsesPerUser: body.maxUsesPerUser,
        isActive: body.isActive,
      };
      if (body.maxDiscountPaise !== undefined) input.maxDiscountPaise = body.maxDiscountPaise;
      if (body.maxTotalUses !== undefined) input.maxTotalUses = body.maxTotalUses;
      if (body.expiresAt !== undefined) {
        input.expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
      }

      const coupon = await service.createCoupon(
        requireUserId(req.auth?.userId),
        input,
        extractRequestMeta(req),
      );
      const payload: ApiResponse<typeof coupon> = {
        success: true,
        data: coupon,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.CREATED).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
