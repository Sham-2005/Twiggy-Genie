import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../components/layout/ErrorBoundary';
import { NetworkStatusBanner } from '../components/layout/NetworkStatusBanner';
import { ApiClientError } from '../lib/api-client';
import { shouldRetryQuery } from '../lib/query-client';

function ThrowingView({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('SECRET_INTERNAL_STACK_TRACE_XYZ');
  return <p>Healthy view</p>;
}

describe('Phase 9.5 — Frontend Error Handling & Safe Retry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('catches render errors cleanly without leaking internal exception messages or stack traces', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    const { rerender } = render(
      <ErrorBoundary>
        <ThrowingView shouldThrow />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Unable to display this view')).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_INTERNAL_STACK_TRACE_XYZ/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go home' })).toBeInTheDocument();

    rerender(
      <ErrorBoundary>
        <ThrowingView shouldThrow={false} />
      </ErrorBoundary>,
    );
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Healthy view')).toBeInTheDocument();
  });

  it('retries only transient query failures and never retries 4xx or cancelled requests', () => {
    expect(shouldRetryQuery(0, new ApiClientError(0, 'NETWORK_ERROR', 'down'))).toBe(true);
    expect(shouldRetryQuery(1, new ApiClientError(503, 'SERVICE_BUSY', 'busy'))).toBe(true);
    expect(shouldRetryQuery(2, new ApiClientError(503, 'SERVICE_BUSY', 'busy'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError(400, 'BAD_REQUEST', 'bad'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError(401, 'UNAUTHORIZED', 'auth'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError(403, 'FORBIDDEN', 'no'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError(404, 'NOT_FOUND', 'missing'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError(409, 'CONFLICT', 'conflict'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError(408, 'REQUEST_CANCELLED', 'abort'))).toBe(false);
  });

  it('surfaces offline banner on network drop and clears on reconnect', () => {
    render(<NetworkStatusBanner />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/offline/i);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
