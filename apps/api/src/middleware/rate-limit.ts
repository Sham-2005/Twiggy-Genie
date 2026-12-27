import crypto from 'node:crypto';
import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import type { ApiResponse } from '@twiggy/shared';
import { defaultLogger, type StructuredLogger } from '../observability/logger.js';

export interface RateLimitOptions {
  windowMs: number;
  limit: number;
  message?: string;
  scope?: string;
  logger?: StructuredLogger;
  onLimitHit?: () => void;
}

function hashClientKey(ip: string | undefined): string {
  if (!ip) return 'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 12);
}

export function createRateLimiter(options: RateLimitOptions): RateLimitRequestHandler {
  const logger = options.logger ?? defaultLogger;
  const retryAfterSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));

  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      options.onLimitHit?.();
      res.setHeader('Retry-After', String(retryAfterSeconds));
      logger.warn('Rate limit exceeded', {
        ...(req.requestId ? { requestId: req.requestId } : {}),
        ...(req.correlationId ? { correlationId: req.correlationId } : {}),
        operation: `${req.method} ${options.scope ?? req.path}`,
        errorCode: 'TOO_MANY_REQUESTS',
        meta: {
          clientRef: hashClientKey(req.ip),
          retryAfterSeconds,
        },
      });
      const payload: ApiResponse<never> = {
        success: false,
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: options.message ?? 'Too many requests. Please try again later.',
        },
        ...(req.requestId ? { requestId: req.requestId } : {}),
        timestamp: new Date().toISOString(),
      };
      res.status(429).json(payload);
    },
  });
}

export function createApiRateLimiter(
  limit = 120,
  windowMs = 60_000,
  onLimitHit?: () => void,
): RateLimitRequestHandler {
  return createRateLimiter({
    windowMs,
    limit,
    scope: 'api',
    message: 'API rate limit exceeded. Please try again shortly.',
    ...(onLimitHit ? { onLimitHit } : {}),
  });
}

export function createAuthRateLimiter(
  limit = 20,
  windowMs = 15 * 60_000,
  onLimitHit?: () => void,
): RateLimitRequestHandler {
  return createRateLimiter({
    windowMs,
    limit,
    scope: 'auth',
    message: 'Too many authentication attempts. Please try again later.',
    ...(onLimitHit ? { onLimitHit } : {}),
  });
}

export function createStrictActionRateLimiter(
  scope: string,
  limit = 30,
  windowMs = 60_000,
  onLimitHit?: () => void,
): RateLimitRequestHandler {
  return createRateLimiter({
    windowMs,
    limit,
    scope,
    message: 'Too many requests for this action. Please slow down and try again.',
    ...(onLimitHit ? { onLimitHit } : {}),
  });
}

export function createEvalTokenRateLimiter(
  limit = 30,
  windowMs = 60_000,
  onLimitHit?: () => void,
): RateLimitRequestHandler {
  return createRateLimiter({
    windowMs,
    limit,
    scope: 'eval_token',
    message: 'Evaluation token rate limit exceeded. Please try again shortly.',
    ...(onLimitHit ? { onLimitHit } : {}),
  });
}
