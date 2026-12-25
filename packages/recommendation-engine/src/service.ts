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

export class RecommendationEngine {
  constructor(private readonly weights: RecommendationWeights = DEFAULT_RECOMMENDATION_WEIGHTS) {}

  recommend(bundle: RecommendationInputBundle): CombinedRecommendationsResult {
    const signals = processUserPreferences(
      bundle.profile,
      bundle.orderHistory,
      bundle.feedbackEvents,
      bundle.context,
    );

    const dishes = rankDishes({
      dishes: bundle.dishes,
      restaurantById: bundle.restaurantById,
      signals,
      context: bundle.context,
      weights: this.weights,
    });

    const restaurants = rankRestaurants({
      restaurants: bundle.restaurants,
      dishes: bundle.dishes,
      signals,
      context: bundle.context,
      weights: this.weights,
    });

    return {
      context: {
        mealSlot: bundle.context.mealSlot ?? 'any',
        city: signals.preferredCity,
        cuisine: bundle.context.cuisine ?? null,
        maxBudget: signals.budgetMax,
        maxDeliveryMinutes: bundle.context.maxDeliveryMinutes ?? null,
        weather: bundle.context.weather ?? null,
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
