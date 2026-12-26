import type { Request, RequestHandler } from 'express';
import { defaultLogger, type StructuredLogger } from './logger.js';

const MAX_SAMPLES_PER_ROUTE = 200;
const MAX_ROUTES_TRACKED = 120;

const EXCLUDED_PATHS = new Set([
  '/health',
  '/health/live',
  '/health/ready',
  '/metrics',
  '/api/v1/health',
  '/api/v1/health/live',
  '/api/v1/health/ready',
  '/api/v1/metrics',
]);

// Collapse UUIDs, official IDs (R001, D0001), confirmation IDs, and numeric segments to bound cardinality.
export function normalizeRouteTemplate(method: string, path: string): string {
  const cleanPath = path.split('?')[0] ?? '/';
  const normalized = cleanPath
    .replaceAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ':id')
    .replaceAll(/\b(?:R\d{3}|D\d{4})\b/gi, ':entityId')
    .replaceAll(/\bcfm_[A-Za-z0-9_-]+\b/g, ':confirmationId')
    .replaceAll(/\/\d+(?=\/|$)/g, '/:num');
  return `${method.toUpperCase()} ${normalized}`;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round((sorted[idx] ?? 0) * 100) / 100;
}

interface RouteStats {
  count: number;
  errorCount: number;
  timeoutCount: number;
  slowCount: number;
  totalDurationMs: number;
  samples: number[];
}

export interface RouteMetricsSnapshot {
  route: string;
  count: number;
  errorCount: number;
  timeoutCount: number;
  slowCount: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface MetricsSnapshot {
  uptimeSeconds: number;
  startedAt: string;
  slowRequestThresholdMs: number;
  totals: {
    requests: number;
    errors: number;
    timeouts: number;
    slowRequests: number;
    rateLimitHits: number;
  };
  routes: RouteMetricsSnapshot[];
}

export class ApiMetricsRegistry {
  private readonly startedAt = new Date().toISOString();
  private readonly routes = new Map<string, RouteStats>();
  private totalRequests = 0;
  private totalErrors = 0;
  private totalTimeouts = 0;
  private totalSlowRequests = 0;
  private totalRateLimitHits = 0;

  constructor(private readonly slowRequestThresholdMs = 1500) {}

  public recordRequest(method: string, path: string, statusCode: number, durationMs: number): void {
    const cleanPath = (path.split('?')[0] ?? '/').replace(/\/+$/, '') || '/';
    if (EXCLUDED_PATHS.has(cleanPath)) return;

    this.totalRequests += 1;
    const isError = statusCode >= 500;
    const isTimeout = statusCode === 408 || statusCode === 504;
    const isSlow = durationMs >= this.slowRequestThresholdMs;

    if (isError) this.totalErrors += 1;
    if (isTimeout) this.totalTimeouts += 1;
    if (isSlow) this.totalSlowRequests += 1;

    const key = normalizeRouteTemplate(method, cleanPath);
    let stats = this.routes.get(key);
    if (!stats) {
      if (this.routes.size >= MAX_ROUTES_TRACKED) {
        // Bound cardinality safely instead of growing unboundedly.
        return;
      }
      stats = {
        count: 0,
        errorCount: 0,
        timeoutCount: 0,
        slowCount: 0,
        totalDurationMs: 0,
        samples: [],
      };
      this.routes.set(key, stats);
    }

    stats.count += 1;
    if (isError) stats.errorCount += 1;
    if (isTimeout) stats.timeoutCount += 1;
    if (isSlow) stats.slowCount += 1;
    stats.totalDurationMs += durationMs;
    stats.samples.push(durationMs);
    if (stats.samples.length > MAX_SAMPLES_PER_ROUTE) {
      stats.samples.shift();
    }
  }

  public recordRateLimitHit(): void {
    this.totalRateLimitHits += 1;
  }

  public snapshot(): MetricsSnapshot {
    const routeSnapshots: RouteMetricsSnapshot[] = [];
    for (const [route, stats] of this.routes.entries()) {
      const sorted = [...stats.samples].sort((a, b) => a - b);
      routeSnapshots.push({
        route,
        count: stats.count,
        errorCount: stats.errorCount,
        timeoutCount: stats.timeoutCount,
        slowCount: stats.slowCount,
        avgMs: stats.count > 0 ? Math.round((stats.totalDurationMs / stats.count) * 100) / 100 : 0,
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99),
      });
    }
    routeSnapshots.sort((a, b) => b.count - a.count);

    return {
      uptimeSeconds: Math.round(process.uptime()),
      startedAt: this.startedAt,
      slowRequestThresholdMs: this.slowRequestThresholdMs,
      totals: {
        requests: this.totalRequests,
        errors: this.totalErrors,
        timeouts: this.totalTimeouts,
        slowRequests: this.totalSlowRequests,
        rateLimitHits: this.totalRateLimitHits,
      },
      routes: routeSnapshots,
    };
  }

  public reset(): void {
    this.routes.clear();
    this.totalRequests = 0;
    this.totalErrors = 0;
    this.totalTimeouts = 0;
    this.totalSlowRequests = 0;
    this.totalRateLimitHits = 0;
  }
}

export function createRequestMetricsMiddleware(
  registry: ApiMetricsRegistry,
  logger: StructuredLogger = defaultLogger,
  slowThresholdMs = 1500,
): RequestHandler {
  return (req: Request, res, next) => {
    const startNs = process.hrtime.bigint();
    const rawPath = (req.originalUrl || req.path || '/').split('?')[0] ?? '/';

    res.on('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const roundedMs = Math.round(elapsedMs * 100) / 100;
      const routeTemplate = normalizeRouteTemplate(req.method, rawPath);
      registry.recordRequest(req.method, rawPath, res.statusCode, roundedMs);

      const cleanPath = rawPath.replace(/\/+$/, '') || '/';
      if (!EXCLUDED_PATHS.has(cleanPath)) {
        const level =
          res.statusCode >= 500
            ? 'ERROR'
            : roundedMs >= slowThresholdMs || res.statusCode === 429
              ? 'WARN'
              : 'INFO';
        logger.log(level, 'HTTP request completed', {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          ...(req.correlationId ? { correlationId: req.correlationId } : {}),
          operation: routeTemplate,
          durationMs: roundedMs,
          meta: { statusCode: res.statusCode },
        });
      }
    });

    next();
  };
}
