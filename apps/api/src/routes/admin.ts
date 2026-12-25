import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HTTP_STATUS, type ApiResponse, type AuditLogDto } from '@twiggy/shared';
import { requireRole } from '../middleware/auth.js';
import type { AuditRepository } from '../repositories/contracts.js';

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function createAdminRouter(auditRepo: AuditRepository, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN'));

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const { limit } = querySchema.parse(req.query);
      const logs = await auditRepo.listRecent(limit);
      const payload: ApiResponse<AuditLogDto[]> = {
        success: true,
        data: logs,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
