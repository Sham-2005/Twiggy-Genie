import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  HTTP_STATUS,
  type ApiResponse,
  type NotificationDto,
  type PaginatedResponse,
  type UnreadNotificationsCountDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { NotificationService } from '../services/notification.service.js';

const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

/**
 * User-scoped notification endpoints.
 * Intentionally exposes NO client POST endpoint for creating trusted notifications;
 * authoritative order lifecycle notifications are generated only inside backend transactions.
 */
export function createNotificationsRouter(
  service: NotificationService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const query = listNotificationsQuerySchema.parse(req.query);
      const result = await service.listNotifications(requireUserId(req.auth?.userId), query);
      const payload: ApiResponse<PaginatedResponse<NotificationDto>> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/unread-count', async (req, res, next) => {
    try {
      const result = await service.getUnreadCount(requireUserId(req.auth?.userId));
      const payload: ApiResponse<UnreadNotificationsCountDto> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:notificationId/read', async (req, res, next) => {
    try {
      const notificationId = z.string().uuid().parse(req.params.notificationId);
      const updated = await service.markRead(requireUserId(req.auth?.userId), notificationId);
      const payload: ApiResponse<NotificationDto> = {
        success: true,
        data: updated,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/read-all', async (req, res, next) => {
    try {
      const result = await service.markAllRead(requireUserId(req.auth?.userId));
      const payload: ApiResponse<{ updatedCount: number }> = {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/:notificationId', async (req, res, next) => {
    try {
      const notificationId = z.string().uuid().parse(req.params.notificationId);
      const result = await service.deleteNotification(
        requireUserId(req.auth?.userId),
        notificationId,
      );
      const payload: ApiResponse<{ deleted: true }> = {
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
