import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, OrderDto, OrderTrackingDto } from '@twiggy/shared';
import { OrderProgressTracker } from '../components/domain/OrderProgressTracker';
import { OrderDetailPage } from '../pages/OrderDetailPage';
import { OrdersPage } from '../pages/OrdersPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-ord-85',
    email: 'orders@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-ord-85',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function makeOrder(overrides?: Partial<OrderDto>): OrderDto {
  return {
    id: ORDER_ID,
    orderNumber: 'TGX-20261226-001122',
    status: 'PLACED',
    restaurant: {
      id: 'R001',
      name: 'Spice Route Kitchen',
      city: 'Bengaluru',
      cuisine: 'South Indian',
    },
    deliveryAddress: {
      label: 'Home',
      line1: '12 MG Road',
      line2: 'Apt 4B',
      landmark: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
    },
    items: [
      {
        id: 'oi-1',
        dishId: 'D0001',
        dishName: 'Ghee Roast Dosa',
        quantity: 2,
        unitPricePaise: 22000,
        lineTotalPaise: 44000,
        notes: 'Extra chutney',
      },
    ],
    pricing: {
      currency: 'INR',
      subtotalPaise: 44000,
      discountPaise: 4000,
      deliveryFeePaise: 3000,
      platformFeePaise: 500,
      taxPaise: 2000,
      totalPaise: 45500,
      couponCode: 'SAVE40',
    },
    paymentMethod: 'COD',
    paymentStatus: 'PENDING',
    payment: null,
    estimatedPrepMinutes: 15,
    estimatedDeliveryMinutes: 30,
    cancellationReason: null,
    cancelledAt: null,
    notes: 'Ring bell once',
    statusHistory: [
      {
        fromStatus: null,
        toStatus: 'PLACED',
        reason: 'Order placed with explicit user confirmation.',
        createdAt: '2026-12-26T01:00:00.000Z',
      },
    ],
    placedAt: '2026-12-26T01:00:00.000Z',
    updatedAt: '2026-12-26T01:00:00.000Z',
    ...overrides,
  };
}

function makeTracking(overrides?: Partial<OrderTrackingDto>): OrderTrackingDto {
  return {
    orderId: ORDER_ID,
    orderNumber: 'TGX-20261226-001122',
    status: 'PLACED',
    isSimulatedProgress: true,
    trackingDisclaimer:
      'Delivery progress and ETA are simulated from order status transitions; no live GPS tracking is used.',
    estimatedDeliveryMinutes: 30,
    restaurant: {
      id: 'R001',
      name: 'Spice Route Kitchen',
      city: 'Bengaluru',
      cuisine: 'South Indian',
    },
    items: [{ dishId: 'D0001', dishName: 'Ghee Roast Dosa', quantity: 2 }],
    timeline: [
      {
        fromStatus: null,
        toStatus: 'PLACED',
        reason: 'Order placed with explicit user confirmation.',
        createdAt: '2026-12-26T01:00:00.000Z',
      },
    ],
    paymentStatus: 'PENDING',
    canCancel: true,
    ...overrides,
  };
}

function okJson(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errorJson(code: string, message: string, status = 400) {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      timestamp: new Date().toISOString(),
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderWithQuery(ui: ReactNode, initialEntry = '/orders') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.5 Order History, Tracking & Cancellation', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders empty state, API failure retry, and paginated order history on /orders', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      okJson({
        items: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: false,
        },
      }),
    );

    const { unmount } = renderWithQuery(<OrdersPage />, '/orders');
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
    unmount();

    globalThis.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(errorJson('SERVER_ERROR', 'Orders temporarily unavailable.', 500))
      .mockResolvedValueOnce(
        okJson({
          items: [makeOrder()],
          pagination: {
            page: 1,
            limit: 10,
            total: 12,
            totalPages: 2,
            hasNextPage: true,
            hasPrevPage: false,
          },
        }),
      )
      .mockResolvedValueOnce(
        okJson({
          items: [
            makeOrder({
              id: '22222222-2222-4222-8222-222222222222',
              orderNumber: 'TGX-20261226-PAGE2',
              status: 'DELIVERED',
            }),
          ],
          pagination: {
            page: 2,
            limit: 10,
            total: 12,
            totalPages: 2,
            hasNextPage: false,
            hasPrevPage: true,
          },
        }),
      );

    renderWithQuery(<OrdersPage />, '/orders');
    expect(await screen.findByText('Orders temporarily unavailable.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('TGX-20261226-001122')).toBeInTheDocument();
    expect(screen.getByText('₹455')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('TGX-20261226-PAGE2')).toBeInTheDocument();
  });

  it('renders order details, tracking progress, pricing breakdown, manual refresh, and cancels eligible order', async () => {
    const user = userEvent.setup();
    let orderState = makeOrder();
    let trackingState = makeTracking();
    let cancelCalls = 0;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.endsWith(`/orders/${ORDER_ID}/cancel`) && method === 'POST') {
        cancelCalls += 1;
        orderState = makeOrder({
          status: 'CANCELLED',
          cancellationReason: 'Changed plans',
          cancelledAt: '2026-12-26T01:05:00.000Z',
          statusHistory: [
            ...orderState.statusHistory,
            {
              fromStatus: 'PLACED',
              toStatus: 'CANCELLED',
              reason: 'Changed plans',
              createdAt: '2026-12-26T01:05:00.000Z',
            },
          ],
        });
        trackingState = makeTracking({
          status: 'CANCELLED',
          canCancel: false,
          timeline: orderState.statusHistory,
        });
        return Promise.resolve(okJson(orderState));
      }
      if (url.endsWith(`/orders/${ORDER_ID}/track`)) {
        return Promise.resolve(okJson(trackingState));
      }
      if (url.endsWith(`/orders/${ORDER_ID}`)) {
        return Promise.resolve(okJson(orderState));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderWithQuery(
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>,
      `/orders/${ORDER_ID}`,
    );

    expect(await screen.findByText('Order TGX-20261226-001122')).toBeInTheDocument();
    expect(screen.getByText(ORDER_ID)).toBeInTheDocument();
    expect(screen.getByText(/no live GPS tracking/i)).toBeInTheDocument();
    expect(screen.getByText('-₹40')).toBeInTheDocument();
    expect(screen.getByText('Auto-refreshing')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Refresh status' }));
    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(await screen.findByText('Cancel this order?')).toBeInTheDocument();

    // Short reason rejected client-side
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }));
    expect(await screen.findByText(/at least 3 characters/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Reason for cancellation'), 'Changed plans');
    const confirmBtn = screen.getByRole('button', { name: 'Confirm cancellation' });
    await Promise.all([user.click(confirmBtn), user.click(confirmBtn)]);

    await waitFor(() => {
      expect(cancelCalls).toBe(1);
      expect(screen.getByText('Order cancelled')).toBeInTheDocument();
    });
    expect(screen.getByText(/Reason: Changed plans/i)).toBeInTheDocument();
    // Terminal state stops auto-refresh badge and hides Cancel button
    expect(screen.queryByText('Auto-refreshing')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('handles cancellation API failure without altering order status and hides cancel when ineligible', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith(`/orders/${ORDER_ID}/cancel`) && init?.method === 'POST') {
        return Promise.resolve(
          errorJson(
            'ORDER_NOT_CANCELLABLE',
            'Orders in status "PREPARING" cannot be cancelled.',
            409,
          ),
        );
      }
      if (url.endsWith(`/orders/${ORDER_ID}/track`)) {
        return Promise.resolve(okJson(makeTracking({ canCancel: true })));
      }
      if (url.endsWith(`/orders/${ORDER_ID}`)) {
        return Promise.resolve(okJson(makeOrder()));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    const { unmount } = renderWithQuery(
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>,
      `/orders/${ORDER_ID}`,
    );

    await user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    await user.type(screen.getByLabelText('Reason for cancellation'), 'Mistake order');
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }));

    expect(
      await screen.findByText(/Orders in status "PREPARING" cannot be cancelled/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Order cancelled')).not.toBeInTheDocument();
    unmount();

    // Terminal DELIVERED order hides cancel button & stops auto-refreshing indicator
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith(`/orders/${ORDER_ID}/track`)) {
        return Promise.resolve(okJson(makeTracking({ status: 'DELIVERED', canCancel: false })));
      }
      if (url.endsWith(`/orders/${ORDER_ID}`)) {
        return Promise.resolve(okJson(makeOrder({ status: 'DELIVERED' })));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderWithQuery(
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>,
      `/orders/${ORDER_ID}`,
    );
    expect((await screen.findAllByText('Delivered')).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    expect(screen.queryByText('Auto-refreshing')).not.toBeInTheDocument();
  });

  it('handles unavailable/404 order details and unexpected order status safely', async () => {
    globalThis.fetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(errorJson('ORDER_NOT_FOUND', 'Order not found.', 404)),
    );

    renderWithQuery(
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>,
      '/orders/99999999-9999-4999-8999-999999999999',
    );
    expect(await screen.findByText('Order unavailable')).toBeInTheDocument();
    expect(screen.getByText('Order not found.')).toBeInTheDocument();

    render(<OrderProgressTracker status="AWAITING_CONFIRMATION" history={[]} />);
    expect(screen.getByText(/Current order status:/i)).toBeInTheDocument();
    expect(screen.getByText('Awaiting confirmation')).toBeInTheDocument();
  });
});
