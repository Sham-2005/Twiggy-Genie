import { describe, expect, it, vi } from 'vitest';
import {
  GenieAgent,
  classifyIntentDeterministic,
  type AiProvider,
  type GenieToolExecutor,
} from '@twiggy/ai-engine';
import {
  RecommendationEngine,
  computePreferenceConfidence,
  processUserPreferences,
} from '@twiggy/recommendation-engine';
import type { DishDto, RestaurantSummaryDto, UserProfileDto } from '@twiggy/shared';
import {
  computeCompletedAndCancelledStats,
  resolveAnalyticsDateRange,
} from '../../apps/api/src/services/analytics.service.js';

function makeProfile(overrides: Partial<UserProfileDto> = {}): UserProfileDto {
  return {
    id: 'p-94',
    userId: 'u-94',
    email: 'a94@twiggy.local',
    role: 'CUSTOMER',
    fullName: 'Analytics Tester',
    phone: null,
    preferredCity: 'Bengaluru',
    cuisinePreferences: [],
    spicePreference: 2,
    budgetMin: null,
    budgetMax: 400,
    defaultAddressId: null,
    dietaryPreferences: [{ code: 'veg', label: 'Vegetarian' }],
    allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
    addresses: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRest(overrides: Partial<RestaurantSummaryDto> = {}): RestaurantSummaryDto {
  return {
    id: 'R001',
    name: 'Kitchen One',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    description: 'Tasty',
    lat: 12.97,
    lng: 77.59,
    rating: 4.5,
    openHoursRaw: '08:00-23:00',
    isOpen: true,
    isCurrentlyOpen: true,
    priceBand: 1,
    categoryId: null,
    avgPrepMinutes: 15,
    deliveryEstimate: null,
    ...overrides,
  };
}

function makeDish(overrides: Partial<DishDto> = {}): DishDto {
  return {
    id: 'D0001',
    restaurantId: 'R001',
    restaurantName: 'Kitchen One',
    restaurantCity: 'Bengaluru',
    restaurantCuisine: 'South Indian',
    categoryId: null,
    name: 'Idli Sambar',
    description: null,
    imageUrl: null,
    price: 150,
    currency: 'INR',
    vegType: 'VEG',
    jainFriendly: true,
    spiceLevel: 1,
    prepMinutes: 12,
    rating: 4.5,
    isAvailable: true,
    isOrderable: true,
    ingredients: [],
    allergens: [],
    allergenDataSource: 'catalog-record',
    allergenDisclaimer: 'Catalog records only.',
    ...overrides,
  };
}

describe('Phase 9.4 — Analytics & Advanced Personalization', () => {
  it('validates date ranges and strictly separates cancelled orders from completed orders', () => {
    expect(() => resolveAnalyticsDateRange({ from: '2026-12-20', to: '2026-12-10' })).toThrow(
      /earlier/i,
    );
    expect(() => resolveAnalyticsDateRange({ from: 'not-a-date' })).toThrow(/Invalid/i);
    expect(() => resolveAnalyticsDateRange({ from: '2019-01-01', to: '2026-12-01' })).toThrow(
      /5 years/i,
    );

    const valid = resolveAnalyticsDateRange({ preset: 'month' }, new Date('2026-12-26T00:00:00Z'));
    expect(valid.dto.timezone).toBe('Asia/Kolkata');
    expect(valid.dto.preset).toBe('month');

    const stats = computeCompletedAndCancelledStats([
      {
        id: '1',
        status: 'DELIVERED',
        totalPaise: 30000,
        totalAmount: 300,
        placedAt: new Date(),
        restaurantId: 'R1',
        restaurant: { id: 'R1', name: 'A', cuisine: 'South Indian', city: 'Bengaluru' },
        items: [],
      },
      {
        id: '2',
        status: 'CANCELLED',
        totalPaise: 90000,
        totalAmount: 900,
        placedAt: new Date(),
        restaurantId: 'R1',
        restaurant: { id: 'R1', name: 'A', cuisine: 'South Indian', city: 'Bengaluru' },
        items: [],
      },
    ]);
    expect(stats.completed).toHaveLength(1);
    expect(stats.cancelled).toHaveLength(1);
  });

  it('weights recent orders above old orders, merges favorites, and computes confidence accurately', () => {
    const nowMs = new Date('2026-12-26T00:00:00.000Z').getTime();
    const recentIso = new Date(nowMs - 2 * 86_400_000).toISOString();
    const oldIso = new Date(nowMs - 180 * 86_400_000).toISOString();

    const signals = processUserPreferences(
      makeProfile(),
      [
        {
          restaurantId: 'R1',
          cuisine: 'South Indian',
          dishId: 'D1',
          spiceLevel: 1,
          price: 150,
          quantity: 2,
          placedAt: recentIso,
        },
        {
          restaurantId: 'R2',
          cuisine: 'Chinese',
          dishId: 'D2',
          spiceLevel: 4,
          price: 250,
          quantity: 2,
          placedAt: oldIso,
        },
      ],
      [],
      { limit: 5 },
      { dishIds: ['D99'], restaurantIds: ['R99'] },
      nowMs,
    );

    const southScore = signals.learnedCuisineScores.get('south indian') ?? 0;
    const chineseScore = signals.learnedCuisineScores.get('chinese') ?? 0;
    expect(southScore).toBeGreaterThan(chineseScore);
    expect(signals.feedback.favouriteDishIds.has('D99')).toBe(true);
    expect(signals.feedback.favouriteRestaurantIds.has('R99')).toBe(true);

    expect(
      computePreferenceConfidence({ completedOrders: 0, explicitFavorites: 0, feedbackCount: 0 }),
    ).toBe('LOW');
    expect(
      computePreferenceConfidence({ completedOrders: 3, explicitFavorites: 0, feedbackCount: 0 }),
    ).toBe('MEDIUM');
    expect(
      computePreferenceConfidence({ completedOrders: 6, explicitFavorites: 2, feedbackCount: 1 }),
    ).toBe('HIGH');
  });

  it('never lets repeated orders or favorites override allergy or dietary hard filters', () => {
    const engine = new RecommendationEngine();
    const rest = makeRest();
    const safeDish = makeDish({ id: 'D0001' });
    const peanutFavDish = makeDish({
      id: 'D0002',
      name: 'Peanut Masala',
      allergens: [{ code: 'peanut', label: 'Peanut' }],
    });
    const nonVegRepeatDish = makeDish({
      id: 'D0003',
      name: 'Chicken Curry',
      vegType: 'NONVEG',
    });

    const res = engine.recommend({
      profile: makeProfile(),
      dishes: [safeDish, peanutFavDish, nonVegRepeatDish],
      restaurants: [rest],
      restaurantById: new Map([[rest.id, rest]]),
      orderHistory: [
        {
          restaurantId: rest.id,
          cuisine: 'South Indian',
          dishId: 'D0003',
          spiceLevel: 2,
          price: 150,
          quantity: 10,
          placedAt: new Date().toISOString(),
        },
      ],
      feedbackEvents: [
        {
          targetType: 'DISH',
          targetId: 'D0002',
          action: 'LIKE',
          createdAt: new Date().toISOString(),
        },
      ],
      favoriteDishIds: ['D0002'],
      context: { limit: 10 },
    });

    expect(res.dishes.map((d) => d.dish.id)).toEqual(['D0001']);
  });

  it('routes EN/HI/Hinglish analytics queries locally and never sends spending data to the LLM', async () => {
    expect(classifyIntentDeterministic('What cuisine do I order most?').intent).toBe(
      'ANALYTICS_QUERY',
    );
    expect(
      classifyIntentDeterministic('How much did I spend this month?').entities.analyticsTopic,
    ).toBe('monthly_spend');
    expect(
      classifyIntentDeterministic('Maine is mahine kitna kharch kiya?').entities.analyticsTopic,
    ).toBe('monthly_spend');
    expect(classifyIntentDeterministic('मैंने इस महीने कितना खर्च किया?').language).toBe('hi');
    expect(
      classifyIntentDeterministic('Show my favorite restaurants.').entities.analyticsTopic,
    ).toBe('favorite_restaurants');
    expect(
      classifyIntentDeterministic('What are my food preferences?').entities.analyticsTopic,
    ).toBe('food_preferences');

    const llmSpy = vi.fn<AiProvider['generate']>(() =>
      Promise.reject(new Error('LLM_MUST_NOT_RECEIVE_ANALYTICS')),
    );
    const spyProvider: AiProvider = {
      name: 'gemini',
      model: 'spy',
      generate: llmSpy,
    };
    const resolver = vi.fn(() =>
      Promise.resolve({
        toolName: 'get_analytics',
        reply: 'Over the last 30 days, you spent ₹450.00 across 2 completed order(s).',
      }),
    );

    const stubTools: GenieToolExecutor = {
      searchRestaurants: () => Promise.reject(new Error('unused')),
      getMenu: () => Promise.reject(new Error('unused')),
      addToCart: () => Promise.reject(new Error('unused')),
      viewCart: () => Promise.reject(new Error('unused')),
      updateCartItem: () => Promise.reject(new Error('unused')),
      clearCart: () => Promise.reject(new Error('unused')),
      previewOrder: () => Promise.reject(new Error('unused')),
      placeOrder: () => Promise.reject(new Error('MUST_NOT_CALL')),
      trackOrder: () => Promise.reject(new Error('unused')),
      cancelOrder: () => Promise.reject(new Error('unused')),
      getProfile: () => Promise.reject(new Error('unused')),
      getOrderHistory: () => Promise.reject(new Error('unused')),
      getRecommendations: () => Promise.reject(new Error('unused')),
    };

    const agent = new GenieAgent(stubTools, spyProvider, undefined, resolver);
    const turn = await agent.handleTurn({
      conversationId: 'c-a94',
      userId: 'u-94',
      message: 'How much did I spend this month?',
      context: {},
    });

    expect(resolver).toHaveBeenCalledTimes(1);
    expect(llmSpy).not.toHaveBeenCalled();
    expect(turn.reply).toContain('₹450.00');
    expect(turn.observability.toolCalls).toContain('get_analytics');
  });
});
