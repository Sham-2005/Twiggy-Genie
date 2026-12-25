import { Router } from 'express';
import { APP_NAME, HTTP_STATUS, type ApiResponse, type HealthCheckResponse } from '@twiggy/shared';
import type { AppEnv } from '../config/env.js';

export function createHealthRouter(env: AppEnv): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const now = new Date().toISOString();
    const data: HealthCheckResponse = {
      service: APP_NAME,
      version: '0.1.0',
      status: 'ok',
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: now,
    };

    const payload: ApiResponse<HealthCheckResponse> = {
      success: true,
      data,
      timestamp: now,
    };

    res.status(HTTP_STATUS.OK).json(payload);
  });

  return router;
}
