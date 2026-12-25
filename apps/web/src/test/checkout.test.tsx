import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, CartDto, CheckoutPreviewDto, UserProfileDto } from '@twiggy/shared';
import { CheckoutPage } from '../pages/CheckoutPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-co',
    email: 'co@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-co',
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

const mockAddress2 = {
  ...mockAddress,
  id: '22222222-2222-4222-8222-222222222222',
  label: 'Work',
  line1: '99 Indiranagar',
  isDefault: false,
};

const mockProfile: UserProfileDto = {
  id: 'p-co',
  userId: 'u-co',
  fullName: 'Rohan Mehta',
  phone: null,
  preferredCity: 'Bengaluru',
  cuisinePreferences: [],
  spicePreference: 2,
  budgetMin: null,
  budgetMax: null,
  defaultAddressId: mockAddress.id,
  dietaryPreferences: [],
  allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
  addresses: [mockAddress, mockAddress2],
  updatedAt: '2026-12-26T00:00:00Z',
};

const mockCartItem: CartDto['items'][number] = {
  id: 'item-1',
  dishId: 'D0001',
  dishName: 'Paneer Tikka Masala',
  quantity: 2,
  unitPricePaise: 30000,
  lineTotalPaise: 60000,
  isAvailable: true,
  isOrderable: true,
  vegType: 'VEG',
  jainFriendly: false,
  allergens: [],
  notes: null,
};

const mockCart: CartDto = {
  id: 'cart-co',
  restaurantId: 'R001',
  restaurantName: 'Royal Tandoor',
  restaurantCity: 'Bengaluru',
  restaurantIsOpen: true,
  items: [mockCartItem],
  itemCount: 2,
  subtotalPaise: 60000,
  currency: 'INR',
  updatedAt: '2026-12-26T00:00:00Z',
};

function makePreview(overrides?: Partial<CheckoutPreviewDto>): CheckoutPreviewDto {
  return {
    confirmationId: 'conf_abc123',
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
        dishName: 'Paneer Tikka Masala',
        quantity: 2,
        unitPricePaise: 30000,
        lineTotalPaise: 60000,
        notes: null,
      },
    ],
    pricing: {
      currency: 'INR',
      subtotalPaise: 60000,
      discountPaise: 10000,
      couponCode: 'WELCOME100',
      taxableAmountPaise: 50000,
      taxPaise: 2500,
      deliveryFeePaise: 3500,
      platformFeePaise: 500,
      totalPaise: 56500,
      totalRupees: '565.00',
      disclosure: {
        taxRateBps: 500,
        taxLabel: 'GST (5%)',
        deliveryBasePaise: 2500,
        deliveryPerKmPaise: 500,
        freeDeliveryThresholdPaise: 99900,
        platformFeePaise: 500,
      },
    },
    estimatedDeliveryMinutes: 32,
    estimatedDistanceKm: 2.4,
    safetyWarnings: [
      {
        dishId: 'D0001',
        dishName: 'Paneer Tikka Masala',
        severity: 'ALLERGEN_CONFLICT',
        code: 'ALLERGEN_PEANUT',
        reason: 'Dish contains catalog allergen "peanut" listed in your allergy profile.',
      },
    ],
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

describe('Phase 8.4.2 Checkout & Order Preview', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('shows empty state when cart has no items', async () => {
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart'))
        return Promise.resolve(okJson({ ...mockCart, items: [], itemCount: 0, subtotalPaise: 0 }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
  });

  it('generates authoritative preview with pricing breakdown, warnings, and invalidates on selection change', async () => {
    const user = userEvent.setup();
    const calledEndpoints: string[] = [];

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calledEndpoints.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) return Promise.resolve(okJson(makePreview(), 201));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();

    expect(await screen.findByText('Royal Tandoor')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review Order' }));

    expect(await screen.findByText('conf_abc123')).toBeInTheDocument();
    expect(screen.getAllByText('₹565').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('-₹100')).toBeInTheDocument();
    expect(screen.getByText('GST (5%)')).toBeInTheDocument();
    expect(screen.getByText(/~32 mins/i)).toBeInTheDocument();
    expect(screen.getByText(/contains catalog allergen "peanut"/i)).toBeInTheDocument();

    // Ensure no order-placement or high-value confirmation endpoint was called
    expect(calledEndpoints.some((e) => e.includes('/orders'))).toBe(false);
    expect(calledEndpoints.some((e) => e.includes('/checkout/confirm'))).toBe(false);

    // Changing delivery address invalidates the displayed preview
    await user.click(screen.getByRole('radio', { name: /Work/i }));
    expect(
      await screen.findByText(/Your cart or checkout selections changed/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('conf_abc123')).not.toBeInTheDocument();
  });

  it('handles coupon errors, high-value warnings, and expired previews', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(mockCart));
      if (url.endsWith('/checkout/preview')) {
        const rawBody = init?.body;
        const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as {
          couponCode?: string;
        };
        if (body.couponCode === 'BADCODE') {
          return Promise.resolve(errorJson('COUPON_INVALID', 'Coupon is invalid or expired.', 400));
        }
        return Promise.resolve(
          okJson(
            makePreview({
              requiresHighValueConfirmation: true,
              expiresAt: new Date(Date.now() - 5_000).toISOString(),
            }),
            201,
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();

    const couponInput = await screen.findByLabelText('Coupon code');
    await user.type(couponInput, 'BADCODE');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Coupon is invalid or expired.')).toBeInTheDocument();

    await user.clear(couponInput);
    await user.click(screen.getByRole('button', { name: 'Review Order' }));

    await waitFor(() => {
      expect(screen.getByText(/High-value order notice/i)).toBeInTheDocument();
      expect(screen.getByText('Preview expired')).toBeInTheDocument();
    });
  });

  it('blocks Review Order when restaurant is closed or cart has unavailable items', async () => {
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.endsWith('/cart')) {
        return Promise.resolve(
          okJson({
            ...mockCart,
            restaurantIsOpen: false,
            items: [{ ...mockCartItem, isAvailable: false, isOrderable: false }],
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderCheckout();
    expect(await screen.findByText(/is currently closed/i)).toBeInTheDocument();
    expect(screen.getByText(/are unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled();
  });
});
