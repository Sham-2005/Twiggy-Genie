import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { dishListQuerySchema } from '../../apps/api/src/routes/commerce-schemas.js';
import { createErrorHandler } from '../../apps/api/src/middleware/error-handler.js';
import { StructuredLogger, redactValue } from '../../apps/api/src/observability/logger.js';
import {
  ApiMetricsRegistry,
  normalizeRouteTemplate,
} from '../../apps/api/src/observability/metrics.js';
import { withRetry, withTimeout } from '../../apps/api/src/observability/retry.js';
import { createGracefulShutdown } from '../../apps/api/src/observability/shutdown.js';
import { signAccessToken, type JwtConfig } from '../../apps/api/src/security/jwt.js';
import type { ApiRepositories } from '../../apps/api/src/repositories/contracts.js';

const testJwtConfig: JwtConfig = {
  accessSecret: 'a'.repeat(40),
  refreshSecret: 'b'.repeat(40),
  issuer: 'twiggy-test',
  audience: 'twiggy-test-api',
  accessExpiresIn: '15m',
  refreshExpiresIn: '7d',
};

describe('Phase 9.5 — Observability, Reliability, Probes & Graceful Shutdown', () => {
  it('formats structured JSON logs, respects log levels, and redacts sensitive secrets deeply', () => {
    const lines: string[] = [];
    const logger = new StructuredLogger({
      service: 'api-test',
      environment: 'production',
      level: 'info',
      pretty: false,
      sink: (line) => lines.push(line),
    });

    expect(logger.debug('suppressed')).toBeNull();
    const entry = logger.info('request finished', {
      requestId: 'req_1234',
      correlationId: 'corr_5678',
      operation: 'GET /api/v1/restaurants',
      durationMs: 42,
      meta: {
        password: 'super-secret-password',
        authorization: `Bearer ${['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'sig123456789'].join('.')}`,
        databaseUrl: 'postgresql://user:pass@host:5432/db',
        apiKey: 'AIzaSyFakeKey1234567890123456789',
        nested: {
          cookie: 'refresh=abc',
          phone: '9999999999',
          note: 'Connect postgresql://admin:pw@db.example:5432/app with Bearer tok_secret_12345',
        },
      },
    });

    expect(entry).not.toBeNull();
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed.level).toBe('INFO');
    expect(parsed.service).toBe('api-test');
    expect(parsed.requestId).toBe('req_1234');
    expect(lines[0]).not.toContain('super-secret-password');
    expect(lines[0]).not.toContain('tok_secret_12345');
    expect(lines[0]).not.toContain('AIzaSyFakeKey');
    expect(lines[0]).not.toContain('pw@db.example');
    expect(lines[0]).not.toContain('9999999999');
    expect(lines[0]).not.toContain('refresh=abc');

    const redacted = redactValue({ cvv: '123', email: 'a@b.com', safe: 'ok' }) as Record<
      string,
      unknown
    >;
    expect(redacted.cvv).toBe('[REDACTED]');
    expect(redacted.email).toBe('[REDACTED]');
    expect(redacted.safe).toBe('ok');
  });

  it('translates Zod, Prisma, and unknown errors safely with requestId and hides stacks in prod', () => {
    const logger = new StructuredLogger({ level: 'error', pretty: false, sink: () => undefined });
    const prodHandler = createErrorHandler(logger, 'production');
    const devHandler = createErrorHandler(logger, 'development');

    const invoke = (
      handler: typeof prodHandler,
      err: unknown,
    ): { status: number; body: Record<string, unknown> } => {
      let status = 200;
      let body: Record<string, unknown> = {};
      const res = {
        status(code: number) {
          status = code;
          return res;
        },
        json(payload: Record<string, unknown>) {
          body = payload;
          return res;
        },
      };
      handler(
        err,
        {
          requestId: 'req_err1',
          correlationId: 'req_err1',
          method: 'POST',
          path: '/test',
        } as never,
        res as never,
        () => undefined,
      );
      return { status, body };
    };

    let realZodError: unknown;
    try {
      dishListQuerySchema.parse({ page: 'bad' });
    } catch (err) {
      realZodError = err;
    }
    expect(realZodError).toBeInstanceOf(Error);
    const zodRes = invoke(prodHandler, realZodError);
    expect(zodRes.status).toBe(400);
    expect(zodRes.body.requestId).toBe('req_err1');
    expect((zodRes.body.error as { code: string }).code).toBe('VALIDATION_ERROR');

    expect(invoke(prodHandler, { code: 'P2002' }).status).toBe(409);
    expect(invoke(prodHandler, { code: 'P2025' }).status).toBe(404);
    expect(invoke(prodHandler, { code: 'P2003' }).status).toBe(400);
    expect(invoke(prodHandler, { code: 'P2024' }).status).toBe(503);
    expect(invoke(prodHandler, { code: 'P1001' }).status).toBe(503);

    const unknownProd = invoke(prodHandler, new Error('secret sql crash'));
    expect(unknownProd.status).toBe(500);
    expect(JSON.stringify(unknownProd.body)).not.toContain('secret sql crash');
    expect(JSON.stringify(unknownProd.body)).not.toContain('stack');

    const unknownDev = invoke(devHandler, new Error('dev debug crash'));
    expect(unknownDev.status).toBe(500);
    expect(JSON.stringify(unknownDev.body)).toContain('stack');
  });

  it('normalizes routes, excludes health/metrics, and computes p50/p95/p99 and slow/error counters', () => {
    expect(
      normalizeRouteTemplate('get', '/api/v1/orders/123e4567-e89b-12d3-a456-426614174000?secret=1'),
    ).toBe('GET /api/v1/orders/:id');
    expect(normalizeRouteTemplate('GET', '/api/v1/restaurants/R001/menu')).toBe(
      'GET /api/v1/restaurants/:entityId/menu',
    );

    const metrics = new ApiMetricsRegistry(100);
    metrics.recordRequest('GET', '/health/live', 200, 1);
    metrics.recordRequest('GET', '/metrics', 200, 2);
    metrics.recordRequest('GET', '/api/v1/dishes/D0001', 200, 20);
    metrics.recordRequest('GET', '/api/v1/dishes/D0002', 200, 40);
    metrics.recordRequest('GET', '/api/v1/dishes/D0003', 500, 150);
    metrics.recordRequest('GET', '/api/v1/dishes/D0004', 504, 200);
    metrics.recordRateLimitHit();

    const snap = metrics.snapshot();
    expect(snap.totals.requests).toBe(4);
    expect(snap.totals.errors).toBe(2);
    expect(snap.totals.timeouts).toBe(1);
    expect(snap.totals.slowRequests).toBe(2);
    expect(snap.totals.rateLimitHits).toBe(1);
    expect(snap.routes).toHaveLength(1);
    expect(snap.routes[0]?.route).toBe('GET /api/v1/dishes/:entityId');
    expect(snap.routes[0]?.p95Ms).toBeGreaterThanOrEqual(150);
  });

  it('exposes /health/live, /health/ready with timeout/degradation, correlation headers, and ADMIN-only /metrics', async () => {
    const env = {
      ...loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      JWT_ACCESS_SECRET: testJwtConfig.accessSecret,
      JWT_REFRESH_SECRET: testJwtConfig.refreshSecret,
    };

    const fakeRepos = {
      auth: {
        findUserById: (id: string) =>
          Promise.resolve({
            id,
            email: `${id}@test.local`,
            role: id === 'admin-1' ? 'ADMIN' : 'CUSTOMER',
            isActive: true,
          }),
      },
      users: {},
      preferences: {
        listDietaryPreferences: () => Promise.resolve([]),
        listAllergies: () => Promise.resolve([]),
      },
      audit: {},
    } as unknown as ApiRepositories;

    let dbHealthy = true;
    const app = createApp(env, {
      repositories: fakeRepos,
      jwtConfig: testJwtConfig,
      logger: new StructuredLogger({ level: 'fatal', pretty: false, sink: () => undefined }),
      checkDatabaseReady: () =>
        dbHealthy ? Promise.resolve() : Promise.reject(new Error('db down')),
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      server.once('listening', resolve);
    });
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const live = await fetch(`${base}/health/live`, {
        headers: { 'X-Request-Id': 'req_custom_95' },
      });
      expect(live.status).toBe(200);
      expect(live.headers.get('x-request-id')).toBe('req_custom_95');

      const readyOk = await fetch(`${base}/health/ready`);
      expect(readyOk.status).toBe(200);
      const readyOkJson = (await readyOk.json()) as {
        data: {
          status: string;
          checks: { database: { status: string }; aiProvider: { status: string } };
        };
      };
      expect(readyOkJson.data.status).toBe('ok');
      expect(readyOkJson.data.checks.database.status).toBe('ok');
      expect(readyOkJson.data.checks.aiProvider.status).toBe('disabled');

      // When DB goes down, /health/live stays 200 and /health/ready returns 503 without leaking error text
      dbHealthy = false;
      const liveDuringOutage = await fetch(`${base}/health/live`);
      expect(liveDuringOutage.status).toBe(200);
      const readyFail = await fetch(`${base}/health/ready`);
      expect(readyFail.status).toBe(503);
      expect(await readyFail.text()).not.toContain('db down');

      // /metrics strictly protected: 401 unauth, 403 customer, 200 admin
      expect((await fetch(`${base}/metrics`)).status).toBe(401);
      const custToken = await signAccessToken(
        { id: 'cust-1', email: 'c@test.local', role: 'CUSTOMER' },
        testJwtConfig,
      );
      expect(
        (await fetch(`${base}/metrics`, { headers: { Authorization: `Bearer ${custToken}` } }))
          .status,
      ).toBe(403);

      const adminToken = await signAccessToken(
        { id: 'admin-1', email: 'a@test.local', role: 'ADMIN' },
        testJwtConfig,
      );
      const metricsRes = await fetch(`${base}/metrics`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(metricsRes.status).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/metrics`, {
            headers: { Authorization: `Bearer ${adminToken}` },
          })
        ).status,
      ).toBe(200);

      // Ensure mounting metricsRouter at / and /api/v1 does not intercept unrelated public routes.
      expect((await fetch(`${base}/api/v1/preferences/options`)).status).toBe(200);
      expect((await fetch(`${base}/nonexistent-route`)).status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  });

  it('bounds retries, enforces timeouts, and shuts down gracefully & idempotently', async () => {
    let attempts = 0;
    const val = await withRetry(
      () => {
        attempts += 1;
        if (attempts < 3) return Promise.reject(new Error('transient'));
        return Promise.resolve('ok');
      },
      { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 20 },
    );
    expect(val).toBe('ok');
    expect(attempts).toBe(3);

    await expect(
      withTimeout(() => new Promise((r) => setTimeout(r, 500)), 50, 'slow-op'),
    ).rejects.toThrow(/timed out/i);

    const server = http.createServer((_req, res) => {
      res.end('ok');
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const closeMcp = vi.fn(() => Promise.resolve());
    const closeDb = vi.fn(() => Promise.resolve());
    const onComplete = vi.fn();
    const logger = new StructuredLogger({ level: 'info', pretty: false, sink: () => undefined });
    const shutdown = createGracefulShutdown({
      server,
      logger,
      timeoutMs: 3000,
      closeMcpSessions: closeMcp,
      disconnectDatabase: closeDb,
      onComplete,
    });

    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(closeMcp).toHaveBeenCalledTimes(1);
    expect(closeDb).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(0);
  });
});
