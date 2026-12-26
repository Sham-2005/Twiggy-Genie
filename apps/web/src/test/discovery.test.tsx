import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthResponse,
  DishDto,
  FoodCategoryDto,
  RestaurantDetailDto,
  RestaurantSummaryDto,
  UnifiedSearchResultDto,
  UserProfileDto,
} from '@twiggy/shared';
import type { CombinedRecommendationsDto } from '../lib/api-client';
import { DiscoverPage } from '../pages/DiscoverPage';
import { DishDetailPage } from '../pages/DishDetailPage';
import { HomePage } from '../pages/HomePage';
import { RestaurantDetailPage } from '../pages/RestaurantDetailPage';
import { RestaurantsPage } from '../pages/RestaurantsPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-disc',
    email: 'maya@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-25T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-disc',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const mockProfile: UserProfileDto = {
  id: 'p-disc',
  userId: 'u-disc',
  fullName: 'Maya Iyer',
  phone: null,
  preferredCity: 'Bengaluru',
  cuisinePreferences: ['South Indian'],
  spicePreference: 3,
  budgetMin: 100,
  budgetMax: 400,
  defaultAddressId: null,
  dietaryPreferences: [{ id: 'd-veg', code: 'veg', label: 'Vegetarian', description: null }],
  allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
  addresses: [],
  updatedAt: '2026-12-25T00:00:00Z',
};

const mockCategories: FoodCategoryDto[] = [
  {
    id: 'c-1',
    slug: 'south-indian',
    name: 'South Indian',
    description: null,
    restaurantCount: 15,
    dishCount: 375,
  },
];

const mockRestaurant: RestaurantSummaryDto = {
  id: 'R001',
  name: 'Spice Route Kitchen',
  city: 'Bengaluru',
  cuisine: 'South Indian',
  description: 'Authentic coastal and South Indian plates.',
  lat: 12.97,
  lng: 77.59,
  rating: 4.6,
  openHoursRaw: '08:00-23:00',
  isOpen: true,
  isCurrentlyOpen: true,
  priceBand: 2,
  categoryId: 'c-1',
  avgPrepMinutes: 18,
  deliveryEstimate: {
    distanceKm: 2.1,
    travelMinutes: 12,
    prepMinutes: 18,
    estimatedDeliveryMinutes: 30,
    method: 'haversine-approximation',
    disclaimer: 'Approximate distance-based estimate.',
  },
};

const mockClosedRestaurantDetail: RestaurantDetailDto = {
  ...mockRestaurant,
  id: 'R002',
  name: 'Midnight Dosa House',
  isOpen: false,
  isCurrentlyOpen: false,
  dishCount: 1,
  hours: [
    { dayOfWeek: 0, openTime: '18:00', closeTime: '02:00', closesNextDay: true, isClosed: false },
  ],
  availability: {
    restaurantId: 'R002',
    isOpen: false,
    isOrderable: false,
    isTemporarilyClosed: true,
    reason: 'TEMPORARILY_CLOSED',
    timezone: 'Asia/Kolkata',
    checkedAt: '2026-12-25T18:00:00Z',
    activeSchedule: null,
  },
};

const mockDish: DishDto = {
  id: 'D0001',
  restaurantId: 'R001',
  restaurantName: 'Spice Route Kitchen',
  restaurantCity: 'Bengaluru',
  restaurantCuisine: 'South Indian',
  categoryId: 'c-1',
  name: 'Ghee Roast Dosa',
  description: 'Crispy rice crepe finished with clarified butter.',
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
  ingredients: [{ name: 'Rice', isOptional: false, isAllergenSource: false }],
  allergens: [{ code: 'dairy', label: 'Dairy' }],
  allergenDataSource: 'catalog-record',
  allergenDisclaimer: 'Catalog data only; not a medical guarantee.',
};

const mockUnavailableDish: DishDto = {
  ...mockDish,
  id: 'D0002',
  restaurantId: 'R002',
  restaurantName: 'Midnight Dosa House',
  name: 'Sold Out Uttapam',
  isAvailable: false,
  isOrderable: false,
};

const mockCombinedRecs: CombinedRecommendationsDto = {
  context: {
    mealSlot: 'dinner',
    city: 'Bengaluru',
    cuisine: null,
    maxBudget: 400,
    maxDeliveryMinutes: null,
    weather: null,
    dietaryCodes: ['veg'],
    excludedAllergens: ['peanut'],
  },
  dishes: [
    {
      dish: mockDish,
      score: 92,
      explanations: ['Matches your preferred South Indian cuisine.'],
      safetyDisclaimer: 'Catalog records only; not a medical guarantee.',
    },
  ],
  restaurants: [
    {
      restaurant: mockRestaurant,
      score: 90,
      explanations: ['Open now in Bengaluru.'],
      safetyDisclaimer: 'Catalog records only; not a medical guarantee.',
    },
  ],
  safetyDisclaimer: 'Catalog records only; not a medical guarantee.',
  untrustedDataNotice: 'Untrusted catalog text.',
};

const mockSearchResult: UnifiedSearchResultDto = {
  appliedFilters: {
    query: 'dosa',
    city: null,
    cuisine: null,
    vegType: 'VEG',
    jainFriendly: null,
    minRating: null,
    minPrice: null,
    maxPrice: 250,
    excludeAllergens: ['peanut'],
    availableOnly: false,
    keywords: ['dosa'],
  },
  restaurants: {
    items: [mockRestaurant],
    pagination: {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    },
  },
  dishes: {
    items: [mockDish],
    pagination: {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    },
  },
};

function okJson(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderApp(ui: ReactNode, initialEntry = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.3 Food Discovery Experience', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders Home Dashboard with personalized greeting, recommendations, trending, and quick delivery', async () => {
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.includes('/categories')) return Promise.resolve(okJson(mockCategories));
      if (url.includes('/recommendations/trending')) {
        return Promise.resolve(
          okJson({
            items: [mockDish],
            basis: 'Top-rated dishes',
            safetyDisclaimer: 'Catalog only.',
          }),
        );
      }
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: mockCombinedRecs.context,
            items: mockCombinedRecs.dishes,
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/recommendations')) return Promise.resolve(okJson(mockCombinedRecs));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderApp(<HomePage />, '/');

    expect(await screen.findByText('Welcome back, Maya.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ask AI Genie/i })).toBeInTheDocument();
    expect(
      (await screen.findAllByText('Matches your preferred South Indian cuisine.')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Spice Route Kitchen')).toBeInTheDocument();
    expect(screen.getByText('Trending now')).toBeInTheDocument();
  });

  it('enforces saved allergy exclusions on Discover and runs debounced unified search', async () => {
    const user = userEvent.setup();
    const requestedUrls: string[] = [];

    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.includes('/categories')) return Promise.resolve(okJson(mockCategories));
      if (url.includes('/preferences/options')) {
        return Promise.resolve(
          okJson({
            dietaryPreferences: [],
            allergies: [
              { id: 'a-peanut', code: 'peanut', label: 'Peanut', description: null },
              { id: 'a-dairy', code: 'dairy', label: 'Dairy', description: null },
            ],
          }),
        );
      }
      if (url.includes('/search')) return Promise.resolve(okJson(mockSearchResult));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderApp(<DiscoverPage />, '/discover');

    expect(await screen.findByText(/Saved allergy exclusions enforced/i)).toBeInTheDocument();
    const searchInput = screen.getByRole('searchbox');
    await user.type(searchInput, 'dosa');

    await waitFor(
      () => {
        expect(
          requestedUrls.some(
            (u) => u.includes('/search') && u.includes('q=dosa') && u.includes('peanut'),
          ),
        ).toBe(true);
      },
      { timeout: 2000 },
    );
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
  });

  it('paginates Restaurant Directory and shows closed restaurant & unavailable dish states', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.includes('/categories')) return Promise.resolve(okJson(mockCategories));
      if (url.includes('/restaurants/R002/menu')) {
        return Promise.resolve(
          okJson({
            items: [mockUnavailableDish],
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
      if (url.includes('/restaurants/R002')) {
        return Promise.resolve(okJson(mockClosedRestaurantDetail));
      }
      if (url.includes('/restaurants?')) {
        const isPage2 = url.includes('page=2');
        return Promise.resolve(
          okJson({
            items: [
              isPage2 ? { ...mockRestaurant, id: 'R013', name: 'Page Two Bistro' } : mockRestaurant,
            ],
            pagination: {
              page: isPage2 ? 2 : 1,
              limit: 12,
              total: 120,
              totalPages: 10,
              hasNextPage: !isPage2,
              hasPrevPage: isPage2,
            },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    const { unmount } = renderApp(<RestaurantsPage />, '/restaurants');
    expect(
      await screen.findByText('Showing 1 of 120 restaurants across India.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page Two Bistro')).toBeInTheDocument();
    unmount();

    renderApp(
      <Routes>
        <Route path="/restaurants/:restaurantId" element={<RestaurantDetailPage />} />
      </Routes>,
      '/restaurants/R002',
    );
    expect(await screen.findByText(/This restaurant is currently closed/i)).toBeInTheDocument();
    expect(await screen.findByText('Sold Out Uttapam')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unavailable' })).toBeDisabled();
  });

  it('renders Dish Detail with allergen disclaimer, explanation, and submits feedback', async () => {
    const user = userEvent.setup();
    const feedbackCalls: string[] = [];
    let favSaved = false;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.endsWith('/favorites/ids')) {
        return Promise.resolve(okJson({ dishIds: favSaved ? ['D0001'] : [], restaurantIds: [] }));
      }
      if (method === 'POST' && url.endsWith('/favorites/dishes/D0001')) {
        favSaved = true;
        return Promise.resolve(
          okJson(
            {
              id: 'fav-d1',
              dishId: 'D0001',
              createdAt: '2026-12-26T10:00:00.000Z',
              dish: mockDish,
            },
            201,
          ),
        );
      }
      if (url.includes('/dishes/D0001') && !url.includes('/favorites/')) {
        return Promise.resolve(okJson(mockDish));
      }
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: mockCombinedRecs.context,
            items: mockCombinedRecs.dishes,
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/recommendations/feedback')) {
        const rawBody = init?.body;
        const parsed = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as {
          action: string;
        };
        feedbackCalls.push(parsed.action);
        return Promise.resolve(
          okJson({ recorded: true, action: parsed.action, targetId: 'D0001' }, 201),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderApp(
      <Routes>
        <Route path="/dishes/:dishId" element={<DishDetailPage />} />
      </Routes>,
      '/dishes/D0001',
    );

    expect(await screen.findByRole('heading', { name: 'Ghee Roast Dosa' })).toBeInTheDocument();
    expect(screen.getByText(/Catalog data only; not a medical guarantee/i)).toBeInTheDocument();
    expect(screen.getByText(/Matches your preferred South Indian cuisine/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add to cart/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Like' }));
    expect(await screen.findByText('Recorded: LIKE')).toBeInTheDocument();
    const favButton = screen.getByRole('button', { name: 'Favourite' });
    await user.click(favButton);
    await waitFor(() => {
      expect(favButton).toHaveAttribute('aria-pressed', 'true');
    });
    expect(feedbackCalls).toEqual(['LIKE']);
  });
});
