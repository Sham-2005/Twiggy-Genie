import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@twiggy/shared';
import { GeniePage } from '../pages/GeniePage';
import { useAuthStore } from '../stores/auth-store';
import { useGenieStore } from '../stores/genie-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-ml-91',
    email: 'ml@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-ml-91',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

function getUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function makeSseResponse(events: unknown[]): Response {
  const encoder = new TextEncoder();
  const body = events.map((ev) => `data: ${JSON.stringify(ev)}\n\n`).join('');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(body));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('Phase 9.1 — Multilingual Genie UI', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    useAuthStore.getState().setSession(mockAuth);
    useGenieStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('defaults to Auto, sends selected preferredLanguage, displays response language badge, and resets on logout', async () => {
    const user = userEvent.setup();
    const sentBodies: Record<string, unknown>[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getUrl(input);
        if (url.includes('/genie/conversations')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ success: true, data: [], timestamp: '2026-12-26T10:00:00.000Z' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.endsWith('/genie/chat/stream')) {
          const parsed = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
            string,
            unknown
          >;
          sentBodies.push(parsed);
          return Promise.resolve(
            makeSseResponse([
              { type: 'meta', conversationId: 'conv-ml-1', requestId: 'req-1' },
              {
                type: 'intent',
                intent: 'SEARCH_RESTAURANTS',
                source: 'rules',
                language: 'hi',
              },
              {
                type: 'done',
                response: {
                  conversationId: 'conv-ml-1',
                  requestId: 'req-1',
                  intent: 'SEARCH_RESTAURANTS',
                  language: 'hi',
                  reply: 'यहाँ 1 खुला रेस्टोरेंट मिला है: Spice Route Kitchen (R001)।',
                  requiresClarification: false,
                  pendingAction: null,
                  toolEvents: [],
                },
              },
            ]),
          );
        }
        return Promise.resolve(new Response('{}', { status: 404 }));
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GeniePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const selector = screen.getByLabelText('Response language');
    expect(selector).toHaveValue('auto');

    await user.selectOptions(selector, 'hi');
    expect(useGenieStore.getState().preferredLanguage).toBe('hi');

    await user.type(screen.getByLabelText('Message AI Genie'), 'Find restaurants near me{Enter}');

    await waitFor(() => {
      expect(sentBodies[0]).toMatchObject({
        message: 'Find restaurants near me',
        preferredLanguage: 'hi',
      });
    });

    expect(
      await screen.findByText('यहाँ 1 खुला रेस्टोरेंट मिला है: Spice Route Kitchen (R001)।'),
    ).toBeInTheDocument();
    expect(screen.getByText('हिन्दी')).toBeInTheDocument();

    useAuthStore.getState().clearSession();
    expect(useGenieStore.getState().preferredLanguage).toBe('auto');
  });
});
