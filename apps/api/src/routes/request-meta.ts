import type { Request } from 'express';
import type { RequestMeta } from '../repositories/contracts.js';

export function extractRequestMeta(req: Request): RequestMeta {
  const userAgentHeader = req.headers['user-agent'];
  const ip = req.ip;
  return {
    ...(ip ? { ipAddress: ip } : {}),
    ...(typeof userAgentHeader === 'string' && userAgentHeader.length > 0
      ? { userAgent: userAgentHeader.slice(0, 512) }
      : {}),
  };
}
