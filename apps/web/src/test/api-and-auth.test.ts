import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@twiggy/shared';
import { ApiClientError, apiRequest, configureApiAuth } from '../lib/api-client';
import { queryClient } from '../lib/query-client';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';
import { useGenieStore } from '../stores/genie-store';
import { useProfileStore } from '../stores/profile-store';

const sampleAuth: AuthResponse = {
  user: {
    id: 'u-1',
    email: 'test@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-25T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'access-token-1',
    refreshToken: 'refresh-token-1',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

describe('API client & auth state management', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().clearSession();
    configureApiAuth({
      getAccessToken: () => useAuthStore.getState().accessToken,
      onTokensRefreshed: (auth) => {
        useAuthStore.getState().setSession(auth);
      },
      onAuthFailure: () => {
        useAuthStore.getState().clearSession();
      },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('keeps access token in memory only and clears all stores + query cache on logout', () => {
    useAuthStore.getState().setSession(sampleAuth);
    useCartStore.getState().setItemCount(3);
    useGenieStore.getState().setActiveConversationId('conv-1');
    useProfileStore.getState().setActiveAddressId('addr-1');
    queryClient.setQueryData(['cart'], { subtotalPaise: 5000 });

    expect(window.localStorage.length).toBe(0);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    useAuthStore.getState().clearSession();

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useCartStore.getState().lastKnownItemCount).toBe(0);
    expect(useGenieStore.getState().activeConversationId).toBeNull();
    expect(useProfileStore.getState().activeAddressId).toBeNull();
    expect(queryClient.getQueryData(['cart'])).toBeUndefined();
  });

  it('attaches Bearer token and retries once after refreshing on 401', async () => {
    useAuthStore.getState().setSession(sampleAuth);
    const refreshedAuth: AuthResponse = {
      ...sampleAuth,
      tokens: { ...sampleAuth.tokens, accessToken: 'access-token-2' },
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. Initial call returns 401
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'INVALID_TOKEN', message: 'expired' },
            timestamp: new Date().toISOString(),
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 2. Refresh cookie call succeeds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: refreshedAuth,
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 3. Retry succeeds with new token
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { ok: true },
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    globalThis.fetch = fetchMock;

    const result = await apiRequest<{ ok: boolean }>('/auth/me');
    expect(result).toEqual({ ok: true });
    expect(useAuthStore.getState().accessToken).toBe('access-token-2');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const retryHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Record<string, string>;
    expect(retryHeaders.Authorization).toBe('Bearer access-token-2');
  });

  it('clears session if token refresh fails and supports AbortController cancellation', async () => {
    useAuthStore.getState().setSession(sampleAuth);
    globalThis.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'expired' },
            timestamp: new Date().toISOString(),
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response('{}', { status: 401 }));

    await expect(apiRequest('/auth/me')).rejects.toBeInstanceOf(ApiClientError);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    // Pre-aborted AbortController surfaces REQUEST_CANCELLED without invoking fetch
    const abortFetchSpy = vi.fn<typeof fetch>();
    globalThis.fetch = abortFetchSpy;
    const ac = new AbortController();
    ac.abort();
    await expect(
      apiRequest('/health', { skipAuth: true, signal: ac.signal }),
    ).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
    });
    expect(abortFetchSpy).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent 401 token refreshes into a single refresh request', async () => {
    useAuthStore.getState().setSession(sampleAuth);
    const refreshedAuth: AuthResponse = {
      ...sampleAuth,
      tokens: { ...sampleAuth.tokens, accessToken: 'access-token-concurrent' },
    };

    let refreshCount = 0;
    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        return new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  success: true,
                  data: refreshedAuth,
                  timestamp: new Date().toISOString(),
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }, 20);
        });
      }

      if (headers.Authorization === 'Bearer access-token-concurrent') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: { ok: true },
              timestamp: new Date().toISOString(),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }

      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'EXPIRED_TOKEN', message: 'expired' },
            timestamp: new Date().toISOString(),
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });

    const [r1, r2] = await Promise.all([
      apiRequest<{ ok: boolean }>('/users/me/profile'),
      apiRequest<{ ok: boolean }>('/users/me/addresses'),
    ]);

    expect(r1).toEqual({ ok: true });
    expect(r2).toEqual({ ok: true });
    expect(refreshCount).toBe(1);
    expect(useAuthStore.getState().accessToken).toBe('access-token-concurrent');
  });

  it('deduplicates StrictMode initializeSession calls and handles missing cookie safely', async () => {
    useAuthStore.setState({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isInitialized: false,
      needsOnboarding: false,
    });

    const refreshSpy = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: sampleAuth,
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    globalThis.fetch = refreshSpy;

    await Promise.all([
      useAuthStore.getState().initializeSession(),
      useAuthStore.getState().initializeSession(),
    ]);

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isInitialized).toBe(true);

    // Failed cookie restoration leaves session cleanly unauthenticated
    useAuthStore.setState({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isInitialized: false,
      needsOnboarding: false,
    });
    globalThis.fetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('{}', { status: 401 })),
    );

    await useAuthStore.getState().initializeSession();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().isInitialized).toBe(true);
  });
});
