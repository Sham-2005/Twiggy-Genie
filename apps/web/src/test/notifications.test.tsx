import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, NotificationDto } from '@twiggy/shared';
import { NotificationBell } from '../components/layout/NotificationBell';
import { NOTIFICATION_POLL_INTERVAL_MS } from '../lib/use-notifications';
import { NotificationsPage } from '../pages/NotificationsPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-notif-89',
    email: 'notif@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-notif-89',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const NOTIF_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOTIF_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeNotification(overrides?: Partial<NotificationDto>): NotificationDto {
  return {
    id: NOTIF_1,
    type: 'ORDER_PLACED',
    title: 'Order placed',
    message: 'Your order TGX-20261226-001 with Spice Garden has been placed.',
    readAt: null,
    createdAt: '2026-12-26T10:00:00.000Z',
    metadata: {
      orderId: ORDER_ID,
      orderNumber: 'TGX-20261226-001',
      status: 'PLACED',
      restaurantName: 'Spice Garden',
    },
    ...overrides,
  };
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function okResponse(data: unknown): Response {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: '2026-12-26T10:00:00.000Z' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      timestamp: '2026-12-26T10:00:00.000Z',
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderWithApp(ui: ReactNode, initialPath = '/notifications') {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/notifications" element={ui} />
          <Route path="/bell" element={ui} />
          <Route path="/orders/:orderId" element={<div>Order detail destination</div>} />
          <Route path="/discover" element={<div>Discover destination</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.9 — Notifications & Activity Center UI', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('uses explicit 30s polling interval and skips fetches when logged out', () => {
    expect(NOTIFICATION_POLL_INTERVAL_MS).toBe(30_000);
    useAuthStore.getState().clearSession();

    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);

    renderWithApp(<NotificationBell />, '/bell');
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows unread badge, opens dropdown, navigates to order on click, and marks read', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);

        if (url.endsWith('/notifications/unread-count')) {
          return Promise.resolve(okResponse({ unreadCount: 2 }));
        }
        if (url.includes('/notifications?')) {
          return Promise.resolve(
            okResponse({
              items: [
                makeNotification(),
                makeNotification({
                  id: NOTIF_2,
                  type: 'RECOMMENDATION',
                  title: 'Fresh picks for lunch',
                  message: 'New vegetarian dishes match your preferences.',
                  readAt: '2026-12-26T09:00:00.000Z',
                  metadata: null,
                }),
              ],
              pagination: {
                page: 1,
                limit: 8,
                total: 2,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (method === 'PATCH' && url.includes(`/notifications/${NOTIF_1}/read`)) {
          return Promise.resolve(
            okResponse(makeNotification({ readAt: '2026-12-26T10:05:00.000Z' })),
          );
        }
        return Promise.resolve(errorResponse(404, 'NOT_FOUND', 'Unexpected URL'));
      }),
    );

    renderWithApp(<NotificationBell />, '/bell');

    await waitFor(() => {
      expect(screen.getByTestId('notification-badge')).toHaveTextContent('2');
    });

    await user.click(screen.getByRole('button', { name: 'Notifications (2 unread)' }));
    expect(await screen.findByText('Order placed')).toBeInTheDocument();
    expect(screen.getByText('Refreshes every 30s (polling)')).toBeInTheDocument();

    await user.click(screen.getByText('Order placed'));
    expect(await screen.findByText('Order detail destination')).toBeInTheDocument();
    expect(calls.some((c) => c.startsWith('PATCH ') && c.includes(`${NOTIF_1}/read`))).toBe(true);
  });

  it('caps badge display at 99+ and supports mark-all-read from the bell dropdown', async () => {
    const user = userEvent.setup();
    let unreadCount = 120;

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        const method = init?.method ?? 'GET';

        if (url.endsWith('/notifications/unread-count')) {
          return Promise.resolve(okResponse({ unreadCount }));
        }
        if (url.includes('/notifications?')) {
          return Promise.resolve(
            okResponse({
              items: [makeNotification()],
              pagination: {
                page: 1,
                limit: 8,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (method === 'POST' && url.endsWith('/notifications/read-all')) {
          unreadCount = 0;
          return Promise.resolve(okResponse({ updatedCount: 120 }));
        }
        return Promise.resolve(errorResponse(404, 'NOT_FOUND', 'Unexpected URL'));
      }),
    );

    renderWithApp(<NotificationBell />, '/bell');

    await waitFor(() => {
      expect(screen.getByTestId('notification-badge')).toHaveTextContent('99+');
    });

    await user.click(screen.getByRole('button', { name: 'Notifications (120 unread)' }));
    await user.click(await screen.findByRole('button', { name: 'Mark all read' }));

    await waitFor(() => {
      expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
    });
  });

  it('renders /notifications empty state, handles API failure with retry, and discloses polling', async () => {
    const user = userEvent.setup();
    let failNext = true;

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getRequestUrl(input);
        if (url.endsWith('/notifications/unread-count')) {
          return Promise.resolve(okResponse({ unreadCount: 0 }));
        }
        if (failNext) {
          failNext = false;
          return Promise.resolve(errorResponse(500, 'SERVER_ERROR', 'Database offline'));
        }
        return Promise.resolve(
          okResponse({
            items: [],
            pagination: {
              page: 1,
              limit: 15,
              total: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }),
    );

    renderWithApp(<NotificationsPage />, '/notifications');

    expect(await screen.findByText('Unable to load notifications')).toBeInTheDocument();
    expect(screen.getByText(/every 30 seconds via polling/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No notifications yet')).toBeInTheDocument();
  });

  it('supports unread filter, mark read, delete, and pagination on /notifications', async () => {
    const user = userEvent.setup();
    const seenUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        const method = init?.method ?? 'GET';
        seenUrls.push(`${method} ${url}`);

        if (url.endsWith('/notifications/unread-count')) {
          return Promise.resolve(okResponse({ unreadCount: 1 }));
        }
        if (method === 'PATCH' && url.includes(`${NOTIF_1}/read`)) {
          return Promise.resolve(
            okResponse(makeNotification({ readAt: '2026-12-26T10:15:00.000Z' })),
          );
        }
        if (method === 'DELETE' && url.includes(NOTIF_1)) {
          return Promise.resolve(okResponse({ deleted: true }));
        }
        if (url.includes('unreadOnly=true')) {
          return Promise.resolve(
            okResponse({
              items: [makeNotification()],
              pagination: {
                page: 1,
                limit: 15,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (url.includes('page=2')) {
          return Promise.resolve(
            okResponse({
              items: [
                makeNotification({
                  id: NOTIF_2,
                  type: 'ORDER_CANCELLED',
                  title: 'Order cancelled',
                  message: 'Your order TGX-OLD was cancelled.',
                  readAt: '2026-12-25T10:00:00.000Z',
                }),
              ],
              pagination: {
                page: 2,
                limit: 15,
                total: 16,
                totalPages: 2,
                hasNextPage: false,
                hasPrevPage: true,
              },
            }),
          );
        }
        return Promise.resolve(
          okResponse({
            items: [makeNotification()],
            pagination: {
              page: 1,
              limit: 15,
              total: 16,
              totalPages: 2,
              hasNextPage: true,
              hasPrevPage: false,
            },
          }),
        );
      }),
    );

    renderWithApp(<NotificationsPage />, '/notifications');

    expect(await screen.findByRole('heading', { name: 'Order placed' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View order/i })).toHaveAttribute(
      'href',
      `/orders/${ORDER_ID}`,
    );

    // Mark read & delete
    await user.click(screen.getByRole('button', { name: 'Mark read' }));
    await waitFor(() => {
      expect(seenUrls.some((u) => u.startsWith('PATCH ') && u.includes(`${NOTIF_1}/read`))).toBe(
        true,
      );
    });

    await user.click(screen.getByRole('button', { name: 'Delete notification: Order placed' }));
    await waitFor(() => {
      expect(seenUrls.some((u) => u.startsWith('DELETE ') && u.includes(NOTIF_1))).toBe(true);
    });

    // Pagination Next
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Order cancelled' })).toBeInTheDocument();

    // Unread filter tab
    await user.click(screen.getByRole('tab', { name: 'Unread' }));
    await waitFor(() => {
      expect(seenUrls.some((u) => u.includes('unreadOnly=true'))).toBe(true);
    });
  });

  it('clears session on 401 when refresh fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getRequestUrl(input);
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(errorResponse(401, 'UNAUTHORIZED', 'Refresh expired'));
        }
        return Promise.resolve(errorResponse(401, 'UNAUTHORIZED', 'Access token expired'));
      }),
    );

    renderWithApp(<NotificationsPage />, '/notifications');

    await waitFor(() => {
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });
  });
});
