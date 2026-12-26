import { QueryClient } from '@tanstack/react-query';
import { ApiClientError } from './api-client';

/**
 * Only retries idempotent read queries on transient network/5xx/timeout errors.
 * Never retries 4xx validation/auth/conflict errors or mutations (POST/checkout/orders).
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  if (error instanceof ApiClientError) {
    if (error.code === 'REQUEST_CANCELLED') return false;
    return (
      error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 502
    );
  }
  return true;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: shouldRetryQuery,
      retryDelay: (attemptIndex) => Math.min(4000, 500 * 2 ** attemptIndex),
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Never auto-retry mutations to preserve checkout, cart, and order idempotency safeguards.
      retry: 0,
    },
  },
});
