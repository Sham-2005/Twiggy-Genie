import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Router, type RequestHandler } from 'express';
import {
  StreamableHTTPServerTransport,
  anonymizeUserRef,
  createTwiggyMcpServer,
  defaultMcpLogger,
  isInitializeRequest,
  type McpLogger,
  type TwiggyMcpServiceAdapter,
} from '@twiggy/mcp-server';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';
import { createRateLimiter } from '../middleware/rate-limit.js';

interface ActiveMcpSession {
  readonly sessionId: string;
  readonly userId: string;
  readonly transport: StreamableHTTPServerTransport;
  readonly server: ReturnType<typeof createTwiggyMcpServer>;
  lastSeenAt: number;
}

const SESSION_TTL_MS = 30 * 60 * 1000;

export interface CreateMcpRouterOptions {
  adapter: TwiggyMcpServiceAdapter;
  requireAuth: RequestHandler;
  logger?: McpLogger;
}

export function createMcpRouter(options: CreateMcpRouterOptions): {
  router: Router;
  closeAllSessions: () => Promise<void>;
} {
  const { adapter, requireAuth } = options;
  const logger = options.logger ?? defaultMcpLogger;
  const sessions = new Map<string, ActiveMcpSession>();

  const cleanupTimer = setInterval(
    () => {
      const cutoff = Date.now() - SESSION_TTL_MS;
      for (const [id, session] of sessions.entries()) {
        if (session.lastSeenAt < cutoff) {
          sessions.delete(id);
          void session.transport.close().catch(() => undefined);
        }
      }
    },
    5 * 60 * 1000,
  );
  cleanupTimer.unref();

  const router = Router();
  const mcpLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 120,
    message: 'MCP rate limit exceeded. Please try again shortly.',
  });

  // Authenticate every /mcp request using existing JWT middleware.
  router.use(mcpLimiter, requireAuth);

  function jsonRpcError(code: string, message: string): ApiResponse<never> {
    return {
      success: false,
      error: { code, message },
      timestamp: new Date().toISOString(),
    };
  }

  router.post('/', async (req, res, next) => {
    try {
      const auth = req.auth;
      if (!auth) {
        logger.log({
          event: 'mcp_auth_rejected',
          timestamp: new Date().toISOString(),
          errorCategory: 'UNAUTHORIZED',
        });
        res
          .status(HTTP_STATUS.UNAUTHORIZED)
          .json(jsonRpcError('UNAUTHORIZED', 'Authentication is required.'));
        return;
      }

      const rawSessionId = req.headers['mcp-session-id'];
      const sessionId =
        typeof rawSessionId === 'string' && rawSessionId.length > 0 ? rawSessionId : undefined;

      if (sessionId) {
        const existing = sessions.get(sessionId);
        if (!existing) {
          res
            .status(HTTP_STATUS.NOT_FOUND)
            .json(jsonRpcError('MCP_SESSION_NOT_FOUND', 'MCP session not found or expired.'));
          return;
        }
        if (existing.userId !== auth.userId) {
          logger.log({
            event: 'mcp_auth_rejected',
            timestamp: new Date().toISOString(),
            sessionId,
            userRef: anonymizeUserRef(auth.userId),
            errorCategory: 'SESSION_USER_MISMATCH',
          });
          res
            .status(HTTP_STATUS.FORBIDDEN)
            .json(
              jsonRpcError(
                'MCP_SESSION_FORBIDDEN',
                'You are not authorized to access this MCP session.',
              ),
            );
          return;
        }
        existing.lastSeenAt = Date.now();
        await existing.transport.handleRequest(req as unknown as IncomingMessage, res, req.body);
        return;
      }

      if (!isInitializeRequest(req.body)) {
        res
          .status(HTTP_STATUS.BAD_REQUEST)
          .json(
            jsonRpcError(
              'MCP_INVALID_REQUEST',
              'A valid initialize request is required when no mcp-session-id header is provided.',
            ),
          );
        return;
      }

      const newSessionId = crypto.randomUUID();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => newSessionId,
        onsessioninitialized: (initializedId) => {
          logger.log({
            event: 'mcp_session_initialized',
            timestamp: new Date().toISOString(),
            sessionId: initializedId,
            userRef: anonymizeUserRef(auth.userId),
          });
        },
      });

      const server = createTwiggyMcpServer({
        adapter,
        user: {
          userId: auth.userId,
          role: auth.role,
          sessionId: newSessionId,
        },
        logger,
      });

      transport.onclose = () => {
        sessions.delete(newSessionId);
        logger.log({
          event: 'mcp_session_closed',
          timestamp: new Date().toISOString(),
          sessionId: newSessionId,
          userRef: anonymizeUserRef(auth.userId),
        });
      };

      sessions.set(newSessionId, {
        sessionId: newSessionId,
        userId: auth.userId,
        transport,
        server,
        lastSeenAt: Date.now(),
      });

      await server.connect(transport);
      await transport.handleRequest(req as unknown as IncomingMessage, res, req.body);
    } catch (error) {
      next(error);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const auth = req.auth;
      const rawSessionId = req.headers['mcp-session-id'];
      const sessionId = typeof rawSessionId === 'string' ? rawSessionId : undefined;
      if (!auth || !sessionId) {
        res
          .status(HTTP_STATUS.BAD_REQUEST)
          .json(jsonRpcError('MCP_SESSION_REQUIRED', 'Missing mcp-session-id header.'));
        return;
      }
      const existing = sessions.get(sessionId);
      if (!existing) {
        res
          .status(HTTP_STATUS.NOT_FOUND)
          .json(jsonRpcError('MCP_SESSION_NOT_FOUND', 'MCP session not found.'));
        return;
      }
      if (existing.userId !== auth.userId) {
        res
          .status(HTTP_STATUS.FORBIDDEN)
          .json(
            jsonRpcError(
              'MCP_SESSION_FORBIDDEN',
              'You are not authorized to access this MCP session.',
            ),
          );
        return;
      }
      existing.lastSeenAt = Date.now();
      await existing.transport.handleRequest(req as unknown as IncomingMessage, res);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/', async (req, res, next) => {
    try {
      const auth = req.auth;
      const rawSessionId = req.headers['mcp-session-id'];
      const sessionId = typeof rawSessionId === 'string' ? rawSessionId : undefined;
      if (!auth || !sessionId) {
        res
          .status(HTTP_STATUS.BAD_REQUEST)
          .json(jsonRpcError('MCP_SESSION_REQUIRED', 'Missing mcp-session-id header.'));
        return;
      }
      const existing = sessions.get(sessionId);
      if (!existing) {
        res
          .status(HTTP_STATUS.NOT_FOUND)
          .json(jsonRpcError('MCP_SESSION_NOT_FOUND', 'MCP session not found.'));
        return;
      }
      if (existing.userId !== auth.userId) {
        res
          .status(HTTP_STATUS.FORBIDDEN)
          .json(
            jsonRpcError(
              'MCP_SESSION_FORBIDDEN',
              'You are not authorized to close this MCP session.',
            ),
          );
        return;
      }
      await existing.transport.handleRequest(req as unknown as IncomingMessage, res);
      sessions.delete(sessionId);
    } catch (error) {
      next(error);
    }
  });

  return {
    router,
    closeAllSessions: async () => {
      clearInterval(cleanupTimer);
      const closing = [...sessions.values()].map((s) => s.transport.close().catch(() => undefined));
      sessions.clear();
      await Promise.all(closing);
    },
  };
}
