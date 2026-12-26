import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';
import { defaultLogger, type StructuredLogger } from '../observability/logger.js';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details: Record<string, unknown> | undefined;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function getPrismaErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const { code } = err;
    if (typeof code === 'string' && /^P\d{4}$/.test(code)) return code;
  }
  return undefined;
}

const DB_UNREACHABLE_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017']);

export const notFoundHandler: RequestHandler = (req, res) => {
  const payload: ApiResponse<never> = {
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    },
    ...(req.requestId ? { requestId: req.requestId } : {}),
    timestamp: new Date().toISOString(),
  };
  res.status(HTTP_STATUS.NOT_FOUND).json(payload);
};

export function createErrorHandler(
  logger: StructuredLogger = defaultLogger,
  nodeEnv: string = process.env.NODE_ENV ?? 'development',
): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    let statusCode: number = HTTP_STATUS.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected server error occurred.';
    let details: Record<string, unknown> | undefined;

    if (err instanceof HttpError) {
      statusCode = err.statusCode;
      code = err.code;
      message = err.message;
      details = err.details;
    } else if (err instanceof ZodError) {
      statusCode = HTTP_STATUS.BAD_REQUEST;
      code = 'VALIDATION_ERROR';
      message = 'Request validation failed.';
      details = {
        issues: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      };
    } else {
      const prismaCode = getPrismaErrorCode(err);
      if (prismaCode === 'P2002') {
        statusCode = 409;
        code = 'CONFLICT';
        message = 'A record with the provided unique value already exists.';
      } else if (prismaCode === 'P2025') {
        statusCode = HTTP_STATUS.NOT_FOUND;
        code = 'NOT_FOUND';
        message = 'The requested resource was not found.';
      } else if (prismaCode === 'P2003') {
        statusCode = HTTP_STATUS.BAD_REQUEST;
        code = 'INVALID_REFERENCE';
        message = 'A referenced record does not exist.';
      } else if (prismaCode === 'P2024') {
        statusCode = 503;
        code = 'SERVICE_BUSY';
        message = 'The service is temporarily busy. Please retry shortly.';
      } else if (prismaCode && DB_UNREACHABLE_CODES.has(prismaCode)) {
        statusCode = 503;
        code = 'DATABASE_UNAVAILABLE';
        message = 'Database connectivity is temporarily unavailable.';
      } else if (err instanceof SyntaxError && 'status' in err) {
        statusCode = HTTP_STATUS.BAD_REQUEST;
        code = 'INVALID_JSON';
        message = 'Malformed JSON request body.';
      }
    }

    // Stack traces are NEVER returned outside development.
    if (nodeEnv === 'development' && statusCode >= 500 && err instanceof Error && err.stack) {
      details = { ...(details ?? {}), stack: err.stack };
    }

    const logCtx = {
      ...(req.requestId ? { requestId: req.requestId } : {}),
      ...(req.correlationId ? { correlationId: req.correlationId } : {}),
      operation: `${req.method} ${req.path}`,
      errorCode: code,
      meta: { statusCode },
    };

    if (statusCode >= 500) {
      logger.error(err instanceof Error ? err.message : 'Unhandled error', logCtx);
    } else if (statusCode === 401 || statusCode === 403 || statusCode === 429) {
      logger.warn(message, logCtx);
    }

    const payload: ApiResponse<never> = {
      success: false,
      error: details ? { code, message, details } : { code, message },
      ...(req.requestId ? { requestId: req.requestId } : {}),
      timestamp: new Date().toISOString(),
    };

    res.status(statusCode).json(payload);
  };
}

export const errorHandler: ErrorRequestHandler = createErrorHandler();
