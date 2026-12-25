import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import type { ApiResponse } from '@twiggy/shared';

export interface RateLimitOptions {
  windowMs: number;
  limit: number;
  message?: string;
}

export function createRateLimiter(options: RateLimitOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      const payload: ApiResponse<never> = {
        success: false,
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: options.message ?? 'Too many requests. Please try again later.',
        },
        timestamp: new Date().toISOString(),
      };
      res.status(429).json(payload);
    },
  });
}

export function createApiRateLimiter(limit = 120, windowMs = 60_000): RateLimitRequestHandler {
  return createRateLimiter({
    windowMs,
    limit,
    message: 'API rate limit exceeded. Please try again shortly.',
  });
}

export function createAuthRateLimiter(limit = 20, windowMs = 15 * 60_000): RateLimitRequestHandler {
  return createRateLimiter({
    windowMs,
    limit,
    message: 'Too many authentication attempts. Please try again later.',
  });
}
