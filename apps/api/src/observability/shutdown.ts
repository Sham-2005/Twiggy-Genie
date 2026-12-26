import type { Server } from 'node:http';
import type { StructuredLogger } from './logger.js';

export interface GracefulShutdownOptions {
  readonly server: Server;
  readonly logger: StructuredLogger;
  readonly timeoutMs?: number;
  readonly closeMcpSessions?: () => Promise<void>;
  readonly disconnectDatabase?: () => Promise<void>;
  readonly onComplete?: (exitCode: number) => void;
}

/**
 * Idempotent graceful shutdown coordinator.
 * - Ignores duplicate SIGINT/SIGTERM triggers.
 * - Stops accepting new HTTP connections and drains in-flight requests up to timeoutMs.
 * - Closes active MCP sessions and disconnects Prisma safely.
 */
export function createGracefulShutdown(
  options: GracefulShutdownOptions,
): (signal: string) => Promise<void> {
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 10_000);
  let shuttingDown = false;

  return async (signal: string): Promise<void> => {
    if (shuttingDown) {
      options.logger.warn('Shutdown already in progress; ignoring duplicate signal', {
        operation: 'server.shutdown',
        meta: { signal },
      });
      return;
    }
    shuttingDown = true;
    const t0 = Date.now();
    options.logger.info('Graceful shutdown initiated', {
      operation: 'server.shutdown',
      meta: { signal, timeoutMs },
    });

    let exitCode = 0;
    const timer = setTimeout(() => {
      options.logger.error('Graceful shutdown timed out; forcing close', {
        operation: 'server.shutdown',
        errorCode: 'SHUTDOWN_TIMEOUT',
        durationMs: Date.now() - t0,
      });
      options.onComplete?.(1);
    }, timeoutMs);
    timer.unref();

    try {
      await new Promise<void>((resolve, reject) => {
        options.server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    } catch (err) {
      exitCode = 1;
      options.logger.error('Error closing HTTP server', {
        operation: 'server.shutdown',
        errorCode: 'HTTP_CLOSE_ERROR',
        meta: { error: err instanceof Error ? err.message : 'unknown' },
      });
    }

    if (options.closeMcpSessions) {
      try {
        await options.closeMcpSessions();
      } catch (err) {
        exitCode = 1;
        options.logger.error('Error closing MCP sessions', {
          operation: 'server.shutdown',
          errorCode: 'MCP_CLOSE_ERROR',
          meta: { error: err instanceof Error ? err.message : 'unknown' },
        });
      }
    }

    if (options.disconnectDatabase) {
      try {
        await options.disconnectDatabase();
      } catch (err) {
        exitCode = 1;
        options.logger.error('Error disconnecting database', {
          operation: 'server.shutdown',
          errorCode: 'DB_CLOSE_ERROR',
          meta: { error: err instanceof Error ? err.message : 'unknown' },
        });
      }
    }

    clearTimeout(timer);
    options.logger.info('Graceful shutdown completed', {
      operation: 'server.shutdown',
      durationMs: Date.now() - t0,
      meta: { exitCode },
    });
    options.onComplete?.(exitCode);
  };
}
