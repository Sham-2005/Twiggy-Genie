import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@twiggy/shared';
import { HomePage } from '../pages/HomePage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-home-92',
    email: 'home92@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-home-92',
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

function jsonResponse(data: unknown): Response {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: '2026-12-26T10:00:00.000Z' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

const sampleDish = {
  id: 'D0001',
  restaurantId: 'R001',
  restaurantName: 'Garden Cafe',
  restaurantCity: 'Bengaluru',
  restaurantCuisine: 'South Indian',
  restaurantIsOpen: true,
  categoryId: 'cat-1',
  categoryName: 'Breakfast',
  name: 'Masala Dosa',
  description: 'Crispy rice crepe',
  price: 180,
  vegType: 'VEG',
  jainFriendly: true,
  spiceLevel: 2,
  calories: 320,
  prepMinutes: 15,
  rating: 4.6,
  isAvailable: true,
  isOrderable: true,
  imageUrl: null,
  ingredients: ['rice'],
  allergens: [],
  allergenInfoStatus: 'KNOWN_NONE',
};

describe('Phase 9.2 — Home Context-Aware Sections', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('renders breakfast, weather, and seasonal sections when data exists and never requests geolocation automatically', async () => {
    const geoSpy = vi.fn((_ok: PositionCallback, err?: PositionErrorCallback | null) => {
      err?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: geoSpy },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getUrl(input);
        if (url.includes('/users/me/profile')) {
          return Promise.resolve(
            jsonResponse({
              id: 'p1',
              userId: 'u-home-92',
              email: 'home92@twiggy.local',
              role: 'CUSTOMER',
              fullName: 'Asha Rao',
              phone: null,
              preferredCity: 'Bengaluru',
              cuisinePreferences: ['South Indian'],
              spicePreference: 2,
              budgetMin: null,
              budgetMax: 300,
              defaultAddressId: null,
              dietaryPreferences: [{ code: 'veg', label: 'Vegetarian' }],
              allergies: [],
              addresses: [],
              createdAt: '2026-12-26T00:00:00Z',
              updatedAt: '2026-12-26T00:00:00Z',
            }),
          );
        }
        if (url.includes('/recommendations/trending')) {
          return Promise.resolve(
            jsonResponse({ items: [], basis: 'Top rated', safetyDisclaimer: 'Catalog only.' }),
          );
        }
        if (url.includes('/recommendations/dishes')) {
          return Promise.resolve(
            jsonResponse({
              context: {
                mealSlot: 'breakfast',
                city: 'Bengaluru',
                cuisine: null,
                maxBudget: 300,
                maxDeliveryMinutes: 35,
                weather: null,
                dietaryCodes: ['veg'],
                excludedAllergens: [],
              },
              items: [],
              safetyDisclaimer: 'Catalog only.',
              untrustedDataNotice: 'Untrusted.',
            }),
          );
        }
        if (url.includes('/recommendations')) {
          return Promise.resolve(
            jsonResponse({
              context: {
                mealSlot: 'breakfast',
                season: 'monsoon',
                timezone: 'Asia/Kolkata',
                city: 'Bengaluru',
                cuisine: null,
                maxBudget: 300,
                maxDeliveryMinutes: null,
                weather: 'rainy',
                weatherSource: 'open_meteo',
                weatherSummary: 'Rainy weather (23°C)',
                dietaryCodes: ['veg'],
                excludedAllergens: [],
              },
              dishes: [
                {
                  dish: sampleDish,
                  score: 88,
                  explanations: [
                    'Well suited for breakfast.',
                    'Suggested because it is rainy and this restaurant is currently open.',
                    'Fits monsoon season picks.',
                  ],
                  safetyDisclaimer: 'Catalog only.',
                },
              ],
              restaurants: [],
              safetyDisclaimer: 'Catalog only.',
              untrustedDataNotice: 'Untrusted.',
            }),
          );
        }
        if (url.includes('/cart')) {
          return Promise.resolve(
            jsonResponse({
              id: 'c1',
              restaurantId: null,
              restaurantName: null,
              restaurantCity: null,
              restaurantIsOpen: false,
              items: [],
              itemCount: 0,
              subtotalPaise: 0,
              currency: 'INR',
              warnings: [],
              updatedAt: '2026-12-26T00:00:00Z',
            }),
          );
        }
        if (url.includes('/favorites/ids')) {
          return Promise.resolve(jsonResponse({ dishIds: [], restaurantIds: [] }));
        }
        if (url.includes('/orders')) {
          return Promise.resolve(
            jsonResponse({ items: [], pagination: { page: 1, limit: 3, total: 0, totalPages: 1 } }),
          );
        }
        if (url.includes('/categories')) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Recommended for breakfast')).toBeInTheDocument();
    expect(screen.getByText('Perfect for the current weather')).toBeInTheDocument();
    expect(screen.getByText('Seasonal picks')).toBeInTheDocument();
    expect(screen.getByText('Rainy weather (23°C)')).toBeInTheDocument();
    expect(screen.getByText('Monsoon season')).toBeInTheDocument();
    // Never requests geolocation automatically
    expect(geoSpy).not.toHaveBeenCalled();

    // User clicks optional button -> graceful fallback when denied
    await user.click(screen.getByRole('button', { name: 'Use location for weather' }));
    await waitFor(() => {
      expect(geoSpy).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/permission skipped/i)).toBeInTheDocument();
  });
});
