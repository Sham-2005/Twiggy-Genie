import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthResponse,
  CartDto,
  DishDto,
  FoodCategoryDto,
  OrderDto,
  RestaurantSummaryDto,
  UserProfileDto,
} from '@twiggy/shared';
import type { CombinedRecommendationsDto } from '../lib/api-client';
import { HomePage } from '../pages/HomePage';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-dash',
    email: 'maya@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-dash',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const mockProfile: UserProfileDto = {
  id: 'p-dash',
  userId: 'u-dash',
  fullName: 'Maya Iyer',
  phone: null,
  preferredCity: 'Bengaluru',
  cuisinePreferences: ['South Indian'],
  spicePreference: 3,
  budgetMin: 120,
  budgetMax: 400,
  defaultAddressId: null,
  dietaryPreferences: [{ id: 'd-veg', code: 'veg', label: 'Vegetarian', description: null }],
  allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
  addresses: [],
  updatedAt: '2026-12-26T00:00:00Z',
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
  description: 'Coastal plates.',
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
};

const mockDish: DishDto = {
  id: 'D0001',
  restaurantId: 'R001',
  restaurantName: 'Spice Route Kitchen',
  restaurantCity: 'Bengaluru',
  restaurantCuisine: 'South Indian',
  categoryId: 'c-1',
  name: 'Ghee Roast Dosa',
  description: 'Crispy crepe.',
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
  allergens: [],
  allergenDataSource: 'catalog-record',
  allergenDisclaimer: 'Catalog only.',
};

const mockRecs: CombinedRecommendationsDto = {
  context: {
    mealSlot: 'lunch',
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
      score: 94,
      explanations: ['Matches your preferred South Indian cuisine.'],
      safetyDisclaimer: 'Catalog only.',
    },
  ],
  restaurants: [
    {
      restaurant: mockRestaurant,
      score: 91,
      explanations: ['Open now in Bengaluru.'],
      safetyDisclaimer: 'Catalog only.',
    },
  ],
  safetyDisclaimer: 'Catalog records only; not a medical guarantee.',
  untrustedDataNotice: 'Untrusted.',
};

const mockOrder: OrderDto = {
  id: '11111111-1111-4111-8111-111111111111',
  orderNumber: 'TGX-20261226-DASH01',
  status: 'PREPARING',
  restaurant: {
    id: 'R001',
    name: 'Spice Route Kitchen',
    city: 'Bengaluru',
    cuisine: 'South Indian',
  },
  deliveryAddress: null,
  items: [],
  pricing: {
    currency: 'INR',
    subtotalPaise: 44000,
    discountPaise: 0,
    deliveryFeePaise: 3000,
    platformFeePaise: 500,
    taxPaise: 2000,
    totalPaise: 49500,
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
  statusHistory: [],
  placedAt: '2026-12-26T01:00:00Z',
  updatedAt: '2026-12-26T01:05:00Z',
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

function okJson(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errorJson(code: string, message: string, status = 500) {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      timestamp: new Date().toISOString(),
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderDashboard(ui: ReactNode = <HomePage />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.6 User Dashboard & Personalization', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: false });
    useCartStore.getState().setItemCount(0);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders personalized welcome, completion indicator, preferences, allergies, recent orders, quick actions, and recommendations', async () => {
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.includes('/categories')) return Promise.resolve(okJson(mockCategories));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(emptyCart));
      if (url.includes('/orders?page=1&limit=3')) {
        return Promise.resolve(
          okJson({
            items: [mockOrder],
            pagination: {
              page: 1,
              limit: 3,
              total: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }
      if (url.includes('/recommendations/trending')) {
        return Promise.resolve(
          okJson({ items: [mockDish], basis: 'Top dishes', safetyDisclaimer: 'Catalog only.' }),
        );
      }
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: mockRecs.context,
            items: mockRecs.dishes,
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/recommendations')) return Promise.resolve(okJson(mockRecs));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderDashboard();

    expect(await screen.findByText('Welcome back, Maya.')).toBeInTheDocument();
    expect(screen.getByText('Profile completion: 5/6')).toBeInTheDocument();
    expect(screen.getByText('83%')).toBeInTheDocument();
    expect(screen.getByText(/Peanut \(severe\)/i)).toBeInTheDocument();
    expect(screen.getByText('₹120–₹400')).toBeInTheDocument();
    expect(screen.getByText('TGX-20261226-DASH01')).toBeInTheDocument();
    expect(screen.getByText('₹495')).toBeInTheDocument();

    const quickNav = screen.getByRole('navigation', { name: 'Quick actions' });
    expect(quickNav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Discover food' })).toHaveAttribute(
      'href',
      '/discover',
    );
    expect(screen.getByRole('link', { name: 'Orders' })).toHaveAttribute('href', '/orders');
    expect(screen.getByRole('link', { name: 'View order' })).toHaveAttribute(
      'href',
      `/orders/${mockOrder.id}`,
    );
  });

  it('handles recommendation API failure independently while other sections still render and handles empty orders', async () => {
    globalThis.fetch = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.includes('/categories')) return Promise.resolve(okJson(mockCategories));
      if (url.endsWith('/cart')) return Promise.resolve(okJson(emptyCart));
      if (url.includes('/orders?page=1&limit=3')) {
        return Promise.resolve(
          okJson({
            items: [],
            pagination: {
              page: 1,
              limit: 3,
              total: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }
      if (url.includes('/recommendations/trending')) {
        return Promise.resolve(
          okJson({ items: [mockDish], basis: 'Top dishes', safetyDisclaimer: 'Catalog only.' }),
        );
      }
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: mockRecs.context,
            items: [],
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/recommendations')) {
        return Promise.resolve(errorJson('REC_DOWN', 'Recommendations unavailable.', 500));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderDashboard();

    expect(await screen.findByText('Unable to load recommendations')).toBeInTheDocument();
    expect(await screen.findByText('No recent orders yet')).toBeInTheDocument();
    // Trending and profile preference summary still render cleanly
    expect(await screen.findByText('Ghee Roast Dosa')).toBeInTheDocument();
    expect(screen.getByText('Your preferences')).toBeInTheDocument();
  });

  it('supports Add-to-cart and Like/Dislike feedback directly from dashboard cards', async () => {
    const user = userEvent.setup();
    const feedbackActions: string[] = [];
    let cartAdded = false;

    globalThis.fetch = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url.includes('/users/me/profile')) return Promise.resolve(okJson(mockProfile));
      if (url.includes('/categories')) return Promise.resolve(okJson(mockCategories));
      if (url.includes('/orders?page=1&limit=3')) {
        return Promise.resolve(
          okJson({
            items: [],
            pagination: {
              page: 1,
              limit: 3,
              total: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }),
        );
      }
      if (url.includes('/cart/items') && method === 'POST') {
        cartAdded = true;
        return Promise.resolve(
          okJson({
            ...emptyCart,
            restaurantId: 'R001',
            restaurantName: 'Spice Route Kitchen',
            itemCount: 1,
            subtotalPaise: 22000,
            items: [
              {
                id: 'ci-1',
                dishId: 'D0001',
                dishName: 'Ghee Roast Dosa',
                quantity: 1,
                unitPricePaise: 22000,
                lineTotalPaise: 22000,
                isAvailable: true,
                isOrderable: true,
                vegType: 'VEG',
                jainFriendly: true,
                allergens: [],
                notes: null,
              },
            ],
          }),
        );
      }
      if (url.endsWith('/cart')) return Promise.resolve(okJson(emptyCart));
      if (url.includes('/recommendations/feedback') && method === 'POST') {
        const raw = init?.body;
        const body = JSON.parse(typeof raw === 'string' ? raw : '{}') as { action: string };
        feedbackActions.push(body.action);
        return Promise.resolve(
          okJson({ recorded: true, action: body.action, targetId: 'D0001' }, 201),
        );
      }
      if (url.includes('/recommendations/trending')) {
        return Promise.resolve(
          okJson({ items: [], basis: 'Top dishes', safetyDisclaimer: 'Catalog only.' }),
        );
      }
      if (url.includes('/recommendations/dishes')) {
        return Promise.resolve(
          okJson({
            context: mockRecs.context,
            items: [],
            safetyDisclaimer: 'Catalog only.',
            untrustedDataNotice: 'Untrusted.',
          }),
        );
      }
      if (url.includes('/recommendations')) return Promise.resolve(okJson(mockRecs));
      return Promise.resolve(new Response('{}', { status: 404 }));
    });

    renderDashboard();

    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(cartAdded).toBe(true);
      expect(useCartStore.getState().lastKnownItemCount).toBe(1);
    });

    await user.click(screen.getByRole('button', { name: 'Like Ghee Roast Dosa' }));
    await waitFor(() => {
      expect(feedbackActions).toEqual(['LIKE']);
    });
  });
});
