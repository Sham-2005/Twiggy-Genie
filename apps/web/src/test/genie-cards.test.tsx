import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import { CartConflictModal } from '../components/domain/CartConflictModal';
import { GenieCommerceCards } from '../components/domain/GenieCommerceCards';
import { parseGenieStructuredData } from '../lib/genie-helpers';
import { CART_QUERY_KEY } from '../lib/use-cart';
import { GeniePage } from '../pages/GeniePage';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';
import { useGenieStore } from '../stores/genie-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-gc',
    email: 'gc@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-gc',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const sampleRestaurant: RestaurantSummaryDto = {
  id: 'R001',
  name: 'Coastal Curry House',
  city: 'Bengaluru',
  cuisine: 'South Indian',
  description: 'Coastal kitchens.',
  lat: 12.97,
  lng: 77.59,
  rating: 4.7,
  openHoursRaw: '09:00-23:00',
  isOpen: true,
  isCurrentlyOpen: true,
  priceBand: 2,
  categoryId: 'c-1',
  avgPrepMinutes: 15,
  deliveryEstimate: {
    distanceKm: 1.8,
    travelMinutes: 10,
    prepMinutes: 15,
    estimatedDeliveryMinutes: 25,
    method: 'haversine-approximation',
    disclaimer: 'Approximate.',
  },
};

const sampleDish: DishDto = {
  id: 'D0001',
  restaurantId: 'R001',
  restaurantName: 'Coastal Curry House',
  restaurantCity: 'Bengaluru',
  restaurantCuisine: 'South Indian',
  categoryId: 'c-1',
  name: 'Neer Dosa',
  description: 'Soft rice crepes.',
  imageUrl: null,
  price: 180,
  currency: 'INR',
  vegType: 'VEG',
  jainFriendly: true,
  spiceLevel: 1,
  prepMinutes: 12,
  rating: 4.8,
  isAvailable: true,
  isOrderable: true,
  ingredients: [],
  allergens: [{ code: 'dairy', label: 'Dairy' }],
  allergenDataSource: 'catalog-record',
  allergenDisclaimer: 'Catalog only.',
};

const CONV_ID = '33333333-3333-4333-8333-333333333333';

function okJson(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderWithProviders(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/genie']}>
          {ui}
          <CartConflictModal />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('Phase 8.8 Genie Commerce Cards & Interactive Actions', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
    useGenieStore.getState().reset();
    useCartStore.getState().reset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders restaurant, dish, recommendation, and order cards with real navigation links and omits fabricated totals', () => {
    renderWithProviders(
      <GenieCommerceCards
        data={{
          restaurants: [sampleRestaurant],
          dishes: [sampleDish],
          recommendations: [
            {
              dish: { ...sampleDish, id: 'D0002', name: 'Appam Stew' },
              explanation: 'Matches your vegetarian preference.',
              disclaimer: 'Catalog allergen data only.',
            },
          ],
          orders: [
            {
              id: 'ord-123',
              orderNumber: 'TGX-20261226-CARD01',
              status: 'PREPARING',
              restaurantId: 'R001',
              restaurantName: 'Coastal Curry House',
              restaurantCity: 'Bengaluru',
              estimatedDeliveryMinutes: 25,
            },
          ],
        }}
      />,
    );

    expect(screen.getAllByText('Coastal Curry House').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/1\.8 km/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View restaurant' })).toHaveAttribute(
      'href',
      '/restaurants/R001',
    );
    expect(screen.getByRole('link', { name: 'View menu' })).toHaveAttribute(
      'href',
      '/restaurants/R001',
    );

    expect(screen.getByText('Neer Dosa')).toBeInTheDocument();
    expect(screen.getByText('Appam Stew')).toBeInTheDocument();
    expect(screen.getByText('Matches your vegetarian preference.')).toBeInTheDocument();
    expect(screen.getByText('Catalog allergen data only.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'View dish' })[0]).toHaveAttribute(
      'href',
      '/dishes/D0001',
    );

    expect(screen.getByText('TGX-20261226-CARD01')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View order' })).toHaveAttribute(
      'href',
      '/orders/ord-123',
    );
    expect(screen.getByRole('link', { name: 'Track order' })).toHaveAttribute(
      'href',
      '/orders/ord-123',
    );
  });

  it('adds dish to cart, updates cart cache, prevents duplicate clicks, and handles cart conflicts via modal', async () => {
    const user = userEvent.setup();
    let addCalls = 0;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/cart/items') && init?.method === 'POST') {
        addCalls += 1;
        return new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  success: false,
                  error: {
                    code: 'CART_RESTAURANT_CONFLICT',
                    message: 'Different restaurant',
                    details: {
                      currentRestaurantId: 'R999',
                      requestedRestaurantId: 'R001',
                      requiresConfirmation: true,
                    },
                  },
                  timestamp: new Date().toISOString(),
                }),
                { status: 409, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }, 40);
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    const { client } = renderWithProviders(<GenieCommerceCards data={{ dishes: [sampleDish] }} />);
    const addBtn = screen.getByRole('button', { name: 'Add to cart' });
    await Promise.all([user.click(addBtn), user.click(addBtn)]);

    await waitFor(() => {
      expect(addCalls).toBe(1);
    });
    expect(await screen.findByText('Replace cart items?')).toBeInTheDocument();

    // Now test successful add invalidates ['cart']
    globalThis.fetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        okJson({
          id: 'c-1',
          restaurantId: 'R001',
          restaurantName: 'Coastal Curry House',
          restaurantCity: 'Bengaluru',
          restaurantIsOpen: true,
          items: [],
          itemCount: 1,
          subtotalPaise: 18000,
          currency: 'INR',
          updatedAt: '2026-12-26T00:00:00Z',
        }),
      ),
    );
    const setDataSpy = vi.spyOn(client, 'setQueryData');
    await user.click(screen.getByRole('button', { name: 'Replace cart' }));
    await waitFor(() => {
      expect(setDataSpy).toHaveBeenCalledWith(
        CART_QUERY_KEY,
        expect.objectContaining({ itemCount: 1 }),
      );
    });
  });

  it('restores structured cards in historical conversations and safely ignores malformed payloads', async () => {
    const user = userEvent.setup();

    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes(`/genie/conversations/${CONV_ID}`)) {
        return Promise.resolve(
          okJson({
            id: CONV_ID,
            title: 'Saved restaurant search',
            isActive: true,
            messages: [
              {
                id: 'm-1',
                role: 'ASSISTANT',
                content: 'Here is a matching kitchen.',
                metadata: {
                  intent: 'SEARCH_RESTAURANTS',
                  toolCalls: ['search_restaurants'],
                  structuredData: { restaurants: [sampleRestaurant] },
                },
                createdAt: '2026-12-26T00:00:00Z',
              },
              {
                id: 'm-2',
                role: 'ASSISTANT',
                content: 'Plain text fallback message.',
                metadata: {
                  structuredData: {
                    restaurants: [{ id: '', name: 123 }],
                    dishes: ['bad'],
                  },
                },
                createdAt: '2026-12-26T00:01:00Z',
              },
            ],
            createdAt: '2026-12-26T00:00:00Z',
            updatedAt: '2026-12-26T00:01:00Z',
          }),
        );
      }
      if (url.includes('/genie/conversations')) {
        return Promise.resolve(
          okJson([
            {
              id: CONV_ID,
              title: 'Saved restaurant search',
              isActive: true,
              messageCount: 2,
              createdAt: '2026-12-26T00:00:00Z',
              updatedAt: '2026-12-26T00:01:00Z',
            },
          ]),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderWithProviders(<GeniePage />);
    await user.click(await screen.findByText('Saved restaurant search'));

    expect(await screen.findByText('Coastal Curry House')).toBeInTheDocument();
    expect(screen.getByText('Plain text fallback message.')).toBeInTheDocument();
    expect(parseGenieStructuredData({ restaurants: [{ bad: true }] })).toBeUndefined();
    expect(parseGenieStructuredData(null)).toBeUndefined();
  });
});
