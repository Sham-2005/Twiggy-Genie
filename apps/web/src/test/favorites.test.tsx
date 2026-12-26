import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, CartDto, DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import { CartConflictModal } from '../components/domain/CartConflictModal';
import { DishDetailPage } from '../pages/DishDetailPage';
import { FavouritesPage } from '../pages/FavouritesPage';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-fav-810',
    email: 'fav@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-fav-810',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function makeDish(id: string, overrides?: Partial<DishDto>): DishDto {
  return {
    id,
    restaurantId: 'R001',
    restaurantName: 'Spice Garden',
    restaurantCity: 'Bengaluru',
    restaurantCuisine: 'South Indian',
    categoryId: null,
    name: id === 'D0001' ? 'Masala Dosa' : 'Filter Coffee',
    description: 'House favorite',
    imageUrl: null,
    price: id === 'D0001' ? 180 : 90,
    currency: 'INR',
    vegType: 'VEG',
    jainFriendly: false,
    spiceLevel: 2,
    prepMinutes: 15,
    rating: 4.7,
    isAvailable: true,
    isOrderable: true,
    ingredients: [],
    allergens: [],
    allergenDataSource: 'catalog-record',
    allergenDisclaimer: 'Catalog records only.',
    ...overrides,
  };
}

function makeRestaurant(
  id: string,
  overrides?: Partial<RestaurantSummaryDto>,
): RestaurantSummaryDto {
  return {
    id,
    name: 'Spice Garden',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    description: 'Classic tiffin spot',
    lat: 12.97,
    lng: 77.59,
    rating: 4.6,
    openHoursRaw: '08:00-22:00',
    isOpen: true,
    isCurrentlyOpen: true,
    priceBand: 2,
    categoryId: null,
    avgPrepMinutes: 15,
    deliveryEstimate: null,
    ...overrides,
  };
}

function makeEmptyCart(): CartDto {
  return {
    id: 'cart-1',
    restaurantId: null,
    restaurantName: null,
    restaurantCity: null,
    restaurantIsOpen: false,
    items: [],
    itemCount: 0,
    subtotalPaise: 0,
    currency: 'INR',
    updatedAt: '2026-12-26T10:00:00.000Z',
  };
}

function okResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: '2026-12-26T10:00:00.000Z' }),
    { status, headers: { 'Content-Type': 'application/json' } },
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

function renderWithQuery(ui: ReactNode, path = '/favourites', qc?: QueryClient) {
  const client =
    qc ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/favourites" element={ui} />
            <Route path="/dishes/:dishId" element={ui} />
            <Route path="/restaurants/:restaurantId" element={<div>Restaurant page</div>} />
          </Routes>
          <CartConflictModal />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('Phase 8.10 — Favorites & Saved Foods UI', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth);
    useCartStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
    useCartStore.getState().reset();
  });

  it('renders empty states cleanly when no favorites exist', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getRequestUrl(input);
        if (url.endsWith('/cart')) return Promise.resolve(okResponse(makeEmptyCart()));
        if (url.includes('/favorites/dishes')) {
          return Promise.resolve(
            okResponse({
              items: [],
              pagination: {
                page: 1,
                limit: 12,
                total: 0,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (url.includes('/favorites/restaurants')) {
          return Promise.resolve(
            okResponse({
              items: [],
              pagination: {
                page: 1,
                limit: 12,
                total: 0,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        return Promise.resolve(errorResponse(404, 'NOT_FOUND', url));
      }),
    );

    renderWithQuery(<FavouritesPage />);
    expect(await screen.findByText('No saved dishes yet')).toBeInTheDocument();
    expect(await screen.findByText('No saved restaurants yet')).toBeInTheDocument();
  });

  it('renders available & unavailable dishes, supports cart conflict modal, and removes favorites', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    let replaceTriggered = false;

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);

        if (method === 'GET' && url.endsWith('/cart')) {
          return Promise.resolve(okResponse(makeEmptyCart()));
        }
        if (method === 'GET' && url.includes('/favorites/dishes')) {
          return Promise.resolve(
            okResponse({
              items: [
                {
                  id: 'fd-1',
                  dishId: 'D0001',
                  createdAt: '2026-12-26T10:00:00.000Z',
                  dish: makeDish('D0001'),
                },
                {
                  id: 'fd-2',
                  dishId: 'D0002',
                  createdAt: '2026-12-26T09:00:00.000Z',
                  dish: makeDish('D0002', { isAvailable: false, isOrderable: false }),
                },
              ],
              pagination: {
                page: 1,
                limit: 12,
                total: 2,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (method === 'GET' && url.includes('/favorites/restaurants')) {
          return Promise.resolve(
            okResponse({
              items: [
                {
                  id: 'fr-1',
                  restaurantId: 'R001',
                  createdAt: '2026-12-26T10:00:00.000Z',
                  restaurant: makeRestaurant('R001'),
                },
              ],
              pagination: {
                page: 1,
                limit: 12,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (method === 'POST' && url.endsWith('/cart/items')) {
          const bodyStr = typeof init?.body === 'string' ? init.body : '{}';
          if (bodyStr.includes('"replaceCart":true')) {
            replaceTriggered = true;
            return Promise.resolve(
              okResponse({
                ...makeEmptyCart(),
                restaurantId: 'R001',
                restaurantName: 'Spice Garden',
                restaurantCity: 'Bengaluru',
                restaurantIsOpen: true,
                itemCount: 1,
              }),
            );
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: false,
                error: {
                  code: 'CART_RESTAURANT_CONFLICT',
                  message: 'Cart already has items from another restaurant.',
                  details: {
                    currentRestaurantId: 'R099',
                    requestedRestaurantId: 'R001',
                  },
                },
                timestamp: '2026-12-26T10:00:00.000Z',
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (method === 'DELETE' && url.endsWith('/favorites/dishes/D0001')) {
          return Promise.resolve(okResponse({ removed: true, dishId: 'D0001' }));
        }
        if (method === 'DELETE' && url.endsWith('/favorites/restaurants/R001')) {
          return Promise.resolve(okResponse({ removed: true, restaurantId: 'R001' }));
        }
        return Promise.resolve(errorResponse(404, 'NOT_FOUND', url));
      }),
    );

    renderWithQuery(<FavouritesPage />);

    expect(await screen.findByText('Masala Dosa')).toBeInTheDocument();
    expect(screen.getByText('Filter Coffee')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unavailable' })).toBeDisabled();

    // Add to cart triggers conflict modal -> replace cart
    await user.click(screen.getByRole('button', { name: 'Add to cart' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /replace cart/i }));

    await waitFor(() => {
      expect(replaceTriggered).toBe(true);
      expect(useCartStore.getState().lastKnownItemCount).toBe(1);
    });

    // Remove favorite dish & restaurant
    await user.click(screen.getByRole('button', { name: 'Remove Masala Dosa from favorites' }));
    await user.click(screen.getByRole('button', { name: 'Remove Spice Garden from favorites' }));

    await waitFor(() => {
      expect(
        calls.some((c) => c.startsWith('DELETE ') && c.endsWith('/favorites/dishes/D0001')),
      ).toBe(true);
      expect(
        calls.some((c) => c.startsWith('DELETE ') && c.endsWith('/favorites/restaurants/R001')),
      ).toBe(true);
    });
  });

  it('does not show favorite success when backend fails and syncs across pages when confirmed', async () => {
    const user = userEvent.setup();
    let shouldFail = true;
    let saved = false;

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        const method = init?.method ?? 'GET';

        if (url.endsWith('/cart')) return Promise.resolve(okResponse(makeEmptyCart()));
        if (method === 'GET' && url.endsWith('/favorites/ids')) {
          return Promise.resolve(
            okResponse({ dishIds: saved ? ['D0001'] : [], restaurantIds: [] }),
          );
        }
        if (method === 'POST' && url.endsWith('/favorites/dishes/D0001')) {
          if (shouldFail) {
            shouldFail = false;
            return Promise.resolve(errorResponse(500, 'SERVER_ERROR', 'Save failed'));
          }
          saved = true;
          return Promise.resolve(
            okResponse(
              {
                id: 'fd-1',
                dishId: 'D0001',
                createdAt: '2026-12-26T10:00:00.000Z',
                dish: makeDish('D0001'),
              },
              201,
            ),
          );
        }
        if (url.includes('/dishes/D0001') && !url.includes('/favorites/')) {
          return Promise.resolve(okResponse(makeDish('D0001')));
        }
        if (url.includes('/recommendations/dishes')) {
          return Promise.resolve(
            okResponse({
              context: {
                mealSlot: 'any',
                city: null,
                cuisine: null,
                maxBudget: null,
                maxDeliveryMinutes: null,
                weather: null,
                dietaryCodes: [],
                excludedAllergens: [],
              },
              items: [],
              safetyDisclaimer: 'Catalog only',
              untrustedDataNotice: 'Untrusted.',
            }),
          );
        }
        return Promise.resolve(errorResponse(404, 'NOT_FOUND', url));
      }),
    );

    const { client } = renderWithQuery(<DishDetailPage />, '/dishes/D0001');
    const favBtn = await screen.findByRole('button', { name: 'Favourite' });
    expect(favBtn).toHaveAttribute('aria-pressed', 'false');

    // First click fails on backend -> must stay NOT pressed
    await user.click(favBtn);
    await waitFor(() => {
      expect(favBtn).toHaveAttribute('aria-pressed', 'false');
    });

    // Second click succeeds -> flips strictly after confirmation & updates shared ids cache
    await user.click(favBtn);
    await waitFor(() => {
      expect(favBtn).toHaveAttribute('aria-pressed', 'true');
      expect(client.getQueryData<{ dishIds: string[] }>(['favorites', 'ids'])?.dishIds).toContain(
        'D0001',
      );
    });
  });

  it('clears auth session on 401 when refresh fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getRequestUrl(input);
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(errorResponse(401, 'UNAUTHORIZED', 'Expired'));
        }
        return Promise.resolve(errorResponse(401, 'UNAUTHORIZED', 'Access expired'));
      }),
    );

    renderWithQuery(<FavouritesPage />);
    await waitFor(() => {
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });
  });
});
