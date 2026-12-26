import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@twiggy/shared';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-an-94',
    email: 'an94@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-an-94',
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

function ok(data: unknown): Response {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: '2026-12-26T10:00:00.000Z' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Phase 9.4 — Analytics Dashboard UI', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('renders empty state gracefully for new users with zero orders', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getUrl(input);
        if (url.includes('/analytics/overview')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              completedOrders: 0,
              cancelledOrders: 0,
              totalOrdersConsidered: 0,
              totalSpendingPaise: 0,
              averageOrderValuePaise: 0,
              orderingFrequencyPerWeek: null,
              mostOrderedCuisine: null,
              mostOrderedDish: null,
              favoriteRestaurant: null,
              hasSufficientData: false,
              emptyStateMessage: 'No completed orders yet.',
              currency: 'INR',
              generatedAt: '2026-12-26T10:00:00.000Z',
            }),
          );
        }
        if (url.includes('/analytics/orders')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              completedOrders: 0,
              cancelledOrders: 0,
              weeklyTrends: [],
              monthlyTrends: [],
              yearlyTrends: [],
              byDayOfWeek: [],
              byTimeOfDay: [],
              cuisineDistribution: [],
              restaurantDistribution: [],
            }),
          );
        }
        if (url.includes('/analytics/spending')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              completedOrders: 0,
              cancelledOrders: 0,
              cancelledOrdersExcludedNotice: 'Cancelled orders excluded.',
              totalSpendingPaise: 0,
              averageOrderValuePaise: 0,
              highestSpendingMonth: null,
              monthlyTrends: [],
              byCuisine: [],
              byRestaurant: [],
              currency: 'INR',
            }),
          );
        }
        if (url.includes('/analytics/preferences')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              explicit: {
                dietaryPreferences: [],
                allergies: [],
                cuisinePreferences: [],
                spicePreference: null,
                budgetMin: null,
                budgetMax: null,
                favoriteDishes: [],
                favoriteRestaurants: [],
              },
              behavioral: {
                topCuisines: [],
                topDishes: [],
                topRestaurants: [],
                repeatedDishes: [],
                likedDishes: [],
                dislikedDishes: [],
                categories: [],
                note: 'Viewing is never treated as liking.',
              },
              dietaryOverview: {
                savedDietaryCodes: [],
                savedAllergyCodes: [],
                orderedDishDistribution: [],
                jainFriendlyUnits: 0,
                totalUnitsWithMetadata: 0,
                mismatches: [],
                disclaimer: 'Informational only.',
              },
            }),
          );
        }
        if (url.includes('/analytics/insights')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              insights: [],
              hasSufficientData: false,
              disclaimer: 'Insights appear once you have completed orders.',
            }),
          );
        }
        if (url.includes('/personalization/profile')) {
          return Promise.resolve(
            ok({
              confidence: {
                overall: 'LOW',
                completedOrders: 0,
                explicitFavorites: 0,
                feedbackEvents: 0,
                explanation: 'Limited activity so far.',
              },
              explicitPreferences: {
                dietaryCodes: [],
                allergyCodes: [],
                cuisinePreferences: [],
                spicePreference: null,
                budgetMin: null,
                budgetMax: null,
                preferredCity: null,
              },
              inferredPreferences: {
                topCuisines: [],
                inferredSpiceLevel: null,
                favoriteDishCount: 0,
                favoriteRestaurantCount: 0,
                positiveFeedbackCount: 0,
                negativeFeedbackCount: 0,
                personalizationStrength: 1,
                recencyHalfLifeDays: 30,
              },
              safetyGuarantee: 'Hard filters always run first.',
            }),
          );
        }
        return Promise.resolve(
          ok({
            scoringModel: {
              formula: '',
              hardFilters: [],
              weights: {},
              recencyDecayDescription: '',
            },
            recommendations: [],
            safetyDisclaimer: 'Catalog only.',
          }),
        );
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AnalyticsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('No completed orders in this range yet')).toBeInTheDocument();
    expect(screen.getByText('Confidence: LOW')).toBeInTheDocument();
  });

  it('renders populated analytics cards, charts, insights, date filters, and granularity toggles', async () => {
    const user = userEvent.setup();
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getUrl(input);
        seenUrls.push(url);
        if (url.includes('/analytics/overview')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              completedOrders: 4,
              cancelledOrders: 1,
              totalOrdersConsidered: 5,
              totalSpendingPaise: 120000,
              averageOrderValuePaise: 30000,
              orderingFrequencyPerWeek: 2,
              mostOrderedCuisine: {
                id: 'south indian',
                label: 'South Indian',
                count: 3,
                sharePercent: 75,
              },
              mostOrderedDish: { id: 'D0001', label: 'Masala Dosa', count: 4, sharePercent: 80 },
              favoriteRestaurant: {
                id: 'R001',
                name: 'Spice Route',
                cuisine: 'South Indian',
                city: 'Bengaluru',
                source: 'EXPLICIT_FAVORITE',
                orderCount: 3,
              },
              hasSufficientData: true,
              emptyStateMessage: null,
              currency: 'INR',
              generatedAt: '2026-12-26T10:00:00.000Z',
            }),
          );
        }
        if (url.includes('/analytics/orders')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              completedOrders: 4,
              cancelledOrders: 1,
              weeklyTrends: [
                {
                  key: '2026-W52',
                  label: 'W52 2026',
                  completedOrders: 2,
                  cancelledOrders: 0,
                  totalPaise: 60000,
                },
              ],
              monthlyTrends: [
                {
                  key: '2026-12',
                  label: 'Dec 2026',
                  completedOrders: 4,
                  cancelledOrders: 1,
                  totalPaise: 120000,
                },
              ],
              yearlyTrends: [
                {
                  key: '2026',
                  label: '2026',
                  completedOrders: 4,
                  cancelledOrders: 1,
                  totalPaise: 120000,
                },
              ],
              byDayOfWeek: [
                {
                  key: 'Sat',
                  label: 'Sat',
                  completedOrders: 4,
                  cancelledOrders: 0,
                  totalPaise: 120000,
                },
              ],
              byTimeOfDay: [
                {
                  key: 'dinner',
                  label: 'Night (19–23)',
                  completedOrders: 4,
                  cancelledOrders: 0,
                  totalPaise: 120000,
                },
              ],
              cuisineDistribution: [
                { id: 'south indian', label: 'South Indian', count: 3, sharePercent: 75 },
              ],
              restaurantDistribution: [
                { id: 'R001', label: 'Spice Route', count: 3, sharePercent: 75 },
              ],
            }),
          );
        }
        if (url.includes('/analytics/spending')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              completedOrders: 4,
              cancelledOrders: 1,
              cancelledOrdersExcludedNotice: 'Cancelled orders excluded.',
              totalSpendingPaise: 120000,
              averageOrderValuePaise: 30000,
              highestSpendingMonth: {
                key: '2026-12',
                label: 'Dec 2026',
                totalPaise: 120000,
                orderCount: 4,
              },
              monthlyTrends: [
                {
                  key: '2026-12',
                  label: 'Dec 2026',
                  completedOrders: 4,
                  cancelledOrders: 1,
                  totalPaise: 120000,
                },
              ],
              byCuisine: [
                {
                  id: 'south indian',
                  label: 'South Indian',
                  orderCount: 3,
                  totalPaise: 90000,
                  sharePercent: 75,
                },
              ],
              byRestaurant: [
                {
                  id: 'R001',
                  label: 'Spice Route',
                  orderCount: 3,
                  totalPaise: 90000,
                  sharePercent: 75,
                },
              ],
              currency: 'INR',
            }),
          );
        }
        if (url.includes('/analytics/insights')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              insights: [
                {
                  id: 'top-cuisine',
                  category: 'CUISINE',
                  text: 'Your most frequently ordered cuisine is South Indian (3 completed orders).',
                  basis: 'Completed orders',
                },
              ],
              hasSufficientData: true,
              disclaimer: 'Factual only.',
            }),
          );
        }
        if (url.includes('/analytics/preferences')) {
          return Promise.resolve(
            ok({
              range: { preset: 'all', from: null, to: null, timezone: 'Asia/Kolkata' },
              explicit: {
                dietaryPreferences: [{ code: 'veg', label: 'Vegetarian' }],
                allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
                cuisinePreferences: ['South Indian'],
                spicePreference: 2,
                budgetMin: null,
                budgetMax: 400,
                favoriteDishes: [
                  {
                    id: 'D0001',
                    name: 'Masala Dosa',
                    restaurantName: 'Spice Route',
                    isAvailable: true,
                  },
                ],
                favoriteRestaurants: [
                  { id: 'R001', name: 'Spice Route', cuisine: 'South Indian', city: 'Bengaluru' },
                ],
              },
              behavioral: {
                topCuisines: [],
                topDishes: [],
                topRestaurants: [],
                repeatedDishes: [
                  { dishId: 'D0001', dishName: 'Masala Dosa', orderCount: 3, totalUnits: 4 },
                ],
                likedDishes: [],
                dislikedDishes: [],
                categories: [],
                note: 'Viewing is never treated as liking.',
              },
              dietaryOverview: {
                savedDietaryCodes: ['veg'],
                savedAllergyCodes: ['peanut'],
                orderedDishDistribution: [{ vegType: 'VEG', units: 4, sharePercent: 100 }],
                jainFriendlyUnits: 4,
                totalUnitsWithMetadata: 4,
                mismatches: [],
                disclaimer: 'Informational catalog observations only.',
              },
            }),
          );
        }
        if (url.includes('/personalization/profile')) {
          return Promise.resolve(
            ok({
              confidence: {
                overall: 'MEDIUM',
                completedOrders: 4,
                explicitFavorites: 2,
                feedbackEvents: 0,
                explanation: 'Informed by repeated ordering activity.',
              },
              explicitPreferences: {
                dietaryCodes: ['veg'],
                allergyCodes: ['peanut'],
                cuisinePreferences: ['South Indian'],
                spicePreference: 2,
                budgetMin: null,
                budgetMax: 400,
                preferredCity: 'Bengaluru',
              },
              inferredPreferences: {
                topCuisines: [],
                inferredSpiceLevel: 1.5,
                favoriteDishCount: 1,
                favoriteRestaurantCount: 1,
                positiveFeedbackCount: 0,
                negativeFeedbackCount: 0,
                personalizationStrength: 1,
                recencyHalfLifeDays: 30,
              },
              safetyGuarantee: 'Hard filters always run first.',
            }),
          );
        }
        return Promise.resolve(
          ok({
            scoringModel: {
              formula: '',
              hardFilters: [],
              weights: {},
              recencyDecayDescription: '',
            },
            recommendations: [],
            safetyDisclaimer: 'Catalog only.',
          }),
        );
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AnalyticsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('₹1,200')).toBeInTheDocument();
    expect(screen.getByText(/1 cancelled \(excluded\)/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Your most frequently ordered cuisine is South Indian/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Confidence: MEDIUM')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'monthly completed orders chart' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'weekly' }));
    expect(screen.getByRole('img', { name: 'weekly completed orders chart' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Last 30 days' }));
    expect(seenUrls.some((u) => u.includes('preset=month'))).toBe(true);
  });
});
