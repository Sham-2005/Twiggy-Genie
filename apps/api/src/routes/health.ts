import { Router, type RequestHandler } from 'express';
import {
  APP_NAME,
  HTTP_STATUS,
  type ApiResponse,
  type DependencyCheckStatus,
  type HealthCheckResponse,
  type ServiceStatus,
} from '@twiggy/shared';
import type { AppEnv } from '../config/env.js';
import type { ApiMetricsRegistry, MetricsSnapshot } from '../observability/metrics.js';
import { withTimeout } from '../observability/retry.js';

export interface ReadinessProbeDeps {
  checkDatabase?: () => Promise<void>;
  dbTimeoutMs?: number;
  isAiConfigured?: boolean;
  isWeatherEnabled?: boolean;
}

export function createHealthRouter(env: AppEnv, deps: ReadinessProbeDeps = {}): Router {
  const router = Router();
  const dbTimeoutMs = deps.dbTimeoutMs ?? 3000;

  // Lightweight liveness probe — never fails because of optional external dependencies or DB blips.
  router.get('/health/live', (_req, res) => {
    const now = new Date().toISOString();
    const data: HealthCheckResponse = {
      service: APP_NAME,
      version: '0.1.0',
      status: 'ok',
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: now,
    };
    const payload: ApiResponse<HealthCheckResponse> = { success: true, data, timestamp: now };
    res.status(HTTP_STATUS.OK).json(payload);
  });

  // Readiness probe — verifies essential PostgreSQL connectivity with strict timeout;
  // optional integrations report disabled/degraded without crashing readiness.
  router.get('/health/ready', async (_req, res) => {
    const now = new Date().toISOString();
    const checks: Record<string, DependencyCheckStatus> = {
      aiProvider: { status: deps.isAiConfigured ? 'ok' : 'disabled' },
      weatherProvider: { status: deps.isWeatherEnabled ? 'ok' : 'disabled' },
    };

    let overall: ServiceStatus = 'ok';
    if (deps.checkDatabase) {
      const t0 = Date.now();
      try {
        await withTimeout(() => deps.checkDatabase?.() ?? Promise.resolve(), dbTimeoutMs, 'db');
        checks.database = { status: 'ok', latencyMs: Date.now() - t0 };
      } catch {
        overall = 'unavailable';
        checks.database = { status: 'unavailable', latencyMs: Date.now() - t0 };
      }
    } else {
      checks.database = { status: 'disabled' };
    }

    const data: HealthCheckResponse = {
      service: APP_NAME,
      version: '0.1.0',
      status: overall,
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: now,
      checks,
    };
    const payload: ApiResponse<HealthCheckResponse> = {
      success: overall !== 'unavailable',
      data,
      timestamp: now,
    };
    res.status(overall === 'unavailable' ? 503 : HTTP_STATUS.OK).json(payload);
  });

  // General health summary (backward compatible with existing Phase 1 health contract).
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
    const payload: ApiResponse<HealthCheckResponse> = { success: true, data, timestamp: now };
    res.status(HTTP_STATUS.OK).json(payload);
  });

  return router;
}

export function createMetricsRouter(
  registry: ApiMetricsRegistry,
  requireAuth: RequestHandler,
  requireAdmin: RequestHandler,
): Router {
  const router = Router();
  // Operational metrics are strictly restricted to authenticated ADMIN users.
  // Attach middleware to the route itself so mounting at / and /api/v1 never intercepts other routes.
  router.get('/metrics', requireAuth, requireAdmin, (req, res) => {
    const payload: ApiResponse<MetricsSnapshot> = {
      success: true,
      data: registry.snapshot(),
      ...(req.requestId ? { requestId: req.requestId } : {}),
      timestamp: new Date().toISOString(),
    };
    res.status(HTTP_STATUS.OK).json(payload);
  });

  return router;
}
