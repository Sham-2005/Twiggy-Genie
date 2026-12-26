/**
 * Reusable bounded retry helper with exponential backoff + jitter and optional timeout.
 * Strictly prohibits unbounded retry loops; safe only for idempotent operations.
 */

export interface RetryOptions {
  readonly maxAttempts: number; // Including initial attempt; clamped to 1..5
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly shouldRetry?: (error: unknown, attempt: number) => boolean;
  readonly onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

export async function withTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  label = 'operation',
): Promise<T> {
  const safeMs = Math.max(50, timeoutMs);
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${safeMs}ms`));
        }, safeMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(5, Math.floor(options.maxAttempts)));
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 150);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 2000);
  const shouldRetry = options.shouldRetry ?? (() => true);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !shouldRetry(error, attempt)) {
        throw error;
      }
      const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.floor(Math.random() * Math.max(1, Math.round(expDelay * 0.25)));
      const delayMs = expDelay + jitter;
      options.onRetry?.(error, attempt, delayMs);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, delayMs);
        t.unref();
      });
    }
  }
  throw lastError;
}
