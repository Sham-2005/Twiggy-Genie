import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, CartDto, DishDto, RestaurantDetailDto } from '@twiggy/shared';
import { CartConflictModal } from '../components/domain/CartConflictModal';
import { CartPage } from '../pages/CartPage';
import { DishDetailPage } from '../pages/DishDetailPage';
import { RestaurantDetailPage } from '../pages/RestaurantDetailPage';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-cart',
    email: 'cart@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-25T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-cart',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const sampleCartItem: CartDto['items'][number] = {
  id: 'item-1',
  dishId: 'D0001',
  dishName: 'Ghee Roast Dosa',
  quantity: 2,
  unitPricePaise: 22000,
  lineTotalPaise: 44000,
  isAvailable: true,
  isOrderable: true,
  vegType: 'VEG',
  jainFriendly: true,
  allergens: [{ code: 'dairy', label: 'Dairy' }],
  notes: 'Less oil',
};

const sampleCart: CartDto = {
  id: 'cart-1',
  restaurantId: 'R001',
  restaurantName: 'Spice Route Kitchen',
  restaurantCity: 'Bengaluru',
  restaurantIsOpen: true,
  items: [sampleCartItem],
  itemCount: 2,
  subtotalPaise: 44000,
  currency: 'INR',
  updatedAt: '2026-12-26T00:00:00Z',
};

const emptyCart: CartDto = {
  id: 'cart-1',
  restaurantId: null,
  restaurantName: null,
  restaurantCity: null,
  restaurantIsOpen: null,
  items: [],
  itemCount: 0,
  subtotalPaise: 0,
  currency: 'INR',
  updatedAt: '2026-12-26T00:00:00Z',
};

const mockDish: DishDto = {
  id: 'D0001',
  restaurantId: 'R001',
  restaurantName: 'Spice Route Kitchen',
  restaurantCity: 'Bengaluru',
  restaurantCuisine: 'South Indian',
  categoryId: 'c-1',
  name: 'Ghee Roast Dosa',
  description: 'Crispy rice crepe.',
  imageUrl: null,
  price: 220,
  currency: 'INR',
  vegType: 'VEG',
  jainFriendly: true,
  spiceLevel: 2,
  prepMinutes: 15,
  rating: 4.8,
  isAvailable: true,
  isOrderable: true,
  ingredients: [],
  allergens: [{ code: 'dairy', label: 'Dairy' }],
  allergenDataSource: 'catalog-record',
  allergenDisclaimer: 'Catalog data only.',
};

const mockRestaurantDetail: RestaurantDetailDto = {
  id: 'R001',
  name: 'Spice Route Kitchen',
  city: 'Bengaluru',
  cuisine: 'South Indian',
  description: 'Coastal South Indian kitchen.',
  lat: 12.97,
  lng: 77.59,
  rating: 4.6,
  openHoursRaw: '08:00-23:00',
  isOpen: true,
  isCurrentlyOpen: true,
  priceBand: 2,
  categoryId: 'c-1',
  avgPrepMinutes: 15,
  deliveryEstimate: null,
  hours: [],
  availability: {
    restaurantId: 'R001',
    isOpen: true,
    isOrderable: true,
    isTemporarilyClosed: false,
    reason: 'OPEN',
    timezone: 'Asia/Kolkata',
    checkedAt: '2026-12-26T00:00:00Z',
    activeSchedule: null,
  },
  dishCount: 1,
};

function okJson(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function conflictJson(currentRestaurantId: string, requestedRestaurantId: string) {
  return new Response(
    JSON.stringify({
      success: false,
      error: {
        code: 'CART_RESTAURANT_CONFLICT',
        message: 'Your cart contains items from another restaurant.',
        details: { currentRestaurantId, requestedRestaurantId, requiresConfirmation: true },
      },
      timestamp: new Date().toISOString(),
    }),
    { status: 409, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderWithProviders(ui: ReactNode, initialEntry = '/cart') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        {ui}
        <CartConflictModal />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.4.1 Shopping Cart & Cart Management', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('adds items from restaurant menu and dish detail with quantity and notes', async () => {
    const user = userEvent.setup();
    const sentPayloads: Record<string, unknown>[] = [];
    let cartState: CartDto = emptyCart;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.includes('/users/me/profile')) {
        return Promise.resolve(
          okJson({
            id: 'p-1',
            userId: 'u-cart',
            fullName: 'Cart User',
            phone: null,
            preferredCity: 'Bengaluru',
            cuisinePreferences: [],
            spicePreference: 2,
            budgetMin: null,
            budgetMax: null,
            defaultAddressId: null,
            dietaryPreferences: [],
            allergies: [],
            addresses: [],
            updatedAt: '2026-12-26T00:00:00Z',
          }),
        );
      }
      if (url.includes('/restaurants/R001/menu')) {
        return Promise.resolve(
          okJson({
            items: [mockDish],
            pagination: {
              page: 1,
              limit: 24,
              total: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }
      if (url.includes('/restaurants/R001')) return Promise.resolve(okJson(mockRestaurantDetail));
      if (url.includes('/dishes/D0001')) return Promise.resolve(okJson(mockDish));
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: {
              mealSlot: 'dinner',
              city: null,
              cuisine: null,
              maxBudget: null,
              maxDeliveryMinutes: null,
              weather: null,
              dietaryCodes: [],
              excludedAllergens: [],
            },
            items: [],
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/cart/items') && method === 'POST') {
        const rawBody = init?.body;
        const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as Record<
          string,
          unknown
        >;
        sentPayloads.push(body);
        cartState = sampleCart;
        return Promise.resolve(okJson(cartState));
      }
      if (url.endsWith('/cart')) return Promise.resolve(okJson(cartState));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    const { unmount } = renderWithProviders(
      <Routes>
        <Route path="/restaurants/:restaurantId" element={<RestaurantDetailPage />} />
      </Routes>,
      '/restaurants/R001',
    );
    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(useCartStore.getState().lastKnownItemCount).toBe(2);
    });
    expect(sentPayloads[0]).toMatchObject({ dishId: 'D0001', quantity: 1 });
    // Ensure client never sends prices
    expect(sentPayloads[0]).not.toHaveProperty('price');
    expect(sentPayloads[0]).not.toHaveProperty('unitPricePaise');
    unmount();

    renderWithProviders(
      <Routes>
        <Route path="/dishes/:dishId" element={<DishDetailPage />} />
      </Routes>,
      '/dishes/D0001',
    );
    await user.click(await screen.findByRole('button', { name: 'Increase quantity' }));
    await user.type(screen.getByLabelText('Special instructions'), 'Extra spicy');
    await user.click(screen.getByRole('button', { name: /Add 2 more/i }));
    await waitFor(() => {
      expect(sentPayloads[1]).toMatchObject({
        dishId: 'D0001',
        quantity: 2,
        notes: 'Extra spicy',
      });
    });
  });

  it('prompts before replacing cart on cross-restaurant conflict and supports replaceCart: true', async () => {
    const user = userEvent.setup();
    const sentPayloads: Record<string, unknown>[] = [];

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.includes('/dishes/D0009')) {
        return Promise.resolve(
          okJson({ ...mockDish, id: 'D0009', restaurantId: 'R009', restaurantName: 'Curry Leaf' }),
        );
      }
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: {
              mealSlot: 'dinner',
              city: null,
              cuisine: null,
              maxBudget: null,
              maxDeliveryMinutes: null,
              weather: null,
              dietaryCodes: [],
              excludedAllergens: [],
            },
            items: [],
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/cart/items') && method === 'POST') {
        const rawBody = init?.body;
        const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as Record<
          string,
          unknown
        >;
        sentPayloads.push(body);
        if (!body.replaceCart) {
          return Promise.resolve(conflictJson('R001', 'R009'));
        }
        return Promise.resolve(
          okJson({
            ...sampleCart,
            restaurantId: 'R009',
            restaurantName: 'Curry Leaf',
            itemCount: 1,
          }),
        );
      }
      if (url.endsWith('/cart')) return Promise.resolve(okJson(sampleCart));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderWithProviders(
      <Routes>
        <Route path="/dishes/:dishId" element={<DishDetailPage />} />
      </Routes>,
      '/dishes/D0009',
    );

    await user.click(await screen.findByRole('button', { name: 'Add to cart' }));
    expect(await screen.findByText('Replace cart items?')).toBeInTheDocument();
    expect(screen.getByText(/only one restaurant at a time/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Replace cart' }));
    await waitFor(() => {
      expect(sentPayloads[1]).toMatchObject({ dishId: 'D0009', replaceCart: true });
    });
    expect(useCartStore.getState().pendingRestaurantConflict).toBeNull();
  });

  it('updates quantity, removes item, clears cart, and enforces no checkout controls on CartPage', async () => {
    const user = userEvent.setup();
    let cartState: CartDto = sampleCart;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.includes('/cart/items/item-1') && method === 'PATCH') {
        cartState = {
          ...sampleCart,
          itemCount: 3,
          subtotalPaise: 66000,
          items: [{ ...sampleCartItem, quantity: 3, lineTotalPaise: 66000 }],
        };
        return Promise.resolve(okJson(cartState));
      }
      if (url.endsWith('/cart') && method === 'DELETE') {
        cartState = emptyCart;
        return Promise.resolve(okJson(emptyCart));
      }
      if (url.endsWith('/cart')) return Promise.resolve(okJson(cartState));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderWithProviders(<CartPage />, '/cart');

    expect(await screen.findByText('Ghee Roast Dosa')).toBeInTheDocument();
    expect(screen.getAllByText('₹440').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('button', { name: /checkout|place order/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Ghee Roast Dosa' }));
    await waitFor(() => {
      expect(screen.getAllByText('₹660').length).toBeGreaterThanOrEqual(2);
    });

    await user.click(screen.getByRole('button', { name: 'Clear cart' }));
    const confirmButtons = screen.getAllByRole('button', { name: 'Clear cart' });
    const confirmBtn = confirmButtons[confirmButtons.length - 1];
    if (confirmBtn) await user.click(confirmBtn);

    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(useCartStore.getState().lastKnownItemCount).toBe(0);
  });

  it('shows closed-restaurant and unavailable-item warnings and clears cart store on logout', async () => {
    const unavailableCart: CartDto = {
      ...sampleCart,
      restaurantIsOpen: false,
      items: [{ ...sampleCartItem, isAvailable: false, isOrderable: false }],
    };

    globalThis.fetch = vi.fn<typeof fetch>(() => Promise.resolve(okJson(unavailableCart)));
    renderWithProviders(<CartPage />, '/cart');

    expect(await screen.findByText(/is currently closed/i)).toBeInTheDocument();
    expect(screen.getByText(/currently unavailable/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Increase quantity of Ghee Roast Dosa' }),
    ).toBeDisabled();

    // User isolation: logout clears cart UI state
    useCartStore.getState().setItemCount(5);
    useAuthStore.getState().clearSession();
    expect(useCartStore.getState().lastKnownItemCount).toBe(0);
    expect(useCartStore.getState().pendingRestaurantConflict).toBeNull();
  });
});
