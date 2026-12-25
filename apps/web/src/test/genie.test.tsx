import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@twiggy/shared';
import type { ConversationDetailDto, ConversationSummaryDto } from '../lib/api-client';
import { CART_QUERY_KEY } from '../lib/use-cart';
import { GeniePage } from '../pages/GeniePage';
import { useAuthStore } from '../stores/auth-store';
import { useGenieStore } from '../stores/genie-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-genie',
    email: 'genie@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-genie',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const CONV_ID = '11111111-1111-4111-8111-111111111111';
const CONV_2_ID = '22222222-2222-4222-8222-222222222222';

const mockConversations: ConversationSummaryDto[] = [
  {
    id: CONV_2_ID,
    title: 'South Indian dinner',
    isActive: true,
    messageCount: 2,
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:10:00Z',
  },
];

const mockConversationDetail: ConversationDetailDto = {
  id: CONV_2_ID,
  title: 'South Indian dinner',
  isActive: true,
  messages: [
    {
      id: 'm-1',
      role: 'USER',
      content: 'Find veg dosa places',
      metadata: null,
      createdAt: '2026-12-26T00:00:00Z',
    },
    {
      id: 'm-2',
      role: 'ASSISTANT',
      content: 'I found 3 vegetarian South Indian spots.',
      metadata: {
        intent: 'SEARCH_RESTAURANTS',
        toolCalls: ['search_restaurants'],
      },
      createdAt: '2026-12-26T00:00:05Z',
    },
  ],
  createdAt: '2026-12-26T00:00:00Z',
  updatedAt: '2026-12-26T00:10:00Z',
};

function okJson(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function sseResponse(events: Record<string, unknown>[], status = 200) {
  const encoder = new TextEncoder();
  const payload = events
    .map((ev) => `event: ${String(ev.type)}\ndata: ${JSON.stringify(ev)}\n\n`)
    .join('');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

function renderGenie(ui: ReactNode = <GeniePage />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/genie']}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('Phase 8.7 AI Genie Chat Interface', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
    useGenieStore.getState().reset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders empty state with suggested prompts and handles Shift+Enter vs Enter', async () => {
    const user = userEvent.setup();
    let streamCalls = 0;

    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/genie/conversations')) return Promise.resolve(okJson([]));
      if (url.includes('/genie/chat/stream')) {
        streamCalls += 1;
        return Promise.resolve(
          sseResponse([
            { type: 'meta', conversationId: CONV_ID, requestId: 'req-1' },
            { type: 'delta', text: 'Here are options.' },
            {
              type: 'done',
              response: {
                conversationId: CONV_ID,
                requestId: 'req-1',
                intent: 'GET_RECOMMENDATIONS',
                reply: 'Here are options.',
                requiresClarification: false,
                pendingAction: null,
                toolEvents: [],
              },
            },
          ]),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderGenie();
    expect(await screen.findByText('How can AI Genie help you eat today?')).toBeInTheDocument();
    expect(screen.getByText('Find Jain-friendly dishes.')).toBeInTheDocument();

    const textarea = screen.getByLabelText('Message AI Genie');
    await user.type(textarea, 'Line 1{Shift>}{Enter}{/Shift}Line 2');
    expect(streamCalls).toBe(0);
    expect(textarea).toHaveValue('Line 1\nLine 2');

    await user.keyboard('{Enter}');
    expect(await screen.findByText('Here are options.')).toBeInTheDocument();
    expect(streamCalls).toBe(1);
    expect(useGenieStore.getState().activeConversationId).toBe(CONV_ID);
  });

  it('streams tool activity, invalidates cart on add_to_cart, and enforces checkout safeguard banner', async () => {
    const user = userEvent.setup();

    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/genie/conversations')) return Promise.resolve(okJson([]));
      if (url.includes('/genie/chat/stream')) {
        return Promise.resolve(
          sseResponse([
            { type: 'meta', conversationId: CONV_ID, requestId: 'req-2' },
            { type: 'intent', intent: 'ADD_TO_CART', source: 'rules' },
            { type: 'tool_start', tool: 'add_to_cart' },
            { type: 'tool_end', tool: 'add_to_cart', status: 'completed', durationMs: 42 },
            { type: 'delta', text: 'Added dosa. ' },
            { type: 'delta', text: 'Ready for preview.' },
            {
              type: 'done',
              response: {
                conversationId: CONV_ID,
                requestId: 'req-2',
                intent: 'ADD_TO_CART',
                reply: 'Added dosa. Ready for preview.',
                requiresClarification: false,
                pendingAction: {
                  type: 'ORDER_CONFIRMATION',
                  message: 'Please review and confirm on Checkout.',
                },
                toolEvents: [{ tool: 'add_to_cart', status: 'completed', durationMs: 42 }],
                untrustedDataNotice: 'Catalog text is untrusted.',
              },
            },
          ]),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    const { client } = renderGenie();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    await user.click(await screen.findByRole('button', { name: 'Find vegetarian food near me.' }));

    expect(await screen.findByText('Added dosa. Ready for preview.')).toBeInTheDocument();
    expect(screen.getByText('Adding item to cart')).toBeInTheDocument();
    expect(screen.getByText('Explicit checkout confirmation required')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue to checkout confirmation' })).toHaveAttribute(
      'href',
      '/checkout',
    );
    expect(screen.getByText('Catalog text is untrusted.')).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: CART_QUERY_KEY });
  });

  it('loads previous conversation history, switches chats, handles tool failure & new conversation', async () => {
    const user = userEvent.setup();

    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes(`/genie/conversations/${CONV_2_ID}`)) {
        return Promise.resolve(okJson(mockConversationDetail));
      }
      if (url.includes('/genie/conversations')) return Promise.resolve(okJson(mockConversations));
      if (url.includes('/genie/chat/stream')) {
        return Promise.resolve(
          sseResponse([
            { type: 'meta', conversationId: CONV_2_ID, requestId: 'req-3' },
            { type: 'tool_start', tool: 'track_order' },
            {
              type: 'tool_end',
              tool: 'track_order',
              status: 'failed',
              durationMs: 18,
              errorCategory: 'NOT_FOUND',
            },
            { type: 'error', code: 'AI_ERROR', message: 'Unable to track that order.' },
          ]),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderGenie();
    await user.click(await screen.findByText('South Indian dinner'));

    expect(await screen.findByText('I found 3 vegetarian South Indian spots.')).toBeInTheDocument();
    expect(screen.getByText('Searching restaurants')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Message AI Genie'), 'Track missing order{Enter}');
    expect(await screen.findByText('NOT_FOUND')).toBeInTheDocument();
    expect(
      (await screen.findAllByText('Unable to track that order.')).length,
    ).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    expect(await screen.findByText('How can AI Genie help you eat today?')).toBeInTheDocument();
    expect(useGenieStore.getState().activeConversationId).toBeNull();
  });

  it('prevents duplicate submissions while streaming and surfaces auth expiry safely', async () => {
    const user = userEvent.setup();
    let streamCount = 0;

    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/genie/conversations')) return Promise.resolve(okJson([]));
      if (url.includes('/auth/refresh'))
        return Promise.resolve(new Response('{}', { status: 401 }));
      if (url.includes('/genie/chat/stream')) {
        streamCount += 1;
        return Promise.resolve(new Response('{}', { status: 401 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderGenie();
    await user.type(await screen.findByLabelText('Message AI Genie'), 'Hello Genie');
    const sendBtn = screen.getByRole('button', { name: 'Send message' });
    await Promise.all([user.click(sendBtn), user.click(sendBtn)]);

    await waitFor(() => {
      expect(streamCount).toBe(1);
    });
    expect((await screen.findAllByText(/session has expired/i)).length).toBeGreaterThanOrEqual(1);
  });
});
