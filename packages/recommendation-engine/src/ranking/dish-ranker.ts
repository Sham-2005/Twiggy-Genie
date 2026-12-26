import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import {
  evaluateAllergenSafety,
  evaluateDietaryCompatibility,
  isDishOrderable,
  sanitizeUntrustedText,
} from '../evaluators/safety.js';
import {
  DEFAULT_RECOMMENDATION_WEIGHTS,
  SAFETY_DISCLAIMER,
  type RankedDishRecommendation,
  type RecommendationRequestContext,
  type RecommendationWeights,
  type ScoreBreakdown,
  type UserPreferenceSignals,
} from '../interfaces.js';
import { computeContextBonus } from '../scoring/context-scorer.js';
import { buildDishExplanations } from '../scoring/explanation.js';

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function rankDishes(input: {
  dishes: readonly DishDto[];
  restaurantById: ReadonlyMap<string, RestaurantSummaryDto>;
  signals: UserPreferenceSignals;
  context: RecommendationRequestContext;
  weights?: RecommendationWeights;
}): RankedDishRecommendation[] {
  const weights = input.weights ?? DEFAULT_RECOMMENDATION_WEIGHTS;
  const mealSlot = input.context.mealSlot ?? 'any';
  const scored: RankedDishRecommendation[] = [];

  for (const dish of input.dishes) {
    const restaurant = input.restaurantById.get(dish.restaurantId);

    // HARD SAFETY & AVAILABILITY FILTERS (before any scoring!)
    if (!isDishOrderable(dish, restaurant)) continue;
    if (input.signals.feedback.dismissedDishIds.has(dish.id)) continue;
    if (!evaluateDietaryCompatibility(dish, input.signals).compatible) continue;
    if (!evaluateAllergenSafety(dish, input.signals.allergyCodes).compatible) continue;

    if (
      input.signals.budgetMax !== null &&
      input.context.maxBudget !== undefined &&
      dish.price > input.signals.budgetMax
    ) {
      continue;
    }

    if (
      input.context.cuisine &&
      !dish.restaurantCuisine.toLowerCase().includes(input.context.cuisine.trim().toLowerCase())
    ) {
      continue;
    }

    if (
      input.context.city &&
      dish.restaurantCity.toLowerCase() !== input.context.city.trim().toLowerCase()
    ) {
      continue;
    }

    const etaMinutes =
      restaurant?.deliveryEstimate?.estimatedDeliveryMinutes ?? dish.prepMinutes + 15;
    if (
      input.context.maxDeliveryMinutes !== undefined &&
      etaMinutes > input.context.maxDeliveryMinutes
    ) {
      continue;
    }

    const cuisineLower = dish.restaurantCuisine.toLowerCase();
    const dietaryCompatibility = 1; // Already passed hard filter
    const cuisinePreference = input.signals.explicitCuisines.includes(cuisineLower)
      ? 1
      : (input.signals.learnedCuisineScores.get(cuisineLower) ?? 0.3);

    const targetSpice =
      input.signals.explicitSpicePreference ?? input.signals.learnedSpicePreference;
    const spiceMatch =
      targetSpice !== null ? clamp01(1 - Math.abs(dish.spiceLevel - targetSpice) / 5) : 0.6;
    const orderBoost =
      Math.min(0.25, Math.log2(1 + (input.signals.orderDishCounts.get(dish.id) ?? 0)) * 0.1) *
      input.signals.personalizationStrength;
    const favBoost = input.signals.feedback.favouriteDishIds.has(dish.id) ? 0.2 : 0;
    const preferenceMatch = clamp01(spiceMatch * 0.75 + orderBoost + favBoost);

    const restaurantRating = clamp01((restaurant?.rating ?? dish.rating) / 5);
    const dishRating = clamp01(dish.rating / 5);

    const distanceKm = restaurant?.deliveryEstimate?.distanceKm ?? null;
    const distance = distanceKm !== null ? clamp01(1 - distanceKm / 15) : 0.5;
    const deliveryEta = clamp01(1 - etaMinutes / 60);

    const priceCompatibility =
      input.signals.budgetMax !== null
        ? dish.price <= input.signals.budgetMax
          ? clamp01(
              1 -
                (Math.max(0, dish.price - (input.signals.budgetMin ?? 0)) /
                  Math.max(100, input.signals.budgetMax)) *
                  0.25,
            )
          : 0.1
        : 0.65;

    const availability = 1;

    const ctx = computeContextBonus({
      cuisine: dish.restaurantCuisine,
      prepMinutes: dish.prepMinutes,
      mealSlot,
      season: input.context.season,
      weather: input.context.weather,
      quickDelivery: input.context.quickDelivery,
      isRestaurantOpen: restaurant?.isCurrentlyOpen,
    });

    const feedbackAdjustment =
      (input.signals.feedback.dishAdjustments.get(dish.id) ?? 0) * 0.12 +
      (input.signals.feedback.restaurantAdjustments.get(dish.restaurantId) ?? 0) * 0.06;

    const weighted =
      dietaryCompatibility * weights.dietaryCompatibility +
      cuisinePreference * weights.cuisinePreference +
      preferenceMatch * weights.preferenceMatch +
      restaurantRating * weights.restaurantRating +
      dishRating * weights.dishRating +
      distance * weights.distance +
      deliveryEta * weights.deliveryEta +
      priceCompatibility * weights.priceCompatibility +
      availability * weights.availability +
      ctx.bonus +
      feedbackAdjustment;

    const normalizedScore = Math.round(clamp01(weighted) * 10000) / 100;

    const breakdown: ScoreBreakdown = {
      dietaryCompatibility,
      cuisinePreference: Math.round(cuisinePreference * 100) / 100,
      preferenceMatch: Math.round(preferenceMatch * 100) / 100,
      restaurantRating: Math.round(restaurantRating * 100) / 100,
      dishRating: Math.round(dishRating * 100) / 100,
      distance: Math.round(distance * 100) / 100,
      deliveryEta: Math.round(deliveryEta * 100) / 100,
      priceCompatibility: Math.round(priceCompatibility * 100) / 100,
      availability,
      contextBonus: Math.round(ctx.bonus * 100) / 100,
      feedbackAdjustment: Math.round(feedbackAdjustment * 100) / 100,
    };

    const sanitizedDish: DishDto = {
      ...dish,
      name: sanitizeUntrustedText(dish.name),
      description: dish.description ? sanitizeUntrustedText(dish.description) : null,
    };

    scored.push({
      dish: sanitizedDish,
      score: normalizedScore,
      breakdown,
      explanations: buildDishExplanations({
        dish: sanitizedDish,
        restaurant,
        signals: input.signals,
        maxDeliveryMinutes: input.context.maxDeliveryMinutes,
        contextReasons: ctx.reasons,
      }),
      safetyDisclaimer: SAFETY_DISCLAIMER,
    });
  }

  scored.sort((a, b) => b.score - a.score || b.dish.rating - a.dish.rating);
  return scored.slice(0, input.context.limit);
}
