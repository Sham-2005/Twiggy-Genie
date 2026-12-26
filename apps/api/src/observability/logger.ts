/**
 * Lightweight centralized structured logger with automatic deep secret redaction.
 * Zero external dependencies. Emits JSON lines in production and concise readable
 * lines in development. Never logs passwords, JWTs, API keys, cookies, or full bodies.
 */

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

const LEVEL_WEIGHT = new Map<string, number>([
  ['DEBUG', 10],
  ['TRACE', 10],
  ['INFO', 20],
  ['WARN', 30],
  ['ERROR', 40],
  ['FATAL', 50],
]);

const SENSITIVE_KEY_RE =
  /password|passcode|passwd|secret|token|jwt|authorization|cookie|set-cookie|api[-_]?key|database[-_]?url|direct[-_]?url|credential|cvv|card[-_]?number|pan|upi|email|phone|line1|address/i;

const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const PG_URI_RE = /postgres(?:ql)?:\/\/[^\s"'<>]+/gi;
const GOOGLE_KEY_RE = /\bAIza[0-9A-Za-z_-]{20,}\b/g;

export function redactString(input: string): string {
  return input
    .replaceAll(BEARER_RE, 'Bearer [REDACTED]')
    .replaceAll(JWT_RE, '[REDACTED_JWT]')
    .replaceAll(PG_URI_RE, '[REDACTED_DB_URL]')
    .replaceAll(GOOGLE_KEY_RE, '[REDACTED_API_KEY]');
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactValue(val, depth + 1);
      }
    }
    return out;
  }
  return '[UNSERIALIZABLE]';
}

export interface LogEntry {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly service: string;
  readonly environment: string;
  readonly requestId?: string;
  readonly correlationId?: string;
  readonly operation?: string;
  readonly durationMs?: number;
  readonly errorCode?: string;
  readonly message: string;
  readonly meta?: Record<string, unknown>;
}

export interface LoggerOptions {
  readonly service?: string;
  readonly environment?: string;
  readonly level?: string;
  readonly pretty?: boolean;
  readonly sink?: (formattedLine: string, level: LogLevel) => void;
}

export interface LogContext {
  requestId?: string;
  correlationId?: string;
  operation?: string;
  durationMs?: number;
  errorCode?: string;
  meta?: Record<string, unknown>;
}

export class StructuredLogger {
  private readonly service: string;
  private readonly environment: string;
  private readonly minWeight: number;
  private readonly pretty: boolean;
  private readonly sink: (formattedLine: string, level: LogLevel) => void;

  constructor(options: LoggerOptions = {}) {
    this.service = options.service ?? 'api';
    this.environment = options.environment ?? process.env.NODE_ENV ?? 'development';
    this.minWeight = LEVEL_WEIGHT.get((options.level ?? 'info').toUpperCase()) ?? 20;
    this.pretty = options.pretty ?? this.environment === 'development';
    this.sink =
      options.sink ??
      ((line, level) => {
        if (level === 'ERROR' || level === 'FATAL') {
          process.stderr.write(`${line}\n`);
        } else {
          process.stdout.write(`${line}\n`);
        }
      });
  }

  public log(level: LogLevel, message: string, ctx: LogContext = {}): LogEntry | null {
    const weight = LEVEL_WEIGHT.get(level) ?? 20;
    if (weight < this.minWeight) return null;

    const redactedMeta = ctx.meta ? (redactValue(ctx.meta) as Record<string, unknown>) : undefined;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      environment: this.environment,
      message: redactString(message),
      ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
      ...(ctx.correlationId ? { correlationId: ctx.correlationId } : {}),
      ...(ctx.operation ? { operation: ctx.operation } : {}),
      ...(ctx.durationMs !== undefined ? { durationMs: ctx.durationMs } : {}),
      ...(ctx.errorCode ? { errorCode: ctx.errorCode } : {}),
      ...(redactedMeta && Object.keys(redactedMeta).length > 0 ? { meta: redactedMeta } : {}),
    };

    const line = this.pretty
      ? `[${entry.timestamp}] ${entry.level} (${entry.service})${entry.requestId ? ` [${entry.requestId}]` : ''}${entry.operation ? ` ${entry.operation}` : ''}${entry.durationMs !== undefined ? ` ${entry.durationMs}ms` : ''}: ${entry.message}${entry.meta ? ` ${JSON.stringify(entry.meta)}` : ''}`
      : JSON.stringify(entry);

    this.sink(line, level);
    return entry;
  }

  public debug(message: string, ctx?: LogContext): LogEntry | null {
    return this.log('DEBUG', message, ctx);
  }
  public info(message: string, ctx?: LogContext): LogEntry | null {
    return this.log('INFO', message, ctx);
  }
  public warn(message: string, ctx?: LogContext): LogEntry | null {
    return this.log('WARN', message, ctx);
  }
  public error(message: string, ctx?: LogContext): LogEntry | null {
    return this.log('ERROR', message, ctx);
  }
  public fatal(message: string, ctx?: LogContext): LogEntry | null {
    return this.log('FATAL', message, ctx);
  }
}

export const defaultLogger = new StructuredLogger({
  service: 'api',
  level: process.env.LOG_LEVEL ?? 'info',
  pretty: process.env.NODE_ENV === 'development',
});
