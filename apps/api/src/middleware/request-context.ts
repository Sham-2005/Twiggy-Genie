import crypto from 'node:crypto';
import type { RequestHandler } from 'express';

const SAFE_ID_RE = /^[A-Za-z0-9._-]{4,64}$/;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
      correlationId?: string;
    }
  }
}

function pickSafeHeaderId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return SAFE_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Attaches sanitized requestId and correlationId to every request and echoes them
 * on response headers so logs, error envelopes, and client retries correlate cleanly.
 */
export const requestContextMiddleware: RequestHandler = (req, res, next) => {
  const incomingReqId = pickSafeHeaderId(req.headers['x-request-id']);
  const incomingCorrId = pickSafeHeaderId(req.headers['x-correlation-id']);
  const requestId = incomingReqId ?? `req_${crypto.randomBytes(6).toString('hex')}`;
  const correlationId = incomingCorrId ?? requestId;

  req.requestId = requestId;
  req.correlationId = correlationId;

  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-Correlation-Id', correlationId);
  next();
};
