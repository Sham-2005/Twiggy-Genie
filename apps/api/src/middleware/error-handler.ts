import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';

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

export const notFoundHandler: RequestHandler = (_req, res) => {
  const payload: ApiResponse<never> = {
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    },
    timestamp: new Date().toISOString(),
  };
  res.status(HTTP_STATUS.NOT_FOUND).json(payload);
};

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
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
    } else if (err instanceof SyntaxError && 'status' in err) {
      statusCode = HTTP_STATUS.BAD_REQUEST;
      code = 'INVALID_JSON';
      message = 'Malformed JSON request body.';
    }
  }

  const payload: ApiResponse<never> = {
    success: false,
    error: details ? { code, message, details } : { code, message },
    timestamp: new Date().toISOString(),
  };

  res.status(statusCode).json(payload);
};
