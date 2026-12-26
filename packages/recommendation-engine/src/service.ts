import {
  DEFAULT_RECOMMENDATION_WEIGHTS,
  SAFETY_DISCLAIMER,
  UNTRUSTED_DATA_NOTICE,
  type CombinedRecommendationsResult,
  type RecommendationInputBundle,
  type RecommendationWeights,
} from './interfaces.js';
import { processUserPreferences } from './processors/preferences.js';
import { rankDishes } from './ranking/dish-ranker.js';
import { rankRestaurants } from './ranking/restaurant-ranker.js';
import { getLocalContext } from './scoring/context-scorer.js';

export class RecommendationEngine {
  constructor(private readonly weights: RecommendationWeights = DEFAULT_RECOMMENDATION_WEIGHTS) {}

  recommend(bundle: RecommendationInputBundle): CombinedRecommendationsResult {
    const localCtx = getLocalContext(new Date(), bundle.context.timezone);
    const effectiveMealSlot = bundle.context.mealSlot ?? localCtx.mealSlot;
    const effectiveSeason = bundle.context.season ?? localCtx.season;
    const effectiveContext = {
      ...bundle.context,
      mealSlot: effectiveMealSlot,
      season: effectiveSeason,
      timezone: localCtx.timezone,
    };

    const signals = processUserPreferences(
      bundle.profile,
      bundle.orderHistory,
      bundle.feedbackEvents,
      effectiveContext,
      {
        ...(bundle.favoriteDishIds ? { dishIds: bundle.favoriteDishIds } : {}),
        ...(bundle.favoriteRestaurantIds ? { restaurantIds: bundle.favoriteRestaurantIds } : {}),
      },
    );

    const dishes = rankDishes({
      dishes: bundle.dishes,
      restaurantById: bundle.restaurantById,
      signals,
      context: effectiveContext,
      weights: this.weights,
    });

    const restaurants = rankRestaurants({
      restaurants: bundle.restaurants,
      dishes: bundle.dishes,
      signals,
      context: effectiveContext,
      weights: this.weights,
    });

    return {
      context: {
        mealSlot: effectiveMealSlot,
        season: effectiveSeason,
        timezone: localCtx.timezone,
        city: signals.preferredCity,
        cuisine: bundle.context.cuisine ?? null,
        maxBudget: signals.budgetMax,
        maxDeliveryMinutes: bundle.context.maxDeliveryMinutes ?? null,
        weather: bundle.context.weather ?? null,
        weatherSource:
          bundle.context.weatherSource ?? (bundle.context.weather ? 'explicit' : 'none'),
        weatherSummary: bundle.context.weatherSummary ?? null,
        dietaryCodes: signals.dietaryCodes,
        excludedAllergens: signals.allergyCodes,
      },
      dishes,
      restaurants,
      safetyDisclaimer: SAFETY_DISCLAIMER,
      untrustedDataNotice: UNTRUSTED_DATA_NOTICE,
    };
  }
}
