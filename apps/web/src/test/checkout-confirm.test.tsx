import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthResponse,
  CartDto,
  CheckoutPreviewDto,
  OrderDto,
  UserProfileDto,
} from '@twiggy/shared';
import { CheckoutPage } from '../pages/CheckoutPage';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-ord',
    email: 'order@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-ord',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const mockAddress = {
  id: '11111111-1111-4111-8111-111111111111',
  label: 'Home',
  line1: '12 MG Road',
  line2: null,
  landmark: null,
  city: 'Bengaluru',
  state: 'Karnataka',
  postalCode: '560001',
  country: 'IN',
  lat: 12.9716,
  lng: 77.5946,
  isDefault: true,
  createdAt: '2026-12-26T00:00:00Z',
  updatedAt: '2026-12-26T00:00:00Z',
};

const mockProfile: UserProfileDto = {
  id: 'p-ord',
  userId: 'u-ord',
  fullName: 'Vikram Nair',
  phone: null,
  preferredCity: 'Bengaluru',
  cuisinePreferences: [],
  spicePreference: 2,
  budgetMin: null,
  budgetMax: null,
  defaultAddressId: mockAddress.id,
  dietaryPreferences: [],
  allergies: [],
  addresses: [mockAddress],
  updatedAt: '2026-12-26T00:00:00Z',
};

const mockCart: CartDto = {
  id: 'cart-ord',
  restaurantId: 'R001',
  restaurantName: 'Royal Tandoor',
  restaurantCity: 'Bengaluru',
  restaurantIsOpen: true,
  items: [
    {
      id: 'item-1',
      dishId: 'D0001',
      dishName: 'Butter Paneer',
      quantity: 2,
      unitPricePaise: 30000,
      lineTotalPaise: 60000,
      isAvailable: true,
      isOrderable: true,
      vegType: 'VEG',
      jainFriendly: false,
      allergens: [],
      notes: null,
    },
  ],
  itemCount: 2,
  subtotalPaise: 60000,
  currency: 'INR',
  updatedAt: '2026-12-26T00:00:00Z',
};

function makePreview(overrides?: Partial<CheckoutPreviewDto>): CheckoutPreviewDto {
  return {
    confirmationId: 'conf_live_001',
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    requiresHighValueConfirmation: false,
    highValueConfirmed: false,
    highValueThresholdPaise: 200000,
    paymentMethod: 'COD',
    restaurant: {
      id: 'R001',
      name: 'Royal Tandoor',
      city: 'Bengaluru',
      cuisine: 'North Indian',
      isCurrentlyOpen: true,
    },
    deliveryAddress: mockAddress,
    items: [
      {
        dishId: 'D0001',
        dishName: 'Butter Paneer',
        quantity: 2,
        unitPricePaise: 30000,
        lineTotalPaise: 60000,
        notes: null,
      },
    ],
    pricing: {
      currency: 'INR',
      subtotalPaise: 60000,
      discountPaise: 0,
      couponCode: null,
      taxableAmountPaise: 60000,
      taxPaise: 3000,
      deliveryFeePaise: 3500,
      platformFeePaise: 500,
      totalPaise: 67000,
      totalRupees: '670.00',
      disclosure: {
        taxRateBps: 500,
        taxLabel: 'GST (5%)',
        deliveryBasePaise: 2500,
        deliveryPerKmPaise: 500,
        freeDeliveryThresholdPaise: 99900,
        platformFeePaise: 500,
      },
    },
    estimatedDeliveryMinutes: 30,
    estimatedDistanceKm: 2.0,
    safetyWarnings: [],
    ...overrides,
  };
}

function makeOrder(overrides?: Partial<OrderDto>): OrderDto {
  return {
    id: 'ord-uuid-1234',
    orderNumber: 'TGX-20261226-ABC123',
    status: 'PLACED',
    restaurant: {
      id: 'R001',
      name: 'Royal Tandoor',
      city: 'Bengaluru',
      cuisine: 'North Indian',
    },
    deliveryAddress: {
      label: 'Home',
      line1: '12 MG Road',
      city: 'Bengaluru',
    },
    items: [
      {
        id: 'oi-1',
        dishId: 'D0001',
        dishName: 'Butter Paneer',
        quantity: 2,
        unitPricePaise: 30000,
        lineTotalPaise: 60000,
        notes: null,
      },
    ],
    pricing: {
      currency: 'INR',
      subtotalPaise: 60000,
      discountPaise: 0,
      deliveryFeePaise: 3500,
      platformFeePaise: 500,
      taxPaise: 3000,
      totalPaise: 67000,
      couponCode: null,
    },
    paymentMethod: 'COD',
    paymentStatus: 'PENDING',
    payment: null,
    estimatedPrepMinutes: 15,
    estimatedDeliveryMinutes: 30,
    cancellationReason: null,
    cancelledAt: null,
    notes: null,
    statusHistory: [
      { fromStatus: null, toStatus: 'PLACED', reason: 'Placed', createdAt: '2026-12-26T00:00:00Z' },
    ],
    placedAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z',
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

function renderCheckout(ui: ReactNode = <CheckoutPage />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/checkout']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.4.3 Final Order Confirmation & Placement', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
    useCartStore.getState().setItemCount(2);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('places a normal COD order after explicit consent, sends idempotencyKey, clears cart, and renders success screen', async () => {
    const user = userEvent.setup();
    let orderCalls = 0;
    let lastOrderBody: Record<string, unknown> = {};

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) return Promise.resolve(okJson(makePreview(), 201));
      if (url.endsWith('/orders') && (init?.method ?? 'GET') === 'POST') {
        orderCalls += 1;
        const raw = init?.body;
        lastOrderBody = JSON.parse(typeof raw === 'string' ? raw : '{}') as Record<string, unknown>;
        return Promise.resolve(okJson(makeOrder(), 201));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('button', { name: 'Review Order' }));

    const placeBtn = await screen.findByRole('button', { name: 'Confirm and Place Order' });
    expect(placeBtn).toBeDisabled();

    // Explicit consent required
    await user.click(screen.getByRole('checkbox'));
    expect(placeBtn).toBeEnabled();

    await user.click(placeBtn);

    expect(await screen.findByRole('heading', { name: 'Order placed!' })).toBeInTheDocument();
    expect(screen.getByText('TGX-20261226-ABC123')).toBeInTheDocument();
    expect(screen.getByText('ord-uuid-1234')).toBeInTheDocument();
    expect(screen.getByText('Status: PLACED')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View order' })).toHaveAttribute(
      'href',
      '/orders/ord-uuid-1234',
    );
    expect(useCartStore.getState().lastKnownItemCount).toBe(0);
    expect(orderCalls).toBe(1);
    expect(lastOrderBody).toMatchObject({
      confirmationId: 'conf_live_001',
      explicitConfirm: true,
    });
    expect(typeof lastOrderBody.idempotencyKey).toBe('string');
  });

  it('requires separate high-value confirmation (> ₹2,000) via /checkout/confirm before placing order', async () => {
    const user = userEvent.setup();
    let confirmCalls = 0;
    let lastOrderBody: Record<string, unknown> = {};

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) {
        return Promise.resolve(
          okJson(
            makePreview({
              requiresHighValueConfirmation: true,
              highValueConfirmed: false,
              pricing: { ...makePreview().pricing, totalPaise: 250000, totalRupees: '2500.00' },
            }),
            201,
          ),
        );
      }
      if (url.endsWith('/checkout/confirm')) {
        confirmCalls += 1;
        return Promise.resolve(
          okJson({
            confirmationId: 'conf_live_001',
            highValueConfirmed: true,
            expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
          }),
        );
      }
      if (url.endsWith('/orders') && (init?.method ?? 'GET') === 'POST') {
        const raw = init?.body;
        lastOrderBody = JSON.parse(typeof raw === 'string' ? raw : '{}') as Record<string, unknown>;
        return Promise.resolve(okJson(makeOrder(), 201));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('button', { name: 'Review Order' }));

    const placeBtn = await screen.findByRole('button', { name: 'Confirm and Place Order' });
    const checkboxes = screen.getAllByRole('checkbox');
    // Check final consent ONLY -> still blocked until high-value confirmed!
    const consentBox = checkboxes[checkboxes.length - 1];
    if (consentBox) await user.click(consentBox);
    expect(placeBtn).toBeDisabled();

    // Check high-value acknowledgment box and call /checkout/confirm
    const hvBox = checkboxes[0];
    if (hvBox) await user.click(hvBox);
    await user.click(screen.getByRole('button', { name: 'Acknowledge high-value order' }));

    await waitFor(() => {
      expect(confirmCalls).toBe(1);
      expect(placeBtn).toBeEnabled();
    });

    await user.click(placeBtn);
    expect(await screen.findByRole('heading', { name: 'Order placed!' })).toBeInTheDocument();
    expect(lastOrderBody.highValueConfirmed).toBe(true);
  });

  it('shows ONLINE_PLACEHOLDER disclosure without collecting card/CVV/UPI credentials', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('radio', { name: /Online payment/i }));

    expect(screen.getByText(/No card numbers, CVV, banking credentials/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/card number|cvv|upi pin/i)).not.toBeInTheDocument();
  });

  it('handles expired confirmation failure cleanly without showing success screen or clearing cart', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) return Promise.resolve(okJson(makePreview(), 201));
      if (url.endsWith('/orders') && (init?.method ?? 'GET') === 'POST') {
        return Promise.resolve(
          errorJson('CONFIRMATION_EXPIRED', 'Checkout confirmation has expired.', 410),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('button', { name: 'Review Order' }));
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm and Place Order' }));

    expect(await screen.findByText(/Checkout confirmation has expired/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Order placed!' })).not.toBeInTheDocument();
    expect(useCartStore.getState().lastKnownItemCount).toBe(2);
  });

  it('supports exact idempotencyKey reconciliation via Check order status when placement hits a network error', async () => {
    const user = userEvent.setup();
    let capturedKey: string | undefined;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) return Promise.resolve(okJson(makePreview(), 201));
      if (url.endsWith('/orders') && method === 'POST') {
        const raw = init?.body;
        const parsed = JSON.parse(typeof raw === 'string' ? raw : '{}') as {
          idempotencyKey?: string;
        };
        capturedKey = parsed.idempotencyKey;
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      if (url.includes('/orders?page=1&limit=10') && method === 'GET') {
        return Promise.resolve(
          okJson({
            items: capturedKey ? [makeOrder({ idempotencyKey: capturedKey })] : [],
            pagination: {
              page: 1,
              limit: 10,
              total: capturedKey ? 1 : 0,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('button', { name: 'Review Order' }));
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm and Place Order' }));

    expect(
      await screen.findByText(/We lost connection while placing your order/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check order status' }));

    expect(await screen.findByRole('heading', { name: 'Order placed!' })).toBeInTheDocument();
    expect(useCartStore.getState().lastKnownItemCount).toBe(0);
  });

  it('does not falsely claim success when reconciliation finds only an ambiguous amount/restaurant match without idempotencyKey', async () => {
    const user = userEvent.setup();

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) return Promise.resolve(okJson(makePreview(), 201));
      if (url.endsWith('/orders') && method === 'POST') {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      if (url.includes('/orders?page=1&limit=10') && method === 'GET') {
        return Promise.resolve(
          okJson({
            items: [makeOrder({ idempotencyKey: 'some-other-key' })],
            pagination: {
              page: 1,
              limit: 10,
              total: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('button', { name: 'Review Order' }));
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm and Place Order' }));

    await user.click(await screen.findByRole('button', { name: 'Check order status' }));
    expect(
      await screen.findByText(/Could not confirm this exact order by idempotency key/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Order placed!' })).not.toBeInTheDocument();
    expect(useCartStore.getState().lastKnownItemCount).toBe(2);
  });

  it('prevents duplicate order submission clicks', async () => {
    const user = userEvent.setup();
    let postCount = 0;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) return Promise.resolve(okJson(makePreview(), 201));
      if (url.endsWith('/orders') && (init?.method ?? 'GET') === 'POST') {
        postCount += 1;
        return new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(okJson(makeOrder(), 201));
          }, 50);
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    await user.click(await screen.findByRole('button', { name: 'Review Order' }));
    await user.click(await screen.findByRole('checkbox'));

    const placeBtn = screen.getByRole('button', { name: 'Confirm and Place Order' });
    await Promise.all([user.click(placeBtn), user.click(placeBtn)]);

    expect(await screen.findByRole('heading', { name: 'Order placed!' })).toBeInTheDocument();
    expect(postCount).toBe(1);
  });
});
